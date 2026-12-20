import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, sendEmail, verifyTurnstile, escapeHtml, validEmail, enforceRateLimit } from "../_shared/http.ts";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";
import { rentalCalendarDays } from "../_shared/rental-duration.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const payload = await req.json();
    const productId = String(payload.product_id ?? "");
    const firstName = String(payload.first_name ?? "").trim();
    const lastName = String(payload.last_name ?? "").trim();
    const phone = String(payload.phone ?? "").trim();
    const email = String(payload.email ?? "").trim();
    const startAt = new Date(payload.start_at);
    const endAt = new Date(payload.end_at);
    const captchaToken = String(payload.turnstile_token ?? "");
    const submissionKey = String(payload.submission_key ?? "").toLowerCase();
    const notes = String(payload.notes ?? "").trim();
    const couponCode = String(payload.coupon_code ?? "").trim().toUpperCase();
    const validSubmissionKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(submissionKey);
    if (!productId || !firstName || !lastName || !phone || !validEmail(email) || !Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt || !captchaToken || !validSubmissionKey) return json({ error: "Uzupełnij poprawnie wszystkie wymagane pola." }, 400);
    if (firstName.length > 100 || lastName.length > 100 || phone.length > 40 || notes.length > 2000) return json({ error: "Nieprawidłowa długość danych." }, 400);
    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));

    // A retry with the same key returns the already-created inquiry without
    // inserting a second row or sending another notification email.
    const { data: existingInquiry, error: existingError } = await supabase
      .from("rental_inquiries").select("id")
      .eq("submission_key", submissionKey).maybeSingle();
    if (existingError) throw existingError;
    if (existingInquiry) return json({
      success: true,
      duplicate: true,
      notification_sent: null,
      message: "To zapytanie zostało już przyjęte. Nie wysłaliśmy go ponownie."
    });

    if (!await verifyTurnstile(captchaToken, req.headers.get("CF-Connecting-IP") ?? undefined)) return json({ error: "Weryfikacja antyspamowa nie powiodła się." }, 400);
    if (!await enforceRateLimit(supabase, req, "rental-inquiry", 5, 900)) return json({ error: "Wysłano już kilka zapytań. Spróbuj ponownie za 15 minut." }, 429);
    const { data: product, error: productError } = await supabase.from("products").select("id,name,daily_price,deposit,active,day2_discount_percent,day3_discount_percent,day4plus_discount_percent").eq("id", productId).maybeSingle();
    if (productError) {
      console.error("Rental product lookup failed", { productId, code: productError.code, message: productError.message, details: productError.details });
      throw new Error("Product lookup failed: " + productError.message);
    }
    if (!product || !product.active) {
      console.warn("Rental product unavailable", { receivedProductId: productId, found: Boolean(product), active: product?.active ?? null });
      return json({ error: "Wybrany produkt jest niedostępny.", diagnostic: !product ? "PRODUCT_ID_NOT_FOUND" : "PRODUCT_INACTIVE" }, 404);
    }
    // Availability is reserved by whole calendar days in the Europe/Warsaw timezone.
    // Both pending inquiries and confirmed rentals block the product.
    const warsawDate = (value: Date) => new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(value);
    const warsawMidnight = (dateKey: string) => {
      const guess = new Date(`${dateKey}T00:00:00.000Z`);
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"
      }).formatToParts(guess);
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day),
        Number(values.hour), Number(values.minute), Number(values.second));
      return new Date(guess.getTime() - (represented - guess.getTime()));
    };
    const nextDateKey = (key: string) => {
      const [year, month, day] = key.split("-").map(Number);
      return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
    };
    const firstDay = warsawDate(startAt);
    const dayAfterLast = nextDateKey(warsawDate(endAt));
    const rangeStart = warsawMidnight(firstDay).toISOString();
    const rangeEnd = warsawMidnight(dayAfterLast).toISOString();
    const { data: overlaps, error: overlapError } = await supabase
      .from("rental_inquiries").select("id")
      .eq("product_id", product.id).in("status", ["pending", "confirmed"])
      .lt("start_at", rangeEnd).gte("end_at", rangeStart).limit(1);
    if (overlapError) throw overlapError;
    const { data: blocks, error: blockError } = await supabase
      .from("availability_blocks").select("id")
      .or(`product_id.is.null,product_id.eq.${product.id}`)
      .lt("starts_at", rangeEnd).gte("ends_at", rangeStart).limit(1);
    if (blockError) throw blockError;
    if (overlaps?.length || blocks?.length) return json({ error: "Wybrany termin jest już niedostępny. Wybierz inny termin lub skontaktuj się z nami." }, 409);
    const rentalDays = rentalCalendarDays(startAt, endAt);
    const baseDailyPrice = Number(product.daily_price);
    const undiscountedTotal = Number((rentalDays * baseDailyPrice).toFixed(2));
    let totalPrice = 0;
    if (couponCode) {
      // A coupon replaces the multi-day discount and applies to the full, undiscounted rental amount.
      totalPrice = undiscountedTotal;
    } else {
      for (let day = 1; day <= rentalDays; day++) {
        const discount = day === 1 ? 0 : day === 2 ? Number(product.day2_discount_percent ?? 10) : day === 3 ? Number(product.day3_discount_percent ?? 20) : Number(product.day4plus_discount_percent ?? 30);
        totalPrice += baseDailyPrice * (1 - discount / 100);
      }
    }
    totalPrice = Number(totalPrice.toFixed(2));
    let couponDiscountPercent: number | null = null;
    let couponDiscountAmount = 0;
    if (couponCode) {
      const { data: coupon, error: couponError } = await supabase.from("rental_coupons").select("code,discount_percent,active,expires_at").eq("code", couponCode).maybeSingle();
      if (couponError) throw couponError;
      if (!coupon || !coupon.active || (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now())) {
        return json({ error: "Kod rabatowy jest nieprawidłowy lub wygasł. Sprawdź kod i spróbuj ponownie." }, 400);
      }
      couponDiscountPercent = Number(coupon.discount_percent);
      couponDiscountAmount = Number((undiscountedTotal * couponDiscountPercent / 100).toFixed(2));
      totalPrice = Number((totalPrice - couponDiscountAmount).toFixed(2));
    }
    const { data: inquiry, error: insertError } = await supabase.from("rental_inquiries").insert({ submission_key: submissionKey, product_id: product.id, first_name: firstName, last_name: lastName, phone, email, start_at: startAt.toISOString(), end_at: endAt.toISOString(), rental_days: rentalDays, daily_price: product.daily_price, total_price: totalPrice, deposit: product.deposit, coupon_code: couponCode || null, coupon_discount_percent: couponDiscountPercent, coupon_discount_amount: couponDiscountAmount, notes: notes || null, status: "pending", notification_status: "pending" }).select("id").single();
    if (insertError?.code === "23505") {
      const { data: duplicateInquiry, error: duplicateError } = await supabase
        .from("rental_inquiries").select("id")
        .eq("submission_key", submissionKey).maybeSingle();
      if (duplicateError) throw duplicateError;
      if (duplicateInquiry) return json({
        success: true,
        duplicate: true,
        notification_sent: null,
        message: "To zapytanie zostało już przyjęte. Nie wysłaliśmy go ponownie."
      });
    }
    if (insertError || !inquiry) throw insertError ?? new Error("Rental inquiry was not created");
    let customerEmailSent = false;
    try {
      const customerEmail = await sendRentalTemplateEmail(supabase, inquiry.id, "received", "received:" + inquiry.id);
      customerEmailSent = customerEmail.sent;
    } catch (mailError) {
      console.error("Rental inquiry saved, but customer receipt email failed:", mailError);
    }
    let notificationStatus = "sent";
    let notificationError: string | null = null;
    try {
      await sendEmail(Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com", "Nowe zapytanie o wynajem – DIAGRENT", `<h2>Nowe zapytanie o wynajem</h2><p>Produkt: ${escapeHtml(product.name)}</p><p>Klient: ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p><p>Telefon: ${escapeHtml(phone)}</p><p>E-mail: ${escapeHtml(email)}</p><p>Termin: ${escapeHtml(startAt.toLocaleString("pl-PL"))} – ${escapeHtml(endAt.toLocaleString("pl-PL"))}</p><p>Liczba dób: ${rentalDays}</p><p>Cena: ${totalPrice.toFixed(2)} zł</p><p>Kaucja: ${Number(product.deposit).toFixed(2)} zł</p><p>Dodatkowe informacje: ${escapeHtml(notes || "Brak")}</p>`);
    } catch (mailError) {
      notificationStatus = "failed";
      notificationError = mailError instanceof Error ? mailError.message.slice(0, 1000) : "Unknown email error";
      console.error("Rental inquiry saved, but notification email failed:", mailError);
    }
    await supabase.from("rental_inquiries").update({ notification_status: notificationStatus, notification_error: notificationError, notification_attempts: 1, notification_last_attempt_at: new Date().toISOString(), notification_next_attempt_at: notificationStatus === "failed" ? new Date(Date.now() + 5 * 60000).toISOString() : null }).eq("id", inquiry.id);
    return json({ success: true, notification_sent: notificationStatus === "sent", customer_email_sent: customerEmailSent, message: "Dziękujemy za zapytanie! Sprawdzimy dostępność sprzętu i skontaktujemy się z Tobą w celu potwierdzenia wynajmu." });
  } catch (error) { console.error("rental-inquiry:", error); return json({ error: "Nie udało się wysłać zapytania. Spróbuj ponownie później." }, 500); }
});
