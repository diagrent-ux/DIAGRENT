import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";
import { buildRentalDocumentEmailAttachments, buildRentalReceiptPdf } from "../_shared/rental-documents-pdf.ts";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("SITE_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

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
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ success: false, error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const auth = req.headers.get("Authorization") || "";
    if (!auth.startsWith("Bearer ")) return reply({ success: false, error: "Unauthorized" }, 401);

    const userClient = createClient(url, anon);
    const { data: { user }, error: userError } = await userClient.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
    if (userError || !user) return reply({ success: false, error: "Unauthorized" }, 401);

    const admin = createClient(url, service);
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (profileError || profile?.role !== "admin") return reply({ success: false, error: "Forbidden" }, 403);

    const data = await req.json();
    const rentalId = String(data.rental_id || "");
    const requestId = String(data.request_id || "");
    if (!/^[0-9a-f-]{36}$/i.test(rentalId) || !/^[0-9a-f-]{36}$/i.test(requestId)) {
      return reply({ success: false, error: "Nieprawidłowy identyfikator wynajmu lub żądania." }, 400);
    }

    const { data: rental, error: rentalError } = await admin.from("rental_inquiries")
      .select("*,products(name,serial_number,manual_path)").eq("id", rentalId).single();
    if (rentalError || !rental || !["confirmed", "completed"].includes(rental.status)) {
      return reply({
        success: false,
        error: "Dokumenty można wysłać wyłącznie dla potwierdzonego lub zakończonego wynajmu.",
      }, 409);
    }

    const { data: lessor, error: lessorError } = await admin.from("lessor_settings")
      .select("full_name,postal_address,email,phone").eq("id", 1).maybeSingle();
    if (lessorError) throw lessorError;
    if (!lessor?.full_name || !lessor?.postal_address || !lessor?.email || !lessor?.phone) {
      return reply({
        success: false,
        error: "Uzupełnij dane wynajmującego w zakładce Ustawienia przed wysłaniem dokumentów.",
      }, 409);
    }

    const { data: previous, error: previousError } = await admin.from("rental_email_log")
      .select("id").eq("rental_id", rentalId).eq("template_code", "documents")
      .eq("status", "sent").limit(1);
    if (previousError) throw previousError;
    if (previous?.length && !data.allow_resend) {
      return reply({
        success: false,
        already_sent: true,
        error: "Pakiet dokumentów był już wysłany. Czy chcesz wysłać go ponownie?",
      }, 409);
    }

    const attachments = await buildRentalDocumentEmailAttachments(rental, lessor, data.document_data);
    if (attachments.length !== 5) throw new Error("Nie udało się wygenerować kompletu pięciu dokumentów PDF.");

    // Attach one stable, order-linked receipt when a payment has been recorded.
    if (rental.payment_recorded_at && Number(rental.payment_amount) > 0) {
      const { data: receiptData, error: receiptError } = await admin.rpc("get_or_create_rental_receipt", { p_inquiry_id: rentalId });
      if (receiptError || !receiptData?.receipt_number) throw new Error("Nie udało się przygotować rachunku: " + (receiptError?.message || "brak numeru rachunku"));
      let receiptBytes: Uint8Array;
      const receiptPath = String(receiptData.storage_path || (rentalId + "/receipt/" + String(receiptData.receipt_number).replace(/[^a-zA-Z0-9._-]/g, "_") + ".pdf"));
      if (!receiptPath.startsWith(rentalId + "/receipt/") || !receiptPath.toLowerCase().endsWith(".pdf")) throw new Error("Nieprawidłowa ścieżka archiwum rachunku.");
      if (receiptData.storage_path) {
        const { data: savedReceipt, error: savedReceiptError } = await admin.storage.from("rental-documents").download(receiptPath);
        if (savedReceiptError || !savedReceipt) throw new Error("Nie udało się pobrać zapisanego rachunku: " + (savedReceiptError?.message || "brak pliku"));
        receiptBytes = new Uint8Array(await savedReceipt.arrayBuffer());
      } else {
        receiptBytes = await buildRentalReceiptPdf(rental, lessor, String(receiptData.receipt_number), receiptData);
        const { error: uploadReceiptError } = await admin.storage.from("rental-documents").upload(receiptPath, new Blob([Uint8Array.from(receiptBytes).buffer as ArrayBuffer], { type: "application/pdf" }), { contentType: "application/pdf", upsert: true });
        if (uploadReceiptError) throw new Error("Nie udało się zapisać rachunku w archiwum: " + uploadReceiptError.message);
        const fileName = String(receiptData.receipt_number).replace(/[^a-zA-Z0-9._-]/g, "_") + ".pdf";
        const { error: updateReceiptError } = await admin.from("rental_receipts").update({ storage_path: receiptPath, file_name: fileName }).eq("inquiry_id", rentalId);
        if (updateReceiptError) throw new Error("Nie udało się powiązać rachunku z wynajmem: " + updateReceiptError.message);
      }
      let binary = "";
      for (let offset = 0; offset < receiptBytes.length; offset += 0x8000) binary += String.fromCharCode(...receiptBytes.subarray(offset, Math.min(offset + 0x8000, receiptBytes.length)));
      attachments.push({ name: String(receiptData.receipt_number).replace(/[^a-zA-Z0-9._-]/g, "_") + ".pdf", mimeType: "application/pdf", base64: btoa(binary) });
      const { error: ledgerError } = await admin.from("dn_records").update({ document_number: String(receiptData.receipt_number), document_requested: true, document_type: "Rachunek", document_issued_at: String(receiptData.payment_date || new Date().toISOString()).slice(0, 10) }).eq("rental_inquiry_id", rentalId);
      if (ledgerError) throw new Error("Nie udało się zaktualizować ewidencji działalności nierejestrowanej: " + ledgerError.message);
    }

    const product = Array.isArray(rental.products) ? rental.products[0] : rental.products;
    if (product?.manual_path) {
      const manualPath = String(product.manual_path);
      if (!manualPath.startsWith(String(rental.product_id) + "/") || !/^[a-zA-Z0-9._/-]+\.pdf$/i.test(manualPath)) {
        throw new Error("Nieprawidłowa ścieżka instrukcji przypisanej do produktu.");
      }
      const { data: manualFile, error: manualError } = await admin.storage.from("product-manuals").download(manualPath);
      if (manualError || !manualFile) throw new Error("Nie udało się pobrać instrukcji produktu: " + (manualError?.message || "brak pliku"));
      if (manualFile.size > 10 * 1024 * 1024) throw new Error("Instrukcja produktu przekracza limit 10 MB.");
      const manualBytes = new Uint8Array(await manualFile.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < manualBytes.length; offset += 0x8000) {
        binary += String.fromCharCode(...manualBytes.subarray(offset, Math.min(offset + 0x8000, manualBytes.length)));
      }
      const productName = String(product.name || "Instrukcja").normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "Instrukcja";
      attachments.push({ name: productName + "-instrukcja.pdf", mimeType: "application/pdf", base64: btoa(binary) });
    }

    let totalBytes = 0;
    for (const file of attachments) {
      if (file.mimeType !== "application/pdf" || !file.base64 || !/^[a-zA-Z0-9._-]{1,100}\.pdf$/i.test(file.name)) {
        throw new Error("Wygenerowany załącznik PDF jest nieprawidłowy.");
      }
      totalBytes += Math.floor(file.base64.length * 3 / 4);
    }
    if (totalBytes > 25 * 1024 * 1024) {
      return reply({ success: false, error: "Załączniki przekraczają limit 25 MB." }, 413);
    }

    const result = await sendRentalTemplateEmail(
      admin,
      rentalId,
      "documents",
      "documents:" + rentalId + ":" + requestId,
      attachments,
    );
    if (result.duplicate) {
      return reply({
        success: false,
        already_sent: result.status === "sent",
        error: result.status === "sent" ? "Pakiet dokumentów został już wysłany." : "To żądanie wysyłki zostało już przetworzone. Odśwież historię wiadomości.",
      }, 409);
    }
    return reply({ success: true });
  } catch (error) {
    console.error("send-rental-documents", error);
    return reply({ success: false, error: describeError(error) }, 500);
  }
});
