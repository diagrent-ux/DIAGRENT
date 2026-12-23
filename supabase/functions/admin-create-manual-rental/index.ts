import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, validEmail } from "../_shared/http.ts";
import { rentalCalendarDays } from "../_shared/rental-duration.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  // This project does not ship generated Database types; keep the service-role client dynamically typed like the existing Edge Functions.
  let admin: any = null;
  let submissionKey = "";
  let couponClaimed = false;

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Brak autoryzacji." }, 401);

    const url = requiredEnv("SUPABASE_URL");
    const anonKey = requiredEnv("SUPABASE_ANON_KEY");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient = createClient(url, anonKey);
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return json({ error: "Nieprawidłowa sesja administratora." }, 401);

    admin = createClient(url, serviceKey);
    const { data: profile, error: profileError } = await admin
      .from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (String(profile?.role ?? "").trim().toLowerCase() !== "admin") {
      return json({ error: "Brak uprawnień administratora." }, 403);
    }

    const payload = await req.json();
    const productId = String(payload.product_id ?? "").trim();
    const firstName = String(payload.first_name ?? "").trim();
    const lastName = String(payload.last_name ?? "").trim();
    const phone = String(payload.phone ?? "").trim();
    const email = String(payload.email ?? "").trim();
    const street = String(payload.street ?? "").trim();
    const houseNumber = String(payload.house_number ?? "").trim();
    const apartmentNumber = String(payload.apartment_number ?? "").trim();
    const city = String(payload.city ?? "").trim();
    const notes = String(payload.notes ?? "").trim();
    const couponCode = String(payload.coupon_code ?? "").trim().toUpperCase();
    const pickupLocationId = String(payload.pickup_location_id ?? "").trim();
    const requestedPickupPlace = String(payload.pickup_place ?? "").trim();
    const startAt = new Date(payload.start_at);
    const endAt = new Date(payload.end_at);

    if (!productId || !firstName || !lastName || !phone || !validEmail(email)
      || !street || !houseNumber || !city
      || !Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt) {
      return json({ error: "Uzupełnij poprawnie wymagane dane klienta, produktu i terminu." }, 400);
    }
    if (firstName.length > 100 || lastName.length > 100 || phone.length > 40 || email.length > 254
      || street.length > 160 || houseNumber.length > 20 || apartmentNumber.length > 20
      || city.length > 100 || notes.length > 2000 || couponCode.length > 80
      || requestedPickupPlace.length > 500) {
      return json({ error: "Przekroczono dopuszczalną długość jednego z pól." }, 400);
    }

    const { data: product, error: productError } = await admin
      .from("products")
      .select("id,name,daily_price,deposit,active,day2_discount_percent,day3_discount_percent,day4plus_discount_percent")
      .eq("id", productId).maybeSingle();
    if (productError) throw productError;
    if (!product || !product.active) return json({ error: "Wybrany produkt jest niedostępny." }, 404);

    let pickupLocation: { id: string; name: string; address: string } | null = null;
    if (pickupLocationId) {
      const { data, error } = await admin.from("pickup_locations")
        .select("id,name,address").eq("id", pickupLocationId).eq("active", true).maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Wybrana lokalizacja odbioru jest nieaktywna lub nie istnieje." }, 400);
      pickupLocation = data;
    } else if (!requestedPickupPlace) {
      const { data, error } = await admin.from("pickup_locations")
        .select("id,name,address").eq("is_default", true).eq("active", true).maybeSingle();
      if (error) throw error;
      pickupLocation = data;
    }

    // A selected location is authoritative; custom text is used only when no location was selected.
    const pickupPlace = pickupLocation?.address
      ? String(pickupLocation.address).trim()
      : requestedPickupPlace
        || "Miejsce odbioru zostanie ustalone indywidualnie.";

    const { data: overlaps, error: overlapError } = await admin.from("rental_inquiries")
      .select("id").eq("product_id", product.id).in("status", ["pending", "confirmed"])
      .lt("start_at", endAt.toISOString()).gt("end_at", startAt.toISOString()).limit(1);
    if (overlapError) throw overlapError;
    const { data: blocks, error: blockError } = await admin.from("availability_blocks")
      .select("id").or(`product_id.is.null,product_id.eq.${product.id}`)
      .lt("starts_at", endAt.toISOString()).gt("ends_at", startAt.toISOString()).limit(1);
    if (blockError) throw blockError;
    if (overlaps?.length || blocks?.length) {
      return json({ error: "Wybrany termin koliduje z innym wynajmem lub blokadą kalendarza. Sprawdź dostępność przed dodaniem zamówienia." }, 409);
    }

    const rentalDays = rentalCalendarDays(startAt, endAt);
    const dailyPrice = Number(product.daily_price);
    const undiscountedTotal = Number((rentalDays * dailyPrice).toFixed(2));
    let calculatedTotal = 0;
    for (let day = 1; day <= rentalDays; day++) {
      const discount = day === 1 ? 0
        : day === 2 ? Number(product.day2_discount_percent ?? 10)
        : day === 3 ? Number(product.day3_discount_percent ?? 20)
        : Number(product.day4plus_discount_percent ?? 30);
      calculatedTotal += dailyPrice * (1 - discount / 100);
    }
    calculatedTotal = Number(calculatedTotal.toFixed(2));

    const customTotal = payload.total_price === "" || payload.total_price == null ? null : Number(payload.total_price);
    const customDeposit = payload.deposit === "" || payload.deposit == null ? null : Number(payload.deposit);
    if ((customTotal !== null && (!Number.isFinite(customTotal) || customTotal < 0 || customTotal > 1000000))
      || (customDeposit !== null && (!Number.isFinite(customDeposit) || customDeposit < 0 || customDeposit > 1000000))) {
      return json({ error: "Cena lub kaucja musi być prawidłową kwotą nieujemną." }, 400);
    }

    let totalPrice = customTotal === null ? calculatedTotal : Number(customTotal.toFixed(2));
    const deposit = customDeposit === null ? Number(product.deposit) : Number(customDeposit.toFixed(2));
    let couponDiscountPercent: number | null = null;
    let couponDiscountAmount = 0;
    submissionKey = crypto.randomUUID();

    if (couponCode) {
      const { data: claimData, error: claimError } = await admin.rpc("claim_rental_coupon", {
        p_code: couponCode,
        p_submission_key: submissionKey,
        p_product_id: product.id,
      }).maybeSingle();
      if (claimError) throw claimError;
      const claim = claimData as { valid: boolean; message?: string; already_claimed?: boolean; discount_percent: number } | null;
      if (!claim?.valid) return json({ error: claim?.message || "Kod rabatowy jest nieprawidłowy lub nie dotyczy wybranego produktu." }, 400);
      couponClaimed = !claim.already_claimed;
      couponDiscountPercent = Number(claim.discount_percent);
      const couponBase = customTotal === null ? undiscountedTotal : totalPrice;
      couponDiscountAmount = Number((couponBase * couponDiscountPercent / 100).toFixed(2));
      totalPrice = Number((couponBase - couponDiscountAmount).toFixed(2));
    }

    const { data: inquiry, error: insertError } = await admin.from("rental_inquiries").insert({
      submission_key: submissionKey,
      product_id: product.id,
      first_name: firstName,
      last_name: lastName,
      phone,
      email,
      street,
      house_number: houseNumber,
      apartment_number: apartmentNumber || null,
      city,
      start_at: startAt.toISOString(),
      end_at: endAt.toISOString(),
      rental_days: rentalDays,
      daily_price: dailyPrice,
      total_price: totalPrice,
      deposit,
      coupon_code: couponCode || null,
      coupon_discount_percent: couponDiscountPercent,
      coupon_discount_amount: couponDiscountAmount,
      notes: notes || null,
      pickup_location_id: pickupLocation?.id ?? null,
      pickup_place: pickupPlace,
      source: "manual",
      status: "pending",
      notification_status: "skipped",
      notification_attempts: 0,
    }).select("id").single();

    if (insertError || !inquiry) {
      if (couponClaimed) {
        const { error: releaseError } = await admin.rpc("release_rental_coupon_claim", { p_submission_key: submissionKey });
        if (releaseError) console.error("Could not release manual rental coupon claim:", releaseError);
      }
      throw insertError ?? new Error("Nie utworzono zamówienia.");
    }

    if (couponCode) {
      const { error: linkError } = await admin.from("rental_coupon_redemptions")
        .update({ rental_inquiry_id: inquiry.id }).eq("submission_key", submissionKey);
      if (linkError) console.error("Could not link manual rental coupon redemption:", linkError);
    }

    return json({
      success: true,
      inquiry_id: inquiry.id,
      notification_sent: false,
      message: "Dodano zamówienie ręcznie. Nie wysłano automatycznych wiadomości e-mail; dalsza obsługa jest dostępna w Centrum obsługi.",
    });
  } catch (error) {
    if (couponClaimed && admin && submissionKey) {
      const { error: releaseError } = await admin.rpc("release_rental_coupon_claim", { p_submission_key: submissionKey });
      if (releaseError) console.error("Could not release manual rental coupon claim after error:", releaseError);
    }
    console.error("admin-create-manual-rental:", error);
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("RENTAL_CALENDAR_DAY_CONFLICT") || detail.includes("RENTAL_CALENDAR_BLOCK_CONFLICT")) {
      return json({ error: "Nie można dodać zamówienia. Dzień odbioru i dzień zwrotu są blokowane w całości, a wybrany okres koliduje z innym wynajmem lub blokadą." }, 409);
    }
    return json({ error: detail || "Nie udało się dodać zamówienia ręcznie." }, 500);
  }
});
