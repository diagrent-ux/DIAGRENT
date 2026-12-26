import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, sendEmail, verifyTurnstile, escapeHtml, validEmail, enforceRateLimit } from "../_shared/http.ts";
import { sendRentalTemplateEmail, renderDiagrentEmail } from "../_shared/rental-emails.ts";
import { getRentalBillingGraceHours, rentalBillableDays, calculateRentalPrice } from "../_shared/rental-duration.ts";

// Supabase Edge Runtime exposes this global; declare its narrow type for Deno checks.
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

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
    const street = String(payload.street ?? "").trim();
    const houseNumber = String(payload.house_number ?? "").trim();
    const apartmentNumber = String(payload.apartment_number ?? "").trim();
    const city = String(payload.city ?? "").trim();
    const startAt = new Date(payload.start_at);
    const endAt = new Date(payload.end_at);
    const captchaToken = String(payload.turnstile_token ?? "");
    const submissionKey = String(payload.submission_key ?? "").toLowerCase();
    const notes = String(payload.notes ?? "").trim();
    const couponCode = String(payload.coupon_code ?? "").trim().toUpperCase();
    const validSubmissionKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(submissionKey);
    // Interpret the pickup time in the business timezone, regardless of the caller's device timezone.
    const pickupTimeParts = Number.isFinite(startAt.getTime())
      ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(startAt)
      : [];
    const pickupHour = Number(pickupTimeParts.find(part => part.type === "hour")?.value);
    const pickupMinute = Number(pickupTimeParts.find(part => part.type === "minute")?.value);
    const pickupMinutes = pickupHour * 60 + pickupMinute;
    const returnTimeParts = Number.isFinite(endAt.getTime())
      ? new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Warsaw", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(endAt)
      : [];
    const returnHour = Number(returnTimeParts.find(part => part.type === "hour")?.value);
    const returnMinute = Number(returnTimeParts.find(part => part.type === "minute")?.value);
    const returnMinutes = returnHour * 60 + returnMinute;
    if (!productId || !firstName || !lastName || !phone || !validEmail(email) || !street || !houseNumber || !city || !Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt || !captchaToken || !validSubmissionKey) return json({ error: "Uzupełnij poprawnie wszystkie wymagane pola." }, 400);
    if (firstName.length > 100 || lastName.length > 100 || phone.length > 40 || street.length > 160 || houseNumber.length > 20 || apartmentNumber.length > 20 || city.length > 100 || notes.length > 2000) return json({ error: "Nieprawidłowa długość danych." }, 400);
    const weekdayNumber = (date: Date): number => {
      const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Warsaw", weekday: "short" }).format(date);
      return ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 })[weekday] || 0;
    };
    const pickupDay = weekdayNumber(startAt), returnDay = weekdayNumber(endAt);
    const supabase = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"));
    const billingGraceHours = await getRentalBillingGraceHours(supabase);
    const { data: minimumLeadHours, error: leadHoursError } = await supabase.rpc("get_public_rental_minimum_lead_hours");
    if (leadHoursError) throw leadHoursError;
    const leadHours = Number(minimumLeadHours ?? 2);
    if (!Number.isFinite(leadHours) || leadHours < 0 || leadHours > 168) throw new Error("Invalid minimum booking lead-time configuration");
    const earliestPickupAt = Date.now() + leadHours * 60 * 60 * 1000;
    if (startAt.getTime() < earliestPickupAt) {
      const earliestLabel = new Date(earliestPickupAt).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "long", timeStyle: "short" });
      return json({ error: "Odbiór musi być zaplanowany z wyprzedzeniem co najmniej " + leadHours + " godz. Najwcześniejszy możliwy termin: " + earliestLabel + "." }, 400);
    }
    const { data: hoursRows, error: hoursError } = await supabase.from("rental_weekly_hours")
      .select("day_of_week,is_open,opens_at,closes_at");
    if (hoursError) throw hoursError;
    const hoursByDay = new Map((hoursRows || []).map(row => [Number(row.day_of_week), row]));
    const validateAgainstHours = (_date: Date, minutes: number, day: number, label: string): string => {
      const hours = hoursByDay.get(day);
      if (!hours || !hours.is_open) return "W wybranym dniu nie przyjmujemy odbiorów ani zwrotów (" + label + ").";
      const toMinutes = (value: string): number => { const [hour, minute] = String(value).slice(0,5).split(":").map(Number); return hour*60+minute; };
      if (!Number.isFinite(minutes) || minutes < toMinutes(hours.opens_at) || minutes > toMinutes(hours.closes_at)) {
        return "Godzina " + label + " musi mieścić się w przedziale " + String(hours.opens_at).slice(0,5) + "–" + String(hours.closes_at).slice(0,5) + ".";
      }
      return "";
    };
    const pickupHoursError = validateAgainstHours(startAt, pickupMinutes, pickupDay, "odbioru");
    if (pickupHoursError) return json({ error: pickupHoursError }, 400);
    const returnHoursError = validateAgainstHours(endAt, returnMinutes, returnDay, "zwrotu");
    if (returnHoursError) return json({ error: returnHoursError }, 400);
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

    const [captchaValid, productResult] = await Promise.all([
      verifyTurnstile(captchaToken, req.headers.get("CF-Connecting-IP") ?? undefined),
      supabase.from("products").select("id,name,daily_price,deposit,active,day2_discount_percent,day3_discount_percent,day4plus_discount_percent,weekday_prices,rental_addons").eq("id", productId).maybeSingle()
    ]);
    if (!captchaValid) return json({ error: "Weryfikacja antyspamowa nie powiodła się." }, 400);
    const { data: product, error: productError } = productResult;
    if (productError) {
      console.error("Rental product lookup failed", { productId, code: productError.code, message: productError.message, details: productError.details });
      throw new Error("Product lookup failed: " + productError.message);
    }
    if (!product || !product.active) {
      console.warn("Rental product unavailable", { receivedProductId: productId, found: Boolean(product), active: product?.active ?? null });
      return json({ error: "Wybrany produkt jest niedostępny.", diagnostic: !product ? "PRODUCT_ID_NOT_FOUND" : "PRODUCT_INACTIVE" }, 404);
    }
    const requestedAddons = Array.isArray(payload.selected_addons) ? payload.selected_addons : [];
    if (requestedAddons.length > 20) return json({ error: "Wybrano zbyt wiele dodatków." }, 400);
    const configuredAddons = Array.isArray(product.rental_addons) ? product.rental_addons : [];
    const selectedAddons: Array<{ id: string; name: string; description: string; unit_price: number; quantity: number; total_price: number }> = [];
    const seenAddonIds = new Set<string>();
    for (const requestedAddon of requestedAddons) {
      if (!requestedAddon || typeof requestedAddon !== "object" || Array.isArray(requestedAddon)) {
        return json({ error: "Nieprawidłowe dane wybranych dodatków." }, 400);
      }
      const requested = requestedAddon as Record<string, unknown>;
      const addonId = String(requested.id ?? "").trim();
      const quantity = Number(requested.quantity);
      if (!addonId || !Number.isInteger(quantity) || quantity < 1 || quantity > 99 || seenAddonIds.has(addonId)) {
        return json({ error: "Nieprawidłowa ilość wybranego dodatku." }, 400);
      }
      seenAddonIds.add(addonId);
      const configured = configuredAddons.find((item: any) => String(item?.id ?? "") === addonId);
      if (!configured || configured.active === false) {
        return json({ error: "Jeden z wybranych dodatków nie jest już dostępny. Odśwież formularz i spróbuj ponownie." }, 400);
      }
      const addonName = String(configured.name ?? "").trim();
      const addonDescription = String(configured.description ?? "").trim();
      const unitPrice = Number(configured.unit_price);
      if (!addonName || addonName.length > 80 || addonDescription.length > 240 ||
          !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000) {
        throw new Error("Invalid rental add-on configuration for product " + product.id);
      }
      selectedAddons.push({
        id: addonId,
        name: addonName,
        description: addonDescription,
        unit_price: Number(unitPrice.toFixed(2)),
        quantity,
        total_price: Number((unitPrice * quantity).toFixed(2)),
      });
    }
    const addonsTotal = Number(selectedAddons.reduce((sum, addon) => sum + addon.total_price, 0).toFixed(2));
    // Independent checks run together. Availability remains authoritative on the server.
    const [rateLimitAllowed, availabilityResult, hourAvailabilityResult] = await Promise.all([
      enforceRateLimit(supabase, req, "rental-inquiry", 5, 900),
      supabase.rpc("check_public_rental_availability", {
        p_product_id: product.id,
        p_from: startAt.toISOString(),
        p_until: endAt.toISOString()
      }),
      supabase.rpc("check_public_rental_hour_availability", {
        p_pickup_at: startAt.toISOString(),
        p_return_at: endAt.toISOString()
      })
    ]);
    if (!rateLimitAllowed) return json({ error: "Wysłano już kilka zapytań. Spróbuj ponownie za 15 minut." }, 429);
    if (hourAvailabilityResult.error) throw hourAvailabilityResult.error;
    if (hourAvailabilityResult.data !== true) {
      return json({ error: "Wybrana godzina odbioru lub zwrotu jest zablokowana. Wybierz inną godzinę." }, 409);
    }
    if (availabilityResult.error) throw availabilityResult.error;
    if (availabilityResult.data !== true) {
      let nextAvailableFrom: string | null = null;
      let unavailableFrom: string | null = null;
      let unavailableUntil: string | null = null;
      const { data: availabilityInfo, error: availabilityInfoError } = await supabase.rpc("get_public_rental_availability_info", {
        p_product_id: product.id,
        p_from: startAt.toISOString(),
        p_until: endAt.toISOString()
      });
      if (availabilityInfoError) {
        // The existing overlap check remains authoritative if the optional date hint is not deployed yet.
        console.warn("Could not calculate unavailable rental dates and next available start:", availabilityInfoError);
      } else {
        nextAvailableFrom = availabilityInfo?.next_available_from ?? null;
        unavailableFrom = availabilityInfo?.unavailable_from ?? null;
        unavailableUntil = availabilityInfo?.unavailable_until ?? null;
      }
      return json({
        error: "Przepraszamy, wynajem w tych dniach jest niemożliwy.",
        next_available_from: nextAvailableFrom,
        unavailable_from: unavailableFrom,
        unavailable_until: unavailableUntil
      }, 409);
    }
    const rentalDays = rentalBillableDays(startAt, endAt, billingGraceHours, hoursRows || []);
    const pricing = calculateRentalPrice(
      startAt, rentalDays, Number(product.daily_price), product.weekday_prices || {},
      { day2: product.day2_discount_percent, day3: product.day3_discount_percent, day4plus: product.day4plus_discount_percent },
      couponCode ? 0 : null,
    );
    const undiscountedTotal = pricing.undiscounted;
    let totalPrice = pricing.total;
    const { data: defaultPickupLocation, error: pickupLocationError } = await supabase
      .from("pickup_locations").select("id,address")
      .eq("is_default", true).eq("active", true).maybeSingle();
    if (pickupLocationError) throw pickupLocationError;
    const pickupPlace = String(defaultPickupLocation?.address || "Miejsce odbioru zostanie ustalone indywidualnie.");
    let couponDiscountPercent: number | null = null;
    let couponDiscountAmount = 0;
    let couponClaimed = false;
    if (couponCode) {
      const { data: claimData, error: claimError } = await supabase.rpc("claim_rental_coupon", {
        p_code: couponCode,
        p_submission_key: submissionKey,
        p_product_id: product.id
      }).maybeSingle();
      const claim = claimData as { valid: boolean; message?: string; already_claimed?: boolean; discount_percent: number } | null;
      if (claimError) throw claimError;
      if (!claim?.valid) return json({ error: claim?.message || "Kod rabatowy jest nieprawidłowy, wygasł lub wykorzystano już limit." }, 400);
      couponClaimed = !claim.already_claimed;
      couponDiscountPercent = Number(claim.discount_percent);
      couponDiscountAmount = Number((undiscountedTotal * couponDiscountPercent / 100).toFixed(2));
      totalPrice = Number((totalPrice - couponDiscountAmount).toFixed(2));
    }
    // Add-ons are priced per item and are not affected by rental/coupon discounts.
    totalPrice = Number((totalPrice + addonsTotal).toFixed(2));

    const { data: inquiry, error: insertError } = await supabase.from("rental_inquiries").insert({ submission_key: submissionKey, product_id: product.id, first_name: firstName, last_name: lastName, phone, email, street, house_number: houseNumber, apartment_number: apartmentNumber || null, city, start_at: startAt.toISOString(), end_at: endAt.toISOString(), rental_days: rentalDays, daily_price: product.daily_price, total_price: totalPrice, deposit: product.deposit, pickup_location_id: defaultPickupLocation?.id ?? null, pickup_place: pickupPlace, source: "website", coupon_code: couponCode || null, coupon_discount_percent: couponDiscountPercent, coupon_discount_amount: couponDiscountAmount, selected_addons: selectedAddons, notes: notes || null, status: "pending", notification_status: "pending", notification_next_attempt_at: new Date(Date.now() + 15 * 60000).toISOString() }).select("id").single();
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
    if (insertError || !inquiry) {
      if (couponClaimed) {
        const { error: releaseError } = await supabase.rpc("release_rental_coupon_claim", { p_submission_key: submissionKey });
        if (releaseError) console.error("Could not release coupon claim after failed inquiry insert:", releaseError);
      }
      throw insertError ?? new Error("Rental inquiry was not created");
    }
    if (couponCode) {
      const { error: redemptionLinkError } = await supabase.from("rental_coupon_redemptions")
        .update({ rental_inquiry_id: inquiry.id })
        .eq("submission_key", submissionKey);
      if (redemptionLinkError) console.error("Could not link coupon redemption to rental inquiry:", redemptionLinkError);
    }
    // Email delivery is deliberately detached from the customer response.
    // The inquiry is already saved; EdgeRuntime.waitUntil keeps the notification task alive.
    const adminEmailHtml = renderDiagrentEmail("Nowe zapytanie o wynajem",
      '<p><b>Produkt:</b> ' + escapeHtml(product.name) + '</p>' +
      '<p><b>Klient:</b> ' + escapeHtml(firstName) + ' ' + escapeHtml(lastName) + '</p>' +
      '<p><b>Telefon:</b> ' + escapeHtml(phone) + '</p>' +
      '<p><b>E-mail:</b> ' + escapeHtml(email) + '</p>' +
      '<p><b>Adres klienta:</b> ' + escapeHtml(street) + ' ' + escapeHtml(houseNumber) +
        (apartmentNumber ? '/' + escapeHtml(apartmentNumber) : '') + ', ' + escapeHtml(city) + '</p>' +
      '<p><b>Termin:</b> ' + escapeHtml(startAt.toLocaleString("pl-PL")) + ' – ' +
        escapeHtml(endAt.toLocaleString("pl-PL")) + '</p>' +
      '<p><b>Liczba dni:</b> ' + rentalDays + '</p>' +
      '<p><b>Cena wynajmu (po rabacie):</b> ' + Number((totalPrice - addonsTotal).toFixed(2)).toFixed(2) + ' zł</p>' +
      (selectedAddons.length
        ? '<p><b>Dodatki:</b></p><ul>' + selectedAddons.map(addon =>
            '<li>' + escapeHtml(addon.name) + ' — ' + addon.quantity + ' × ' + addon.unit_price.toFixed(2) +
            ' zł = ' + addon.total_price.toFixed(2) + ' zł</li>'
          ).join('') + '</ul>'
        : '') +
      '<p><b>Kwota łącznie:</b> ' + totalPrice.toFixed(2) + ' zł</p>' +
      '<p><b>Kaucja:</b> ' + Number(product.deposit).toFixed(2) + ' zł</p>' +
      '<p><b>Dodatkowe informacje:</b> ' + escapeHtml(notes || "Brak").replace(/\n/g, "<br>") + '</p>');
    const notificationTask = (async () => {
      const adminEmailTask = sendEmail(
        Deno.env.get("ADMIN_NOTIFICATION_EMAIL") ?? "diagrent@gmail.com",
        "Nowe zapytanie o wynajem – DIAGRENT",
        adminEmailHtml
      ).then(() => null).catch(mailError => {
        console.error("Rental inquiry saved, but admin notification email failed:", mailError);
        return mailError instanceof Error ? mailError.message.slice(0, 1000) : "Unknown email error";
      });
      const customerEmailTask = sendRentalTemplateEmail(supabase, inquiry.id, "received", "received:" + inquiry.id)
        .catch(mailError => {
          console.error("Rental inquiry saved, but customer receipt email failed:", mailError);
          return null;
        });
      const [adminEmailError] = await Promise.all([adminEmailTask, customerEmailTask]);
      const attemptedAt = new Date();
      const notificationStatus = adminEmailError ? "failed" : "sent";
      const { error: statusError } = await supabase.from("rental_inquiries").update({
        notification_status: notificationStatus,
        notification_error: adminEmailError,
        notification_attempts: 1,
        notification_last_attempt_at: attemptedAt.toISOString(),
        notification_next_attempt_at: adminEmailError
          ? new Date(attemptedAt.getTime() + 5 * 60000).toISOString()
          : null
      }).eq("id", inquiry.id);
      if (statusError) console.error("Could not save rental notification status:", statusError);
    })();
    EdgeRuntime.waitUntil(notificationTask);
    return json({
      success: true,
      notification_pending: true,
      message: "Dziękujemy za zapytanie! Wyślemy potwierdzenie jego otrzymania na podany adres e-mail. Jeśli nie otrzymasz wiadomości w ciągu 24 godzin, sprawdź folder SPAM."
    });
  } catch (error) {
    console.error("rental-inquiry:", error);
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("GLOBAL_RENTAL_TIME_BLOCK_CONFLICT")) {
      return json({ error: "Wybrana godzina odbioru lub zwrotu została właśnie zablokowana. Wybierz inną godzinę." }, 409);
    }
    if (detail.includes("RENTAL_CALENDAR_DAY_CONFLICT") || detail.includes("RENTAL_CALENDAR_BLOCK_CONFLICT")) {
      return json({ error: "Wybrany termin jest niedostępny. Odbiór ani zwrot nie mogą przypadać w czasie blokady DIAGRENT lub niedostępności urządzenia." }, 409);
    }
    return json({ error: "Nie udało się wysłać zapytania. Spróbuj ponownie później." }, 500);
  }
});
