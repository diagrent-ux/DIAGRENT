import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";
import { buildRentalDocumentEmailAttachments } from "../_shared/rental-documents-pdf.ts";

const configuredSiteOrigin = (Deno.env.get("SITE_ORIGIN") ?? "").trim().replace(/\/$/, "");
const allowedOrigins = new Set([
  "https://diagrent.pl",
  "https://www.diagrent.pl",
  ...(configuredSiteOrigin ? [configuredSiteOrigin] : []),
]);

const corsHeaders = (req: Request) => {
  const requestOrigin = req.headers.get("Origin") ?? "";
  const allowOrigin = allowedOrigins.has(requestOrigin)
    ? requestOrigin
    : configuredSiteOrigin || "https://diagrent.pl";
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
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
    const { data: { user }, error: userError } = await userClient.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (userError || !user) return reply({ success: false, error: "Unauthorized" }, 401, req);

    const admin = createClient(url, service);
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (profileError || profile?.role !== "admin") return reply({ success: false, error: "Forbidden" }, 403, req);

    const data = await req.json();
    const rentalId = String(data.rental_id || "");
    const requestId = String(data.request_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(rentalId) || !/^[0-9a-f-]{36}$/i.test(requestId)) {
      return reply({ success: false, error: "Nieprawidłowy identyfikator wynajmu lub żądania." }, 400, req);
    }

    const { data: rental, error: rentalError } = await admin.from("rental_inquiries")
      .select("*,products(id,name,serial_number,manual_path)").eq("id", rentalId).single();
    if (rentalError || !rental || !["confirmed", "completed"].includes(rental.status)) {
      return reply({
        success: false,
        error: "Dokumenty można wysłać wyłącznie dla potwierdzonego lub zakończonego wynajmu.",
      }, 409, req);
    }

    const { data: lessor, error: lessorError } = await admin.from("lessor_settings")
      .select("full_name,postal_address,email,phone").eq("id", 1).maybeSingle();
    if (lessorError) throw lessorError;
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

    const attachments = await buildRentalDocumentEmailAttachments(rental, lessor, data.document_data);
    if (attachments.length !== 5) throw new Error("Nie udało się wygenerować kompletu pięciu dokumentów PDF.");

    // Prefer the latest product row, but retain the embedded relation as a
    // fallback so a nested PostgREST response cannot silently hide manual_path.
    const relatedProduct = Array.isArray(rental.products) ? rental.products[0] : rental.products;
    const productId = String(rental.product_id || relatedProduct?.id || "");
    let product = relatedProduct;
    if (productId) {
      const { data: productRecord, error: productLookupError } = await admin.from("products")
        .select("id,name,manual_path").eq("id", productId).maybeSingle();
      if (productLookupError) throw new Error("Nie udało się odczytać instrukcji przypisanej do produktu: " + describeError(productLookupError));
      if (productRecord) {
        product = {
          ...relatedProduct,
          ...productRecord,
          manual_path: productRecord.manual_path || relatedProduct?.manual_path || null,
        };
      }
    }

    let manualAttachmentName: string | null = null;
    let manualAttachmentSource: "saved_path" | "storage_folder_fallback" | null = null;
    let manualAttachmentPath: string | null = null;
    const manualBucket = admin.storage.from("product-manuals");
    const savedManualPath = String(product?.manual_path || "").trim();
    if (savedManualPath && !productId) {
      throw new Error("Produkt ma przypisaną instrukcję, ale wynajem nie zawiera identyfikatora produktu.");
    }
    const isSafeManualPath = (path: string) =>
      path.startsWith(productId + "/") &&
      /^[a-zA-Z0-9._/-]+\.pdf$/i.test(path) &&
      !path.split("/").some((part) => part === "." || part === "..");

    type ManualDownloadResult =
      | { ok: true; file: Blob; bytes: Uint8Array }
      | { ok: false; error: string };

    const downloadManual = async (path: string): Promise<ManualDownloadResult> => {
      const { data: file, error } = await manualBucket.download(path);
      if (error || !file) return { ok: false, error: error?.message || "Plik nie został znaleziony." };
      if (file.size > 10 * 1024 * 1024) {
        return { ok: false, error: "Instrukcja produktu przekracza limit 10 MB." };
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== "%PDF-") {
        return { ok: false, error: "Zapisany plik instrukcji nie jest prawidłowym dokumentem PDF." };
      }
      return { ok: true, file, bytes };
    };

    let lastManualError = "";
    if (savedManualPath) {
      if (isSafeManualPath(savedManualPath)) {
        const saved = await downloadManual(savedManualPath);
        if (saved.ok) {
          const productName = String(product.name || "Instrukcja").normalize("NFKD")
            .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "Instrukcja";
          manualAttachmentName = productName + "-instrukcja.pdf";
          let binary = "";
          for (let offset = 0; offset < saved.bytes.length; offset += 0x8000) {
            binary += String.fromCharCode(...saved.bytes.subarray(offset, Math.min(offset + 0x8000, saved.bytes.length)));
          }
          attachments.push({ name: manualAttachmentName, mimeType: "application/pdf", base64: btoa(binary) });
          manualAttachmentSource = "saved_path";
          manualAttachmentPath = savedManualPath;
        } else {
          lastManualError = saved.error || "Nie udało się pobrać przypisanej instrukcji.";
        }
      } else {
        lastManualError = "Zapisana ścieżka instrukcji jest nieprawidłowa.";
      }
    }

    // Recover manuals uploaded to the product folder even when an older admin
    // save did not persist manual_path, or when that stored path is stale.
    if (!manualAttachmentName && productId) {
      const { data: storedFiles, error: listError } = await manualBucket.list(productId, {
        limit: 100,
        sortBy: { column: "created_at", order: "desc" },
      });
      if (listError) {
        lastManualError = [lastManualError, "Nie udało się sprawdzić folderu instrukcji: " + listError.message]
          .filter(Boolean).join(" | ");
      } else {
        for (const storedFile of storedFiles || []) {
          const fileName = String(storedFile.name || "");
          if (!/^[a-zA-Z0-9._-]{1,120}\.pdf$/i.test(fileName)) continue;
          const candidatePath = productId + "/" + fileName;
          if (!isSafeManualPath(candidatePath) || candidatePath === savedManualPath) continue;

          const candidate = await downloadManual(candidatePath);
          if (!candidate.ok) {
            lastManualError = candidate.error || lastManualError;
            continue;
          }

          const productName = String(product.name || "Instrukcja").normalize("NFKD")
            .replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "Instrukcja";
          manualAttachmentName = productName + "-instrukcja.pdf";
          let binary = "";
          for (let offset = 0; offset < candidate.bytes.length; offset += 0x8000) {
            binary += String.fromCharCode(...candidate.bytes.subarray(offset, Math.min(offset + 0x8000, candidate.bytes.length)));
          }
          attachments.push({ name: manualAttachmentName, mimeType: "application/pdf", base64: btoa(binary) });
          manualAttachmentSource = "storage_folder_fallback";
          manualAttachmentPath = candidatePath;
          break;
        }
      }
    }

    if (savedManualPath && !manualAttachmentName) {
      throw new Error("Nie udało się dołączyć instrukcji przypisanej do produktu: " +
        (lastManualError || "nie znaleziono prawidłowego pliku PDF w folderze produktu."));
    }

    if (!savedManualPath && manualAttachmentName) {
      console.warn(JSON.stringify({
        event: "RENTAL_PRODUCT_MANUAL_PATH_RECOVERED",
        rental_id: rentalId,
        product_id: productId,
        manual_attachment_name: manualAttachmentName,
      }));
    }

    if (!manualAttachmentName) {
      console.warn(JSON.stringify({
        event: "RENTAL_PRODUCT_MANUAL_NOT_FOUND",
        rental_id: rentalId,
        product_id: productId || null,
        relation_present: Boolean(relatedProduct),
        manual_path_present: Boolean(relatedProduct?.manual_path),
        storage_list_error: lastManualError || null,
      }));
    }

    console.info(JSON.stringify({
      event: "RENTAL_DOCUMENT_ATTACHMENTS_READY",
      rental_id: rentalId,
      product_id: productId || null,
      manual_attachment_included: Boolean(manualAttachmentName),
      manual_attachment_name: manualAttachmentName,
      manual_attachment_source: manualAttachmentSource,
      manual_attachment_path: manualAttachmentPath,
      attachment_count: attachments.length,
      attachment_names: attachments.map((file) => file.name),
    }));

    let totalBytes = 0;
    for (const file of attachments) {
      if (file.mimeType !== "application/pdf" || !file.base64 || !/^[a-zA-Z0-9._-]{1,100}\.pdf$/i.test(file.name)) {
        throw new Error("Wygenerowany załącznik PDF jest nieprawidłowy.");
      }
      totalBytes += Math.floor(file.base64.length * 3 / 4);
    }
    if (totalBytes > 25 * 1024 * 1024) {
      return reply({ success: false, error: "Załączniki przekraczają limit 25 MB." }, 413, req);
    }

    const result = await sendRentalTemplateEmail(
      admin,
      rentalId,
      "documents",
      "documents:" + rentalId + ":" + requestId,
      attachments,
    );
    if (result.duplicate) {
      if (result.status === "sent") return reply({ success: true, already_sent: true, message: "Pakiet dokumentów został już wcześniej wysłany." }, 200, req);
      return reply({ success: false, already_sent: false, error: "To żądanie wysyłki zostało już przetworzone. Odśwież historię wiadomości." }, 409, req);
    }
    return reply({
      success: true,
      attachment_count: attachments.length,
      manual_attachment_included: Boolean(manualAttachmentName),
      manual_attachment_name: manualAttachmentName,
      manual_attachment_source: manualAttachmentSource,
      attachment_names: attachments.map((file) => file.name),
    }, 200, req);
  } catch (error) {
    console.error("send-rental-documents", error);
    return reply({ success: false, error: describeError(error) }, 500, req);
  }
});
