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

export async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  const endpoint = requiredEnv("GOOGLE_APPS_SCRIPT_URL");
  const secret = requiredEnv("DIAGRENT_MAIL_SECRET");
  const response = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ secret, to, subject, html }), redirect: "follow",
  });
  if (!response.ok) throw new Error(`Google Apps Script HTTP error: ${response.status}`);
  const result = await response.json();
  if (result?.success !== true) throw new Error("Google Apps Script rejected the email request");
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
