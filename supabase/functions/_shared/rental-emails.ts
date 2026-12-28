import { escapeHtml, sendEmail } from "./http.ts";

type RentalEmailCode = "received" | "confirmation" | "documents" | "completion" | "rejection" | "date_changed" | "cancellation" | "extension_approved" | "extension_rejected";

const emailTitles: Record<RentalEmailCode, string> = {
  received: "Otrzymaliśmy Twoje zapytanie",
  confirmation: "Wynajem został potwierdzony",
  documents: "Dokumenty dotyczące wynajmu",
  completion: "Dziękujemy za wynajem",
  rejection: "Informacja o wynajmie",
  date_changed: "Zmieniliśmy termin wynajmu",
  cancellation: "Wynajem został anulowany",
  extension_approved: "Przedłużenie wynajmu zostało potwierdzone",
  extension_rejected: "Informacja o prośbie o przedłużenie wynajmu",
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
              <p style="margin:0;font-size:14px;line-height:1.7;color:#625b53">Telefon: <a href="tel:${safePhone.replace(/[^+0-9]/g, "")}" style="color:#a9531e;text-decoration:none">${safePhone}</a><br>E-mail: <a href="mailto:${safeEmail}" style="color:#a9531e;text-decoration:none">${safeEmail}</a></p>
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
  couponCode: string,
): string {
  const cleanCode = couponCode.trim().toUpperCase();
  if (!/^[A-Z0-9-]{1,24}$/.test(cleanCode)) {
    throw new Error("Wygenerowany kod rabatowy ma nieprawidłowy format.");
  }
  const couponBlock = '<div style="margin:22px 0;padding:22px 18px;text-align:center;background:#fff8f1;border:1px solid #f1dfcf;border-radius:12px">' +
    '<p style="margin:0 0 8px;color:#8b6a51;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase">Prezent na kolejny wynajem</p>' +
    '<div style="font-size:27px;line-height:1.2;font-weight:800;color:#e8792d">10% RABATU</div>' +
    '<p style="margin:13px 0 6px;font-size:12px;color:#625b53">Twój indywidualny kod rabatowy</p>' +
    '<div style="display:inline-block;padding:10px 16px;border:1px dashed #e8792d;border-radius:8px;background:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:20px;font-weight:800;letter-spacing:1.5px;color:#292929">' +
    escapeHtml(cleanCode) + '</div>' +
    '<p style="margin:13px 0 0;font-size:14px;line-height:1.6;color:#625b53">Wpisz kod przy składaniu kolejnego zapytania. Możesz wykorzystać go jeden raz na dowolny produkt z oferty DIAGRENT.</p>' +
    '</div>';

  const cleanUrl = reviewUrl.trim();
  if (!cleanUrl) {
    return couponBlock + '<p style="margin:20px 0 0;padding:15px 16px;background:#fff8f1;border:1px solid #f1dfcf;border-radius:9px">' +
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
  return couponBlock + '<div style="margin:20px 0 0;padding:20px 16px;text-align:center;background:#fff8f1;border:1px solid #f1dfcf;border-radius:9px">' +
    '<p style="margin:0 0 14px">Twoja opinia na Facebooku pomoże innym klientom wybrać sprawdzony wynajem i pozwoli nam rozwijać DIAGRENT.</p>' +
    '<a href="' + escapeHtml(parsed.toString()) + '" style="display:inline-block;background:#e8792d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:7px">Wystaw opinię na Facebooku</a></div>';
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
export function appendPickupIdentityNotice(htmlBody: string): string {
  if (/dokumentu tożsamości ze zdjęciem/i.test(htmlBody)) return htmlBody;

  const notice =
    '<div style="margin:14px 0 0;padding:13px 15px;border:1px solid #f0c49f;border-left:4px solid #e8792d;border-radius:8px;background:#fff8f1">' +
    '<p style="margin:0 0 5px;font-weight:700;color:#7e4218">Ważne przy odbiorze sprzętu</p>' +
    '<p style="margin:0;line-height:1.55">Prosimy o zabranie ze sobą dokumentu tożsamości ze zdjęciem (np. dowodu osobistego lub paszportu). Będzie on potrzebny do potwierdzenia, że sprzęt odbiera osoba wskazana w rezerwacji.</p>' +
    '</div>';

  const pickupAddressBlock = /(<div\b[^>]*>\s*<span\b[^>]*>\s*Adres odbioru:?\s*<\/span>[\s\S]*?{{\s*pickup_place\s*}}[\s\S]*?<\/div>)/i;

  if (pickupAddressBlock.test(htmlBody)) {
    return htmlBody.replace(pickupAddressBlock, "$1" + notice);
  }
  return htmlBody + notice;
}

export function buildRentalOrderNumberBlock(orderNumber: unknown): string {
  const number = String(orderNumber || "").trim();
  if (!number) return "";
  return '<div style="margin:0 0 18px;padding:13px 15px;border:1px solid #f0c49f;border-left:4px solid #e8792d;border-radius:8px;background:#fff8f1">' +
    '<div style="font-size:10px;font-weight:700;letter-spacing:1.2px;color:#8b674b">NUMER ZAMÓWIENIA</div>' +
    '<div style="margin-top:4px;font-size:17px;font-weight:800;letter-spacing:.3px;color:#7e4218">' +
    escapeHtml(number) + '</div></div>';
}

export function buildVideoInstructionBlock(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  let safeUrl = "";
  try {
    const parsedUrl = new URL(raw);
    if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname.includes(".") || parsedUrl.username || parsedUrl.password) return "";
    safeUrl = escapeHtml(parsedUrl.toString());
  } catch {
    return "";
  }
  return '<div style="margin:18px 0;padding:16px 18px;background:#fff8f1;border:1px solid #f1dfcf;border-left:4px solid #e8792d;border-radius:10px">' +
    '<p style="margin:0 0 7px;font-size:15px;font-weight:700;color:#292929">Zachęcamy do obejrzenia krótkiej instrukcji wideo</p>' +
    '<p style="margin:0;line-height:1.6;color:#625b53">Przygotowaliśmy krótkie wideo, które pomoże Ci zapoznać się z obsługą wynajmowanego sprzętu.</p>' +
    '<p style="margin:12px 0 0"><a href="' + safeUrl + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#e8792d;color:#fff;text-decoration:none;font-weight:700;padding:11px 17px;border-radius:7px">Obejrzyj instrukcję wideo</a></p>' +
    '</div>';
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

/**
 * Resolve pickup address from the selected location. The saved text snapshot
 * is used only for custom places with no location ID.
 */
export function resolveRentalPickupPlace(
  rental: { pickup_location_id?: unknown; pickup_place?: unknown },
  pickupLocation?: { address?: unknown; name?: unknown } | null,
): string {
  if (rental.pickup_location_id) {
    const address = typeof pickupLocation?.address === "string"
      ? pickupLocation.address.trim()
      : "";
    if (!address) {
      throw new Error(
        "Wybrana lokalizacja odbioru nie ma dostępnego adresu. Wybierz lokalizację ponownie przed wysłaniem wiadomości.",
      );
    }
    return address;
  }
  return String(rental.pickup_place || "").trim() ||
    "Miejsce odbioru zostanie ustalone indywidualnie.";
}

export async function sendRentalTemplateEmail(admin: any, rentalId: string, code: RentalEmailCode, eventKey: string, attachments?: Array<{ name: string; mimeType: string; base64: string }>) {
  const [rentalResult, templateResult, lessorResult, emailSettingsResult] = await Promise.all([
    admin.from("rental_inquiries").select("*,products(name,video_instruction_url)").eq("id", rentalId).single(),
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
  const pickupAddressUsedByTemplate = /{{\s*pickup_place\s*}}/i.test(template.html_body);
  let assignedPickupPlace = "";
  let pickupLocation: { id?: string; name?: string; address?: string } | null = null;
  if (pickupAddressUsedByTemplate) {
    if (rental.pickup_location_id) {
      const { data, error: pickupLocationError } = await admin
        .from("pickup_locations")
        .select("id,name,address")
        .eq("id", rental.pickup_location_id)
        .maybeSingle();
      if (pickupLocationError) {
        throw new Error("Nie udało się odczytać wybranej lokalizacji odbioru: " + describeEmailError(pickupLocationError));
      }
      pickupLocation = data;
    }
    assignedPickupPlace = resolveRentalPickupPlace(rental, pickupLocation);
    console.info(JSON.stringify({
      event: "RENTAL_EMAIL_PICKUP_ADDRESS_RESOLVED",
      rental_id: rentalId,
      template_code: code,
      pickup_location_id: rental.pickup_location_id || null,
      pickup_location_name: pickupLocation?.name || null,
      address_source: rental.pickup_location_id ? "pickup_locations" : "rental_inquiries.pickup_place",
      stored_snapshot_matches_location: rental.pickup_location_id
        ? String(rental.pickup_place || "").trim() === String(pickupLocation?.address || "").trim()
        : null,
    }));
  }
  const vars: Record<string, string> = {
    order_number: String(rental.order_number || ''),
    customer_name: [rental.first_name, rental.last_name].filter(Boolean).join(" "),
    product_name: productName,
    start_date: fmt(rental.start_at),
    end_date: fmt(rental.end_at),
    total_price: money(rental.total_price),
    deposit: money(rental.deposit),
    company_phone: String(lessor?.phone || "536 277 162"),
    company_email: String(lessor?.email || "diagrent@gmail.com"),
    pickup_place: assignedPickupPlace || "Miejsce odbioru zostanie ustalone indywidualnie.",
    review_url: String(emailSettings?.review_url || ""),
    video_instruction_url: String((Array.isArray(rental.products) ? rental.products[0] : rental.products)?.video_instruction_url || ""),
  };
  const render = (source: string) => source.replace(/{{\s*([a-z_]+)\s*}}/gi, (_m, key) => escapeHtml(vars[String(key).toLowerCase()] ?? ""));
  let bodyTemplate = prepareRentalEmailBody(code, template.html_body);
  if (code === "documents") {
    bodyTemplate = bodyTemplate
      .replace("Grodzisk Wielkopolski. Dokładny adres i godziny przekażemy indywidualnie.", "{{pickup_place}}")
      .replace("<b>Odbiór i zwrot:</b>", "<b>Adres odbioru:</b>")
      .replace("<b>Adres wynajmującego:</b>", "<b>Adres odbioru:</b>");

    bodyTemplate = appendManualInformationToDocumentsParagraph(bodyTemplate, attachments || []);
    bodyTemplate += buildVideoInstructionBlock(vars.video_instruction_url);
  }
  if (code === "confirmation") {
    bodyTemplate = bodyTemplate.replace("Grodzisk Wielkopolski. Dokładny adres oraz godziny ustalimy z Tobą bezpośrednio przed odbiorem.", "{{pickup_place}}");
  }
  if (code === "confirmation" || code === "documents") {
    bodyTemplate = appendPickupIdentityNotice(bodyTemplate);
  }
  if (code === "completion") {
    // Remove old template-owned review blocks. A single authoritative CTA is
    // rendered below from the value read directly from rental_email_settings.
    bodyTemplate = bodyTemplate
      .replace(/<!-- REVIEW_BLOCK_START -->[\s\S]*?<!-- REVIEW_BLOCK_END -->/gi, "")
      .replace(/<a\b[^>]*>[\s\S]*?(?:Wystaw opinię na Facebooku|Dodaj opinię)[\s\S]*?<\/a>/gi, "");
  }
  const orderNumberBlock = /{{\s*order_number\s*}}/i.test(bodyTemplate)
    ? ""
    : buildRentalOrderNumberBlock(vars.order_number);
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
    let operationalSupplement = "";
    if (code === "completion") {
      const { data: completionCouponCode, error: couponError } = await admin.rpc("ensure_rental_completion_coupon", {
        p_rental_id: rentalId,
      });
      if (couponError) {
        throw new Error("Nie udało się przygotować kodu rabatowego: " + describeEmailError(couponError));
      }
      const couponCode = String(completionCouponCode || "").trim().toUpperCase();
      if (!/^[A-Z0-9-]{1,24}$/.test(couponCode)) {
        throw new Error("Nie udało się przygotować prawidłowego kodu rabatowego.");
      }
      operationalSupplement = buildRentalEmailSupplement(code, vars.review_url, couponCode);
    }
    if (code === "confirmation") {
      const rawToken = crypto.getRandomValues(new Uint8Array(32));
      const extensionToken = Array.from(rawToken, (value) => value.toString(16).padStart(2, "0")).join("");
      const tokenDigest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(extensionToken));
      const tokenHash = Array.from(new Uint8Array(tokenDigest), (value) => value.toString(16).padStart(2, "0")).join("");
      const expiresAt = new Date(new Date(rental.end_at).getTime() + 48 * 60 * 60 * 1000);
      if (!Number.isFinite(expiresAt.getTime())) throw new Error("Nieprawidłowy termin zwrotu dla linku przedłużenia.");
      const { error: extensionLinkError } = await admin.from("rental_extension_links").upsert({
        rental_id: rentalId,
        token_hash: tokenHash,
        expires_at: expiresAt.toISOString(),
      }, { onConflict: "rental_id" });
      if (extensionLinkError) throw new Error("Nie udało się przygotować bezpiecznego linku do przedłużenia: " + describeEmailError(extensionLinkError));

      const configuredOrigin = String(Deno.env.get("SITE_ORIGIN") || "https://diagrent.pl").trim();
      const extensionUrl = new URL("/przedluzenie.html", configuredOrigin);
      if (extensionUrl.protocol !== "https:" && extensionUrl.hostname !== "localhost") {
        throw new Error("Adres strony DIAGRENT dla linku przedłużenia musi używać HTTPS.");
      }
      extensionUrl.searchParams.set("token", extensionToken);
      operationalSupplement += '<div style="margin:22px 0;padding:18px 16px;text-align:center;background:#fff8f1;border:1px solid #f1dfcf;border-radius:12px">' +
        '<p style="margin:0 0 8px;font-size:16px;font-weight:700;color:#292929">Potrzebujesz więcej czasu?</p>' +
        '<p style="margin:0 0 15px;color:#625b53">Możesz złożyć online prośbę o późniejszy zwrot sprzętu. Sprawdzimy dostępność i potwierdzimy, czy przedłużenie jest możliwe. Samo wysłanie prośby nie zmienia terminu wynajmu.</p>' +
        '<a href="' + escapeHtml(extensionUrl.toString()) + '" style="display:inline-block;background:#e8792d;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:7px">Poproś o przedłużenie wynajmu</a>' +
        '<p style="margin:9px 0 0;font-size:11px;line-height:1.45;color:#786f66">* Prośbę o przedłużenie można złożyć najpóźniej 2 godziny przed zakończeniem najmu.</p>' +
        '</div>';
    }
    const html = renderDiagrentEmail(
      emailTitles[code],
      orderNumberBlock + render(bodyTemplate) + operationalSupplement,
      vars.company_phone,
      vars.company_email,
    );

    if (attachments?.length) {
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
      }));
    }

    // Keep the existing database claim/event key as the source of truth for
    // deduplication and mirror it to Resend for safe transport-level retries.
    const providerMessageId = await sendEmail(recipient, subject, html, {
      attachments,
      idempotencyKey: eventKey,
    });
    console.info(JSON.stringify({
      event: "RENTAL_EMAIL_PROVIDER_ACCEPTED",
      provider: "resend",
      template_code: code,
      rental_id: rentalId,
      provider_message_id: providerMessageId,
      attachment_count: attachments?.length ?? 0,
    }));
    const { error } = await admin.rpc("finish_rental_email", { p_log_id: logId, p_success: true, p_error: null });
    if (error) throw error;
    return { sent: true, duplicate: false };
  } catch (error) {
    await admin.rpc("finish_rental_email", { p_log_id: logId, p_success: false, p_error: describeEmailError(error) });
    throw error;
  }
}
