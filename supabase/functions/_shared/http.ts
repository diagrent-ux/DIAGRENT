export const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

export async function verifyTurnstile(token: string, remoteIp?: string): Promise<boolean> {
  const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
  if (!secret) throw new Error("Turnstile is not configured");
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body,
  });
  if (!response.ok) return false;
  const result = await response.json();
  return result.success === true;
}

export type EmailAttachment = {
  name: string;
  mimeType: string;
  base64: string;
};

export type SendEmailOptions = {
  attachments?: EmailAttachment[];
  idempotencyKey?: string;
  bcc?: string[];
};

/** Creates the exact JSON request body expected by Resend's POST /emails API. */
export function buildResendEmailPayload(
  to: string,
  subject: string,
  html: string,
  from: string,
  replyTo = "",
  attachments: EmailAttachment[] = [],
  bcc: string[] = [],
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    from,
    to: [to],
    subject,
    html,
  };
  if (replyTo) payload.reply_to = replyTo;
  const normalizedBcc: string[] = [];
  const seenBcc = new Set<string>();
  for (const rawAddress of bcc) {
    const address = String(rawAddress ?? "").trim();
    if (!address) continue;
    if (!validEmail(address)) throw new Error("BCC must contain valid email addresses.");
    const normalizedAddress = address.toLowerCase();
    if (normalizedAddress === to.trim().toLowerCase() || seenBcc.has(normalizedAddress)) continue;
    seenBcc.add(normalizedAddress);
    normalizedBcc.push(address);
  }
  if (normalizedBcc.length) payload.bcc = normalizedBcc;
  if (attachments.length) {
    payload.attachments = attachments.map((attachment) => {
      if (!attachment.name?.trim()) throw new Error("Email attachment requires a filename.");
      if (!attachment.base64?.trim()) throw new Error("Email attachment requires Base64 content.");
      return {
        filename: attachment.name,
        content: attachment.base64,
        content_type: attachment.mimeType,
      };
    });
  }
  return payload;
}

/**
 * Sends transactional email directly through Resend. The API key and verified
 * sender identity are read only from Supabase Edge Function secrets.
 */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  options: SendEmailOptions = {},
): Promise<string> {
  if (!validEmail(to)) throw new Error("Invalid recipient email address.");

  const apiKey = requiredEnv("RESEND_API_KEY");
  const from = requiredEnv("RESEND_FROM_EMAIL").trim();
  const senderAddress = from.match(/<([^<>]+)>/)?.[1]?.trim() ?? from;
  if (!validEmail(senderAddress)) {
    throw new Error("RESEND_FROM_EMAIL must contain a valid address from a verified Resend domain.");
  }

  // Preserve the current inbox as the reply destination unless explicitly overridden.
  const replyTo = Deno.env.get("RESEND_REPLY_TO_EMAIL")?.trim() || "diagrent@gmail.com";
  if (replyTo && !validEmail(replyTo)) {
    throw new Error("RESEND_REPLY_TO_EMAIL must be a valid email address.");
  }

  const attachments = options.attachments ?? [];
  const idempotencyKey = options.idempotencyKey?.trim() ?? "";
  if (idempotencyKey && (idempotencyKey.length > 256 || /[\r\n]/.test(idempotencyKey))) {
    throw new Error("Invalid email idempotency key.");
  }

  const payload = buildResendEmailPayload(to, subject, html, from, replyTo, attachments, options.bcc ?? []);
  const encodedPayload = JSON.stringify(payload);
  const payloadBytes = new TextEncoder().encode(encodedPayload).length;
  if (payloadBytes > 40 * 1024 * 1024) {
    throw new Error("Email request exceeds Resend's 40 MB encoded payload limit.");
  }

  const headers: Record<string, string> = {
    "Authorization": "Bearer " + apiKey,
    "Content-Type": "application/json",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: encodedPayload,
  });

  const responseText = await response.text();
  let result: Record<string, unknown>;
  try {
    result = responseText ? JSON.parse(responseText) as Record<string, unknown> : {};
  } catch {
    throw new Error("Resend returned a non-JSON response (HTTP " + response.status + ").");
  }

  if (!response.ok) {
    const message = [result.message, result.error, result.name]
      .find((value) => typeof value === "string" && value.trim());
    const detail = typeof message === "string" ? message.trim().slice(0, 500) : "Email request was rejected.";
    const code = typeof result.statusCode === "number" ? " (kod " + result.statusCode + ")" : "";
    throw new Error("Resend HTTP " + response.status + ": " + detail + code);
  }

  if (typeof result.id !== "string" || !result.id) {
    throw new Error("Resend response did not contain an email ID.");
  }
  return result.id;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]!);
}

export function validEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

/** Atomically records a request and returns its position in the current IP-scoped window. */
export async function recordRequestRateLimit(
  supabase: any,
  req: Request,
  scope: string,
  windowSeconds = 10,
): Promise<number> {
  const ip = req.headers.get("CF-Connecting-IP")?.trim() || "unknown";
  const secret = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${scope}|${ip}`));
  const keyHash = Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
  const { data, error } = await supabase.rpc("record_request_rate_limit", {
    p_key_hash: keyHash,
    p_window_seconds: windowSeconds,
  });
  if (error) throw new Error(`Request counter failed: ${error.message}`);
  return Number(data);
}

/** Atomically limits public form submissions. The client IP is HMACed with the private service-role key. */
export async function enforceRateLimit(
  supabase: any,
  req: Request,
  scope: string,
  maxRequests: number,
  windowSeconds = 900,
): Promise<boolean> {
  const ip = req.headers.get("CF-Connecting-IP")?.trim() || "unknown";
  const secret = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${scope}|${ip}`));
  const keyHash = Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
  const { data, error } = await supabase.rpc("consume_request_rate_limit", {
    p_key_hash: keyHash,
    p_max_requests: maxRequests,
    p_window_seconds: windowSeconds,
  });
  if (error) throw new Error(`Rate limiter failed: ${error.message}`);
  return data === true;
}
