import { escapeHtml, sendEmail } from "./http.ts";

type RentalEmailCode = "received" | "confirmation" | "documents" | "completion" | "rejection" | "date_changed";

const emailTitles: Record<RentalEmailCode, string> = {
  received: "Otrzymaliśmy Twoje zapytanie",
  confirmation: "Wynajem został potwierdzony",
  documents: "Dokumenty dotyczące wynajmu",
  completion: "Dziękujemy za wynajem",
  rejection: "Informacja o wynajmie",
  date_changed: "Zmieniliśmy termin wynajmu",
};

export function renderDiagrentEmail(title: string, content: string, companyPhone = "536 277 162", companyEmail = "diagrent@gmail.com"): string {
  const safePhone = escapeHtml(companyPhone);
  const safeEmail = escapeHtml(companyEmail);
  const safeTitle = escapeHtml(title);
  return `<!doctype html>
<html lang="pl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f1ed;color:#292929;font-family:Arial,Helvetica,sans-serif">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${safeTitle} — DIAGRENT</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background:#f3f1ed">
    <tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:620px;border-collapse:separate;border-spacing:0">
        <tr><td style="background:#292929;padding:24px 26px;border-radius:14px 14px 0 0">
          <div style="font-size:25px;line-height:1.2;font-weight:800;letter-spacing:2px;color:#ffffff">DIA<span style="color:#f28b35">G</span>RENT</div>
          <div style="margin-top:12px;color:#f6b27f;font-size:11px;line-height:1.4;font-weight:700;letter-spacing:1.4px">WYNAJEM SPRZĘTU</div>
          <h1 style="margin:7px 0 0;color:#ffffff;font-size:25px;line-height:1.25;font-weight:700">${safeTitle}</h1>
        </td></tr>
        <tr><td style="background:#ffffff;padding:26px 26px 22px;border:1px solid #e8e1d8;border-top:0;border-radius:0 0 14px 14px;font-size:15px;line-height:1.6;color:#292929">
          ${content}
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;margin-top:22px">
            <tr><td style="border-top:1px solid #eee8e0;padding-top:16px">
              <p style="margin:0 0 8px;font-size:14px;line-height:1.4;font-weight:700;color:#292929">Kontakt</p>
              <p style="margin:0;font-size:14px;line-height:1.7;color:#625b53">Telefon: <a href="tel:${safePhone.replace(/[^+0-9]/g, "")}" style="color:#a9531e;text-decoration:none">${safePhone}</a><br>Mail: <a href="mailto:${safeEmail}" style="color:#a9531e;text-decoration:none">${safeEmail}</a></p>
            </td></tr>
          </table>
          <p style="margin:18px 0 0;font-size:14px;line-height:1.5">Pozdrawiamy,<br><b>Zespół DIAGRENT</b></p>
        </td></tr>
        <tr><td align="center" style="padding:15px 10px 0;color:#89837c;font-size:11px;line-height:1.5">DIAGRENT · Wynajem sprzętu</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

function describeEmailError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const parts = [value.message, value.details, value.hint, value.code]
      .filter((part) => typeof part === "string" && part.trim()).map(String);
    if (parts.length) return parts.join(" | ");
    try { return JSON.stringify(value); } catch { return "Unknown structured email error"; }
  }
  return String(error || "Email delivery failed");
}

/**
 * Preserve the useful rejection reason returned by the external mail provider.
 * The provider response is untrusted: only known text fields are surfaced and
 * each is capped to avoid leaking an arbitrary response body into admin errors.
 */
export function describeEmailProviderRejection(result: unknown): string {
  const fallback = "Email provider rejected the message.";
  if (!result || typeof result !== "object" || Array.isArray(result)) return fallback;

  const response = result as Record<string, unknown>;
  const messages: string[] = [];
  function append(value: unknown): void {
    let candidate = value;
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      const nested = candidate as Record<string, unknown>;
      candidate = nested.message ?? nested.description ?? nested.reason ?? nested.error;
    }
    if (typeof candidate === "string" && candidate.trim()) {
      const message = candidate.trim().slice(0, 400);
      if (!messages.includes(message)) messages.push(message);
    }
  }

  for (const key of ["error", "message", "details", "reason", "description", "error_description"]) {
    append(response[key]);
  }
  for (const key of ["attachment_errors", "attachmentErrors", "invalid_attachments", "invalidAttachments"]) {
    const entries = response[key];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries.slice(0, 10)) {
      if (typeof entry === "string") {
        append(entry);
        continue;
      }
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === "string" ? item.name.slice(0, 100) : "";
      const reason = item.message ?? item.error ?? item.reason ?? item.description;
      let reasonText = "";
      if (typeof reason === "string") reasonText = reason.trim().slice(0, 300);
      else if (reason && typeof reason === "object" && !Array.isArray(reason)) {
        const nested = reason as Record<string, unknown>;
        const candidate = nested.message ?? nested.error ?? nested.reason;
        if (typeof candidate === "string") reasonText = candidate.trim().slice(0, 300);
      }
      if (name && reasonText) append(name + ": " + reasonText);
      else if (reasonText) append(reasonText);
    }
  }

  const providerCode = typeof response.code === "string" && response.code.trim()
    ? response.code.trim().slice(0, 80)
    : "";
  const detail = messages.join(" | ");
  if (detail && providerCode) return fallback + " " + detail + " (kod: " + providerCode + ")";
  if (detail) return fallback + " " + detail;
  if (providerCode) return fallback + " Kod dostawcy: " + providerCode;
  return fallback;
}


export type RentalEmailAttachment = { name: string; mimeType: string; base64: string };

export type RentalEmailAttachmentDiagnostics = {
  name: string;
  mime_type: string;
  base64_characters: number;
  decoded_bytes: number;
  name_valid: boolean;
  mime_valid: boolean;
  base64_valid: boolean;
  pdf_header_valid: boolean;
  valid: boolean;
};

/**
 * Lightweight metadata validation. The PDF bytes are already produced by the
 * local PDF generator; decoding every Base64 attachment again and hashing it
 * caused avoidable CPU and memory pressure in the Edge Function.
 */
export function inspectRentalEmailAttachment(
  file: RentalEmailAttachment,
): RentalEmailAttachmentDiagnostics {
  const name = typeof file?.name === "string" ? file.name : "";
  const mimeType = typeof file?.mimeType === "string" ? file.mimeType : "";
  const base64 = typeof file?.base64 === "string" ? file.base64 : "";
  const nameValid = /^[a-zA-Z0-9._-]{1,100}\.pdf$/i.test(name);
  const mimeValid = mimeType === "application/pdf";
  const base64Valid = base64.length > 0 &&
    base64.length % 4 === 0 &&
    /^[A-Za-z0-9+/]*={0,2}$/.test(base64);
  const pdfHeaderValid = base64.startsWith("JVBERi0");
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const decodedBytes = base64Valid ? Math.max(0, Math.floor(base64.length * 3 / 4) - padding) : 0;

  return {
    name,
    mime_type: mimeType,
    base64_characters: base64.length,
    decoded_bytes: decodedBytes,
    name_valid: nameValid,
    mime_valid: mimeValid,
    base64_valid: base64Valid,
    pdf_header_valid: pdfHeaderValid,
    valid: nameValid && mimeValid && base64Valid && pdfHeaderValid && decodedBytes > 0,
  };
}


/**
 * Builds message content from the exact attachments and saved review URL that
 * will be sent. This deliberately does not rely on an editable DB template
 * containing these operational details.
 */
export function buildRentalEmailSupplement(
  code: "completion",
  reviewUrl: string,
): string {
  if (code === "completion") {
    const cleanUrl = reviewUrl.trim();
    if (!cleanUrl) {
      return '<p style="margin:20px 0 0;padding:15px 16px;background:#fff8f1;border:1px solid #f1dfcf;border-radius:9px">' +
        "Twoja opinia na Facebooku pomoże innym klientom wybrać sprawdzony wynajem. Wyszukaj profil DIAGRENT na Facebooku i zostaw swoją ocenę.</p>";
    }
    let parsed: URL;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      throw new Error("Zapisany link do opinii na Facebooku nie jest prawidłowym adresem URL.");
    }
    if (parsed.protocol !== "https:") {
      throw new Error("Link do opinii na Facebooku musi używać HTTPS.");
    }
    return '<div style="margin:20px 0 0;padding:20px 16px;text-align:center;background:#fff8f1;border:1px solid #f1dfcf;border-radius:9px">' +
      '<p style="margin:0 0 14px">Twoja opinia na Facebooku pomoże innym klientom wybrać sprawdzony wynajem i pozwoli nam rozwijać DIAGRENT.</p>' +
      '<a href="' + escapeHtml(parsed.toString()) + '" style="display:inline-block;background:#e8792d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:7px">Wystaw opinię na Facebooku</a></div>';
  }

  return "";
}


/**
 * Removes legacy content that must not appear in the relevant customer emails,
 * including blocks retained in older or admin-edited database templates.
 */
export function prepareRentalEmailBody(code: RentalEmailCode, htmlBody: string): string {
  let body = htmlBody;

  if (code === "documents") {
    body = body.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, (paragraph) => {
      const text = paragraph.replace(/<[^>]*>/g, " ");
      const isLegacyManualNotice =
        /jeżeli do produktu przypisano instrukcję producenta/i.test(text) &&
        /przy wydaniu sprzętu/i.test(text);
      return isLegacyManualNotice ? "" : paragraph;
    });
  }

  if (code === "completion") {
    body = body.replace(/<(p|tr)\b[^>]*>[\s\S]*?<\/\1>/gi, (block) => {
      const isPickupAddressBlock =
        /\{\{\s*pickup_place\s*\}\}|adres odbioru|miejsce odbioru|odbiór i zwrot/i.test(block);
      return isPickupAddressBlock ? "" : block;
    });
    body = body.replace(/\{\{\s*pickup_place\s*\}\}/gi, "");
  }

  return body;
}
export function appendManualInformationToDocumentsParagraph(
  htmlBody: string,
  attachments: RentalEmailAttachment[] = [],
): string {
  const manual = attachments.find((file) => /instrukcja/i.test(file.name) && /\.pdf$/i.test(file.name));
  const documentCount = manual ? 6 : 5;
  const documentList = [
    "Regulamin wynajmu",
    "Zasady bezpiecznego użytkowania",
    "Pouczenie i formularz odstąpienia od umowy",
    "Formularz reklamacyjny",
    "Formularz zgłoszenia awarii lub uszkodzenia",
    ...(manual ? ["Instrukcja obsługi producenta" + (manual.name ? ": " + escapeHtml(manual.name) : "")] : []),
  ];
  const listHtml = '<ul style="margin:8px 0 16px;padding-left:22px">' +
    documentList.map((item) => '<li style="margin:0 0 5px">' + item + "</li>").join("") +
    "</ul>";
  return htmlBody.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, (paragraph) => {
    if (!/W załączeniu przesyłamy pięć dokumentów|W załączeniu przesyłamy 6 dokumentów/i.test(paragraph)) return paragraph;
    const intro = '<p style="margin:0 0 8px">W załączeniu przesyłamy ' + documentCount +
      ' dokumentów dotyczących wynajmu sprzętu:</p>';
    return intro + listHtml;
  });
}

export async function sendRentalTemplateEmail(admin: any, rentalId: string, code: RentalEmailCode, eventKey: string, attachments?: Array<{ name: string; mimeType: string; base64: string }>) {
  const [rentalResult, templateResult, lessorResult, emailSettingsResult] = await Promise.all([
    admin.from("rental_inquiries").select("*,products(name)").eq("id", rentalId).single(),
    admin.from("rental_email_templates").select("subject,html_body").eq("code", code).single(),
    admin.from("lessor_settings").select("email,phone,postal_address,default_pickup_place").eq("id", 1).maybeSingle(),
    admin.from("rental_email_settings").select("review_url,updated_at").eq("id", 1).maybeSingle(),
  ]);
  const { data: rental, error: rentalError } = rentalResult;
  const { data: template, error: templateError } = templateResult;
  const { data: lessor, error: lessorError } = lessorResult;
  const { data: emailSettings, error: emailSettingsError } = emailSettingsResult;
  if (rentalError || !rental) throw new Error("Nie znaleziono wynajmu.");
  if (lessorError) throw new Error("Nie udało się odczytać danych wynajmującego: " + describeEmailError(lessorError));
  if (code === "completion" && emailSettingsError) {
    console.error(JSON.stringify({
      event: "RENTAL_EMAIL_SETTINGS_READ_FAILED",
      template_code: code,
      error: describeEmailError(emailSettingsError),
      checked_at: new Date().toISOString(),
    }));
    throw new Error("Nie udało się odczytać linku do opinii z ustawień e-mail: " + describeEmailError(emailSettingsError));
  }
  if (code === "completion") {
    console.info(JSON.stringify({
      event: "RENTAL_COMPLETION_REVIEW_LINK_RESOLVED",
      settings_row_found: Boolean(emailSettings),
      review_url_present: Boolean(String(emailSettings?.review_url || "").trim()),
      settings_updated_at: emailSettings?.updated_at || null,
    }));
  }
  if (templateError || !template) {
    const { data: availableTemplates, error: diagnosticError } = await admin.from("rental_email_templates").select("code").order("code", { ascending: true });
    const projectUrl = String(Deno.env.get("SUPABASE_URL") || "");
    const projectRef = projectUrl ? new URL(projectUrl).hostname.split(".")[0] : "unknown";
    const availableCodes = Array.isArray(availableTemplates) ? availableTemplates.map((row: any) => String(row.code)).filter(Boolean) : [];
    console.error(JSON.stringify({
      event: "RENTAL_EMAIL_TEMPLATE_MISSING", requested_code: code, project_ref: projectRef,
      lookup_error: templateError ? describeEmailError(templateError) : null,
      diagnostic_query_error: diagnosticError ? describeEmailError(diagnosticError) : null,
      available_codes: availableCodes, available_count: availableCodes.length, checked_at: new Date().toISOString(),
    }));
    throw new Error("Brak szablonu wiadomości: " + code + " | DIAGNOSTYKA: projekt=" + projectRef +
      "; dostępne kody=[" + availableCodes.join(", ") + "]" +
      (templateError ? "; błąd odczytu=" + describeEmailError(templateError) : "") +
      (diagnosticError ? "; błąd diagnostyczny=" + describeEmailError(diagnosticError) : ""));
  }

  const recipient = String(rental.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) throw new Error("Nieprawidłowy adres e-mail klienta.");
  const productName = (rental.products as { name?: string } | null)?.name || "Sprzęt DIAGRENT";
  const fmt = (value: string) => new Date(value).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" });
  const money = (value: unknown) => Number(value || 0).toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
  const vars: Record<string, string> = {
    customer_name: [rental.first_name, rental.last_name].filter(Boolean).join(" "),
    customer_address: [rental.street, [rental.house_number, rental.apartment_number].filter(Boolean).join("/"), rental.city].filter(Boolean).join(" "),
    product_name: productName,
    start_date: fmt(rental.start_at),
    end_date: fmt(rental.end_at),
    total_price: money(rental.total_price),
    deposit: money(rental.deposit),
    company_phone: String(lessor?.phone || "536 277 162"),
    company_email: String(lessor?.email || "diagrent@gmail.com"),
    pickup_place: String(rental.pickup_place || lessor?.default_pickup_place || lessor?.postal_address || "Adres odbioru zostanie ustalony indywidualnie."),
    review_url: String(emailSettings?.review_url || ""),
  };
  const render = (source: string) => source.replace(/{{\s*([a-z_]+)\s*}}/gi, (_m, key) => escapeHtml(vars[String(key).toLowerCase()] ?? ""));
  let bodyTemplate = prepareRentalEmailBody(code, template.html_body);
  if (code === "documents") {
    bodyTemplate = bodyTemplate
      .replace("Grodzisk Wielkopolski. Dokładny adres i godziny przekażemy indywidualnie.", "{{pickup_place}}")
      .replace("<b>Odbiór i zwrot:</b>", "<b>Adres odbioru:</b>")
      .replace("<b>Adres wynajmującego:</b>", "<b>Adres odbioru:</b>");

    bodyTemplate = appendManualInformationToDocumentsParagraph(bodyTemplate, attachments || []);
  }
  if (code === "confirmation") {
    bodyTemplate = bodyTemplate.replace("Grodzisk Wielkopolski. Dokładny adres oraz godziny ustalimy z Tobą bezpośrednio przed odbiorem.", "{{pickup_place}}");
  }
  if (code === "completion") {
    // Remove old template-owned review blocks. A single authoritative CTA is
    // rendered below from the value read directly from rental_email_settings.
    bodyTemplate = bodyTemplate
      .replace(/<!-- REVIEW_BLOCK_START -->[\s\S]*?<!-- REVIEW_BLOCK_END -->/gi, "")
      .replace(/<a\b[^>]*>[\s\S]*?(?:Wystaw opinię na Facebooku|Dodaj opinię)[\s\S]*?<\/a>/gi, "");
  }
  const customerAddressBlock = code !== "completion" && vars.customer_address
    ? "<p><b>Adres klienta:</b> " + escapeHtml(vars.customer_address) + "</p>"
    : "";
  const operationalSupplement = code === "completion"
    ? buildRentalEmailSupplement(code, vars.review_url)
    : "";
  const html = renderDiagrentEmail(
    emailTitles[code],
    render(bodyTemplate) + operationalSupplement + customerAddressBlock,
    vars.company_phone,
    vars.company_email,
  );
  const subject = render(template.subject).replace(/<[^>]*>/g, "").slice(0, 200);
  const { data: claim, error: claimError } = await admin.rpc("claim_rental_email", {
    p_rental_id: rentalId, p_event_key: eventKey, p_template_code: code, p_recipient: recipient, p_subject: subject,
  });
  if (claimError) throw claimError;
  const reservation = Array.isArray(claim) ? claim[0] : claim;
  if (!reservation?.claimed) {
    const { data: existing } = await admin.from("rental_email_log").select("status,error").eq("event_key", eventKey).maybeSingle();
    return { sent: existing?.status === "sent", duplicate: true, status: existing?.status || "unknown", error: existing?.error || null };
  }
  const logId = reservation.log_id;
  try {
    if (attachments?.length) {
      const endpoint = Deno.env.get("GOOGLE_APPS_SCRIPT_URL"), secret = Deno.env.get("DIAGRENT_MAIL_SECRET");
      if (!endpoint || !secret) throw new Error("Email service is not configured");
      const requestPayload = { secret, to: recipient, subject, html, attachments };
      const requestBody = JSON.stringify(requestPayload);
      const attachmentMetadata = attachments.map((file) => ({
        name: file.name,
        mime_type: file.mimeType,
        base64_characters: file.base64.length,
        estimated_bytes: Math.floor(file.base64.length * 3 / 4),
      }));
      console.info(JSON.stringify({
        event: "RENTAL_EMAIL_ATTACHMENTS_SUBMITTED",
        template_code: code,
        rental_id: rentalId,
        attachment_count: attachments.length,
        attachment_metadata: attachmentMetadata,
        request_body_characters: requestBody.length,
      }));
      // Google Apps Script ContentService intentionally responds with a
      // redirect to a one-time script.googleusercontent.com URL. The doPost
      // side effect (MailApp.sendEmail) has already completed when this 302 is
      // returned. Following the one-time URL is unnecessary for delivery
      // confirmation and can intermittently return an HTML error page even
      // though the email was sent. Inspect the first response and trust only
      // Google's documented ContentService redirect host.
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: requestBody,
        redirect: "manual",
      });
      const redirectLocation = response.headers.get("location");
      let trustedContentServiceRedirect = false;
      let redirectHost: string | null = null;
      if (response.status >= 300 && response.status < 400 && redirectLocation) {
        try {
          const redirectUrl = new URL(redirectLocation, endpoint);
          redirectHost = redirectUrl.hostname.toLowerCase();
          trustedContentServiceRedirect =
            redirectUrl.protocol === "https:" &&
            redirectHost === "script.googleusercontent.com";
        } catch {
          trustedContentServiceRedirect = false;
        }
      }

      if (trustedContentServiceRedirect) {
        console.info(JSON.stringify({
          event: "RENTAL_EMAIL_PROVIDER_CONTENT_SERVICE_REDIRECT_ACCEPTED",
          template_code: code,
          rental_id: rentalId,
          http_status: response.status,
          redirect_host: redirectHost,
          response_content_type: response.headers.get("content-type"),
        }));
      } else {
        const responseText = await response.text();
        let result: any = null;
        try {
          result = JSON.parse(responseText);
        } catch {
          console.error(JSON.stringify({
            event: "RENTAL_EMAIL_PROVIDER_NON_JSON_RESPONSE",
            template_code: code,
            rental_id: rentalId,
            http_status: response.status,
            redirected: response.redirected,
            redirect_host: redirectHost,
            response_content_type: response.headers.get("content-type"),
            response_body_bytes: new TextEncoder().encode(responseText).length,
          }));
          if (response.status >= 300 && response.status < 400) {
            throw new Error("Email provider returned an unexpected redirect (HTTP " +
              response.status + (redirectHost ? ", host: " + redirectHost : "") + ").");
          }
          throw new Error("Email provider returned a non-JSON response (HTTP " + response.status + ").");
        }
        const providerMessage = result?.success === true ? null : describeEmailProviderRejection(result);
        console.info(JSON.stringify({
          event: "RENTAL_EMAIL_PROVIDER_RESPONSE",
          template_code: code,
          rental_id: rentalId,
          http_status: response.status,
          redirected: response.redirected,
          response_content_type: response.headers.get("content-type"),
          response_body_bytes: new TextEncoder().encode(responseText).length,
          response_fields: result && typeof result === "object" ? Object.keys(result).slice(0, 20) : [],
          provider_code: typeof result?.code === "string" ? result.code.slice(0, 80) : null,
          provider_success: result?.success === true,
          provider_message: providerMessage,
        }));
        if (!response.ok) {
          throw new Error("Email provider HTTP error: " + response.status +
            (providerMessage ? " " + providerMessage : ""));
        }
        if (result?.success !== true) {
          console.error(JSON.stringify({
            event: "RENTAL_EMAIL_PROVIDER_REJECTED",
            template_code: code,
            rental_id: rentalId,
            http_status: response.status,
            provider_code: typeof result?.code === "string" ? result.code.slice(0, 80) : null,
            provider_message: providerMessage,
          }));
          throw new Error(providerMessage || "Email provider rejected the message.");
        }
      }
    } else await sendEmail(recipient, subject, html);
    const { error } = await admin.rpc("finish_rental_email", { p_log_id: logId, p_success: true, p_error: null });
    if (error) throw error;
    return { sent: true, duplicate: false };
  } catch (error) {
    await admin.rpc("finish_rental_email", { p_log_id: logId, p_success: false, p_error: describeEmailError(error) });
    throw error;
  }
}
