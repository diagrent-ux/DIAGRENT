import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAdminAal2 } from "../_shared/admin-auth.ts";
import { inspectRentalEmailAttachment, sendRentalTemplateEmail, resolveRentalPickupPlace } from "../_shared/rental-emails.ts";
import { buildRentalDocumentEmailAttachments } from "../_shared/rental-documents-pdf.ts";

const configuredSiteOrigin = (Deno.env.get("SITE_ORIGIN") ?? "").trim().replace(/\/$/, "");
const allowedOrigins = new Set([
  "https://diagrent.pl",
  "https://www.diagrent.pl",
  "https://diagrent.pages.dev",
  ...(configuredSiteOrigin ? [configuredSiteOrigin] : []),
]);

const corsHeaders = (req: Request) => {
  const requestOrigin = req.headers.get("Origin") ?? "";
  const allowOrigin = allowedOrigins.has(requestOrigin)
    ? requestOrigin
    : configuredSiteOrigin || "https://diagrent.pl";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-retry-count, traceparent, tracestate, baggage",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};
const reply = (body: unknown, status = 200, req?: Request) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...(req ? corsHeaders(req) : {}), "Content-Type": "application/json" },
  });

const describeError = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const value = error as Record<string, unknown>;
    const parts = [value.message, value.details, value.hint, value.code]
      .filter((part) => typeof part === "string" && part.trim()).map(String);
    if (parts.length) return parts.join(" | ");
    try { return JSON.stringify(value); } catch { return "Unknown structured email error"; }
  }
  return String(error || "Email sending failed");
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req) });
  if (req.method !== "POST") return reply({ success: false, error: "Method not allowed" }, 405, req);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return reply({ success: false, error: "Unauthorized" }, 401, req);

    const userClient = createClient(url, anon);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const authorization = await requireAdminAal2(userClient, admin, auth.replace(/^Bearer\s+/i, ""));
    if (!authorization.ok) return reply({ success: false, error: authorization.error }, authorization.status, req);

    const data = await req.json();
    const rentalId = String(data.rental_id || "");
    const requestId = String(data.request_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(rentalId) || !/^[0-9a-f-]{36}$/i.test(requestId)) {
      return reply({ success: false, error: "Nieprawidłowy identyfikator wynajmu lub żądania." }, 400, req);
    }

    const { data: rental, error: rentalError } = await admin.from("rental_inquiries")
      .select("*,products(id,name,serial_number,manual_path,video_instruction_url)").eq("id", rentalId).single();
    if (rentalError || !rental || !["confirmed", "completed"].includes(rental.status)) {
      return reply({
        success: false,
        error: "Dokumenty można wysłać wyłącznie dla potwierdzonego lub zakończonego wynajmu.",
      }, 409, req);
    }

    const { data: lessor, error: lessorError } = await admin.from("lessor_settings")
      .select("full_name,postal_address,email,phone").eq("id", 1).maybeSingle();
    if (lessorError) throw lessorError;
    const { data: pickupLocation, error: pickupLocationError } = rental.pickup_location_id
      ? await admin.from("pickup_locations").select("id,name,address").eq("id", rental.pickup_location_id).maybeSingle()
      : { data: null, error: null };
    if (pickupLocationError) throw pickupLocationError;
    const assignedPickupPlace = resolveRentalPickupPlace(rental, pickupLocation);
    const documentData = {
      ...(data.document_data && typeof data.document_data === "object" ? data.document_data : {}),
      place: assignedPickupPlace,
    };
    if (!lessor?.full_name || !lessor?.postal_address || !lessor?.email || !lessor?.phone) {
      return reply({
        success: false,
        error: "Uzupełnij dane wynajmującego w zakładce Ustawienia przed wysłaniem dokumentów.",
      }, 409, req);
    }

    const { data: previous, error: previousError } = await admin.from("rental_email_log")
      .select("id").eq("rental_id", rentalId).eq("template_code", "documents")
      .eq("status", "sent").limit(1);
    if (previousError) throw previousError;
    if (previous?.length && !data.allow_resend) {
      return reply({
        success: true,
        already_sent: true,
        message: "Pakiet dokumentów został już wcześniej wysłany.",
      }, 200, req);
    }

    // Prefer the latest product row, but retain the embedded relation as a
    // fallback so a nested PostgREST response cannot silently hide manual_path.
    const relatedProduct = Array.isArray(rental.products) ? rental.products[0] : rental.products;
    const productId = String(rental.product_id || relatedProduct?.id || "");
    let product = relatedProduct;
    if (productId) {
      const { data: productRecord, error: productLookupError } = await admin.from("products")
        .select("id,name,manual_path,video_instruction_url").eq("id", productId).maybeSingle();
      if (productLookupError) throw new Error("Nie udało się odczytać instrukcji przypisanej do produktu: " + describeError(productLookupError));
      if (productRecord) {
        product = {
          ...relatedProduct,
          ...productRecord,
          manual_path: productRecord.manual_path || relatedProduct?.manual_path || null,\n          video_instruction_url: productRecord.video_instruction_url || relatedProduct?.video_instruction_url || null,
        };
      }
    }

    let manualAttachmentName: string | null = null;
    let manualAttachment: { name: string; mimeType: string; base64: string } | null = null;
    let manualAttachmentWarning: string | null = null;
    if (product?.manual_path) {
      if (!productId) throw new Error("Produkt ma przypisaną instrukcję, ale wynajem nie zawiera identyfikatora produktu.");
      const manualPath = String(product.manual_path);
      if (!manualPath.startsWith(productId + "/") || !/^[a-zA-Z0-9._/-]+\.pdf$/i.test(manualPath)) {
        throw new Error("Nieprawidłowa ścieżka instrukcji przypisanej do produktu.");
      }
      const { data: manualFile, error: manualError } = await admin.storage.from("product-manuals").download(manualPath);
      if (manualError || !manualFile) {
        throw new Error("Nie udało się pobrać przypisanej instrukcji produktu: " + (manualError?.message || "brak pliku"));
      }
      if (manualFile.size > 5 * 1024 * 1024) {
        manualAttachmentWarning = "Instrukcja produktu przekracza limit 5 MB dla automatycznej wysyłki i nie została dołączona. Zostanie przekazana przy wydaniu sprzętu.";
        console.warn(JSON.stringify({
          event: "RENTAL_PRODUCT_MANUAL_SKIPPED",
          rental_id: rentalId,
          product_id: productId,
          reason: "manual_file_too_large",
          file_size_bytes: manualFile.size,
          maximum_size_bytes: 5 * 1024 * 1024,
        }));
      } else {
        const manualBytes = new Uint8Array(await manualFile.arrayBuffer());
        let binary = "";
        for (let offset = 0; offset < manualBytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...manualBytes.subarray(offset, Math.min(offset + 0x8000, manualBytes.length)));
        }
        const productName = String(product.name || "Instrukcja").normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "Instrukcja";
        manualAttachment = {
          name: productName + "-instrukcja.pdf",
          mimeType: "application/pdf",
          base64: btoa(binary),
        };
        const manualInspection = await inspectRentalEmailAttachment(manualAttachment);
        console.info(JSON.stringify({
          event: "RENTAL_PRODUCT_MANUAL_VALIDATION",
          rental_id: rentalId,
          product_id: productId,
          ...manualInspection,
        }));
        if (manualInspection.valid) {
          manualAttachmentName = manualAttachment.name;
        } else {
          manualAttachmentWarning = "Instrukcja produktu nie przeszła kontroli integralności PDF i nie została dołączona. Wysłano pakiet dokumentów bez instrukcji.";
          console.warn(JSON.stringify({
            event: "RENTAL_PRODUCT_MANUAL_SKIPPED",
            rental_id: rentalId,
            product_id: productId,
            reason: "manual_attachment_failed_pdf_validation",
            diagnostics: manualInspection,
          }));
          manualAttachment = null;
        }
      }
    } else {
      console.warn(JSON.stringify({
        event: "RENTAL_PRODUCT_MANUAL_NOT_FOUND",
        rental_id: rentalId,
        product_id: productId || null,
        relation_present: Boolean(relatedProduct),
        manual_path_present: Boolean(relatedProduct?.manual_path),
      }));
    }

    // Build the five required PDFs once. The safety document uses wording
    // valid whether the optional manual is attached or handed over at pickup.
    const attachments = await buildRentalDocumentEmailAttachments(
      rental,
      lessor,
      documentData,
      false,
    );
    if (attachments.length !== 5) {
      throw new Error("Nie udało się wygenerować kompletu pięciu dokumentów PDF.");
    }
    if (manualAttachment) attachments.push(manualAttachment);

    const attachmentDiagnostics = attachments.map((file) => inspectRentalEmailAttachment(file));
    console.info(JSON.stringify({
      event: "RENTAL_DOCUMENT_ATTACHMENTS_VALIDATED",
      rental_id: rentalId,
      attachment_count: attachmentDiagnostics.length,
      valid_count: attachmentDiagnostics.filter((item) => item.valid).length,
      invalid_count: attachmentDiagnostics.filter((item) => !item.valid).length,
      attachments: attachmentDiagnostics,
    }));

    const invalidRequiredAttachments = attachmentDiagnostics.filter(
      (item) => !item.valid && (!manualAttachment || item.name !== manualAttachment.name),
    );
    if (invalidRequiredAttachments.length) {
      throw new Error("Lokalna kontrola PDF wykryła nieprawidłowe dokumenty: " +
        invalidRequiredAttachments.map((item) => item.name + " (" +
          [
            !item.name_valid ? "nazwa" : "",
            !item.mime_valid ? "MIME" : "",
            !item.base64_valid ? "Base64" : "",
            !item.pdf_header_valid ? "nagłówek PDF" : "",
          ].filter(Boolean).join(", ") + ")").join("; "));
    }

    console.info(JSON.stringify({
      event: "RENTAL_DOCUMENT_ATTACHMENTS_READY",
      rental_id: rentalId,
      product_id: productId || null,
      manual_attachment_included: Boolean(manualAttachmentName),
      manual_attachment_name: manualAttachmentName,
      attachment_count: attachments.length,
      attachment_names: attachments.map((file) => file.name),
    }));

    const totalBytes = attachmentDiagnostics.reduce(
      (sum, item) => sum + (item.decoded_bytes || 0),
      0,
    );
    if (totalBytes > 25 * 1024 * 1024) {
      return reply({ success: false, error: "Załączniki przekraczają limit 25 MB." }, 413, req);
    }

    let sentAttachments = attachments;
    let result: any;
    try {
      result = await sendRentalTemplateEmail(
        admin,
        rentalId,
        "documents",
        "documents:" + rentalId + ":" + requestId,
        attachments,
      );
    } catch (sendError) {
      const providerErrorMessage = describeError(sendError);
      const isProviderAttachmentRejection =
        /invalid attachments?/i.test(providerErrorMessage) ||
        (/(attachment|file|content.?type|mime)/i.test(providerErrorMessage) &&
          /(invalid|unsupported|reject|blocked|size|limit|exceed|type|content)/i.test(providerErrorMessage));
      if (!manualAttachment || !isProviderAttachmentRejection) throw sendError;

      // The manual is optional; if the provider rejects the combined set, retry
      // the five mandatory customer documents without the optional manual.
      console.warn(JSON.stringify({
        event: "RENTAL_DOCUMENTS_RETRY_WITHOUT_MANUAL",
        rental_id: rentalId,
        original_attachment_count: attachments.length,
        original_manual_name: manualAttachment.name,
        provider_error: describeError(sendError),
      }));
      // Reuse the already generated mandatory PDFs. Regenerating them here
      // needlessly repeats PDF/font processing and can exhaust Edge Function
      // compute after the provider rejects only the optional manual.
      const fallbackAttachments = attachments.filter((file) => file.name !== manualAttachment!.name);
      const fallbackDiagnostics = fallbackAttachments.map((file) => inspectRentalEmailAttachment(file));
      console.info(JSON.stringify({
        event: "RENTAL_DOCUMENTS_FALLBACK_VALIDATED",
        rental_id: rentalId,
        attachment_count: fallbackDiagnostics.length,
        valid_count: fallbackDiagnostics.filter((item) => item.valid).length,
        invalid_count: fallbackDiagnostics.filter((item) => !item.valid).length,
        attachments: fallbackDiagnostics,
      }));
      if (fallbackAttachments.length !== 5 || fallbackDiagnostics.some((item) => !item.valid)) {
        throw new Error("Pakiet pięciu dokumentów nie przeszedł lokalnej kontroli PDF po pominięciu instrukcji.");
      }
      result = await sendRentalTemplateEmail(
        admin,
        rentalId,
        "documents",
        "documents:" + rentalId + ":" + requestId + ":without-manual",
        fallbackAttachments,
      );
      sentAttachments = fallbackAttachments;
      manualAttachmentName = null;
      manualAttachment = null;
      manualAttachmentWarning = "Dostawca poczty odrzucił zestaw z instrukcją, dlatego wysłano pięć dokumentów obowiązkowych bez instrukcji. Przekaż instrukcję klientowi przy wydaniu sprzętu.";
      console.warn(JSON.stringify({
        event: "RENTAL_DOCUMENTS_FALLBACK_SENT_WITHOUT_MANUAL",
        rental_id: rentalId,
        fallback_attachment_count: sentAttachments.length,
      }));
    }
    if (result.duplicate) {
      if (result.status === "sent") return reply({ success: true, already_sent: true, message: "Pakiet dokumentów został już wcześniej wysłany." }, 200, req);
      return reply({ success: false, already_sent: false, error: "To żądanie wysyłki zostało już przetworzone. Odśwież historię wiadomości." }, 409, req);
    }
    return reply({
      success: true,
      attachment_count: sentAttachments.length,
      manual_attachment_included: Boolean(manualAttachmentName),
      manual_attachment_name: manualAttachmentName,
      manual_attachment_warning: manualAttachmentWarning,
      attachment_names: sentAttachments.map((file) => file.name),
    }, 200, req);
  } catch (error) {
    console.error("send-rental-documents", error);
    return reply({ success: false, error: describeError(error) }, 500, req);
  }
});
