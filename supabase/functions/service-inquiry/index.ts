import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, sendEmail, verifyTurnstile, escapeHtml, validEmail } from "../_shared/http.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const form = await req.formData();
    const firstName = String(form.get("first_name") ?? "").trim();
    const lastName = String(form.get("last_name") ?? "").trim();
    const phone = String(form.get("phone") ?? "").trim();
    const email = String(form.get("email") ?? "").trim();
    const propertyAddress = String(form.get("property_address") ?? "").trim();
    const buildingType = String(form.get("building_type") ?? "").trim();
    const preferredDate = String(form.get("preferred_date") ?? "").trim();
    const description = String(form.get("description") ?? "").trim();
    const serviceId = String(form.get("service_id") ?? "");
    const captchaToken = String(form.get("turnstile_token") ?? "");

    if (!firstName || !lastName || !phone || !validEmail(email) || !propertyAddress ||
        !buildingType || !description || !captchaToken) {
      return json({ error: "Uzupełnij poprawnie wszystkie wymagane pola." }, 400);
    }
    if ([firstName, lastName, phone, propertyAddress, description].some((v) => v.length > 2000)) {
      return json({ error: "Przekroczono dozwoloną długość danych." }, 400);
    }
    const ip = req.headers.get("CF-Connecting-IP") ?? undefined;
    if (!await verifyTurnstile(captchaToken, ip)) return json({ error: "Weryfikacja antyspamowa nie powiodła się." }, 400);

    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));
    const attachmentPaths: string[] = [];
    const files = form.getAll("attachments").filter((item): item is File => item instanceof File);
    if (files.length > 5) return json({ error: "Można dodać maksymalnie 5 załączników." }, 400);

    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) return json({ error: "Każdy załącznik może mieć maksymalnie 8 MB." }, 400);
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type)) {
        return json({ error: "Dozwolone są pliki JPG, PNG, WEBP i PDF." }, 400);
      }
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
      const path = `${crypto.randomUUID()}-${safeName}`;
      const { error: uploadError } = await supabase.storage.from("service-attachments").upload(path, file, {
        contentType: file.type, upsert: false,
      });
      if (uploadError) throw uploadError;
      attachmentPaths.push(path);
    }

    const { data: service } = serviceId
      ? await supabase.from("services").select("id,name").eq("id", serviceId).eq("active", true).maybeSingle()
      : { data: null };
    const { error: insertError } = await supabase.from("service_inquiries").insert({
      service_id: service?.id ?? null, first_name: firstName, last_name: lastName, phone, email,
      property_address: propertyAddress, building_type: buildingType, preferred_date: preferredDate,
      description, attachment_paths: attachmentPaths, status: "new",
    });
    if (insertError) throw insertError;

    await sendEmail(Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com",
      "Nowe zgłoszenie usługi – DIAGRENT",
      `<h2>Nowe zgłoszenie usługi</h2><p>Usługa: ${escapeHtml(service?.name ?? "Pomiary termowizyjne")}</p><p>Klient: ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p><p>Telefon: ${escapeHtml(phone)}</p><p>E-mail: ${escapeHtml(email)}</p><p>Adres nieruchomości: ${escapeHtml(propertyAddress)}</p><p>Rodzaj budynku: ${escapeHtml(buildingType)}</p><p>Preferowany termin: ${escapeHtml(preferredDate)}</p><p>Opis: ${escapeHtml(description)}</p><p>Liczba załączników: ${attachmentPaths.length}</p>`);
    return json({ success: true, message: "Dziękujemy za zgłoszenie! Skontaktujemy się z Tobą w celu omówienia szczegółów." });
  } catch (error) {
    console.error("service-inquiry:", error);
    return json({ error: "Nie udało się wysłać zgłoszenia. Spróbuj ponownie później." }, 500);
  }
});
