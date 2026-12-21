import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";
import { buildRentalDocumentEmailAttachments } from "../_shared/rental-documents-pdf.ts";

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
        success: true,
        already_sent: true,
        message: "Pakiet dokumentów został już wcześniej wysłany.",
      });
    }

    const attachments = await buildRentalDocumentEmailAttachments(rental, lessor, data.document_data);
    if (attachments.length !== 5) throw new Error("Nie udało się wygenerować kompletu pięciu dokumentów PDF.");

    // Read the product row separately instead of relying only on the embedded
    // PostgREST relation. This ensures the latest saved manual_path is used.
    const relatedProduct = Array.isArray(rental.products) ? rental.products[0] : rental.products;
    let product = relatedProduct;
    if (rental.product_id) {
      const { data: productRecord, error: productLookupError } = await admin.from("products")
        .select("name,manual_path").eq("id", rental.product_id).maybeSingle();
      if (productLookupError) throw productLookupError;
      if (productRecord) product = productRecord;
    }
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
    } else {
      console.warn("send-rental-documents: no manufacturer manual assigned to product", rental.product_id);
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
      if (result.status === "sent") return reply({ success: true, already_sent: true, message: "Pakiet dokumentów został już wcześniej wysłany." });
      return reply({ success: false, already_sent: false, error: "To żądanie wysyłki zostało już przetworzone. Odśwież historię wiadomości." }, 409);
    }
    return reply({ success: true });
  } catch (error) {
    console.error("send-rental-documents", error);
    return reply({ success: false, error: describeError(error) }, 500);
  }
});
