import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, validEmail } from "../_shared/http.ts";
import { getRentalBillingGraceHours, getRentalWeeklyHours, rentalBillableDays, calculateRentalPrice } from "../_shared/rental-duration.ts";

const BUSINESS_TIME_ZONE = "Europe/Warsaw";

function businessDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function businessDayRange(dateKey: string): { start: string; end: string } {
  const startOfDay = (key: string): string => {
    const [year, month, day] = key.split("-").map(Number);
    const utcMidnight = Date.UTC(year, month - 1, day);
    // 00:30 UTC is still before any DST clock change in Europe/Warsaw on that local date,
    // so the calculated offset matches the true local midnight at the start of the day.
    const probe = new Date(utcMidnight + 30 * 60 * 1000);
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: BUSINESS_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(probe);
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const representedAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    const offsetMilliseconds = representedAsUtc - probe.getTime();
    return new Date(utcMidnight - offsetMilliseconds).toISOString();
  };

  return {
    start: startOfDay(dateKey),
    end: startOfDay(addDaysToDateKey(dateKey, 1)),
  };
}

async function getAvailabilityConflict(
  admin: any,
  productId: string,
  startAt: Date,
  endAt: Date,
): Promise<{ code: string; message: string }> {
  const pickupDay = businessDayRange(businessDateKey(startAt));
  const returnDay = businessDayRange(businessDateKey(endAt));

  const [rentals, productBlocks, pickupClosures, returnClosures] = await Promise.all([
    admin.from("rental_inquiries")
      .select("id")
      .eq("product_id", productId)
      .in("status", ["pending", "confirmed"])
      .lt("start_at", returnDay.end)
      .gte("end_at", pickupDay.start)
      .limit(1)
      .maybeSingle(),
    admin.from("availability_blocks")
      .select("id")
      .eq("product_id", productId)
      .lt("starts_at", returnDay.end)
      .gt("ends_at", pickupDay.start)
      .limit(1)
      .maybeSingle(),
    admin.from("availability_blocks")
      .select("id")
      .is("product_id", null)
      .lt("starts_at", pickupDay.end)
      .gt("ends_at", pickupDay.start)
      .limit(1)
      .maybeSingle(),
    admin.from("availability_blocks")
      .select("id")
      .is("product_id", null)
      .lt("starts_at", returnDay.end)
      .gt("ends_at", returnDay.start)
      .limit(1)
      .maybeSingle(),
  ]);

  for (const result of [rentals, productBlocks, pickupClosures, returnClosures]) {
    if (result.error) throw result.error;
  }

  if (rentals.data) {
    return {
      code: "RENTAL_ALREADY_RESERVED",
      message: "Nie można dodać zamówienia. Ten produkt jest już zarezerwowany w wybranym terminie przez inne oczekujące lub potwierdzone zamówienie. Wybierz inny termin albo sprawdź Centrum obsługi.",
    };
  }

  if (productBlocks.data) {
    return {
      code: "PRODUCT_BLOCKED",
      message: "Nie można dodać zamówienia. Produkt ma aktywną blokadę w wybranym okresie. Zmień termin lub sprawdź blokady w zakładce „Zarządzanie zasobami”.",
    };
  }

  if (pickupClosures.data || returnClosures.data) {
    return {
      code: "GLOBAL_CLOSURE",
      message: "Nie można dodać zamówienia. Dzień odbioru lub zwrotu przypada na okres, w którym DIAGRENT jest nieczynny. Wybierz inny termin lub zmień blokadę urlopową.",
    };
  }

  return {
    code: "RENTAL_UNAVAILABLE",
    message: "Wybrany termin jest niedostępny. Może kolidować z rezerwacją lub blokadą kalendarza. Sprawdź kalendarz i wybierz inny termin.",
  };
}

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
      .select("id,name,daily_price,deposit,active,day2_discount_percent,day3_discount_percent,day4plus_discount_percent,weekday_prices,rental_addons")
      .eq("id", productId).maybeSingle();
    if (productError) throw productError;
    if (!product || !product.active) return json({
      code: "PRODUCT_UNAVAILABLE",
      error: "Wybrany produkt jest obecnie nieaktywny lub niedostępny w ofercie. Aktywuj go w katalogu produktów albo wybierz inny sprzęt.",
    }, 404);

    const requestedAddons = payload.selected_addons == null ? [] : payload.selected_addons;
    if (!Array.isArray(requestedAddons) || requestedAddons.length > 20) {
      return json({ error: "Nieprawidłowa lista dodatków. Można wybrać maksymalnie 20 pozycji." }, 400);
    }
    const configuredAddons = Array.isArray(product.rental_addons) ? product.rental_addons : [];
    const selectedAddons: Array<{
      id: string;
      name: string;
      description: string;
      unit_price: number;
      quantity: number;
      total_price: number;
    }> = [];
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

    let pickupLocation: { id: string; name: string; address: string } | null = null;
    if (pickupLocationId) {
      const { data, error } = await admin.from("pickup_locations")
        .select("id,name,address").eq("id", pickupLocationId).eq("active", true).maybeSingle();
      if (error) throw error;
      if (!data) return json({
        code: "PICKUP_LOCATION_UNAVAILABLE",
        error: "Wybrana lokalizacja odbioru jest nieaktywna lub została usunięta. Wybierz inną lokalizację.",
      }, 400);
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

    const { data: hourAvailable, error: hourAvailabilityError } = await admin.rpc("check_public_rental_hour_availability", {
      p_pickup_at: startAt.toISOString(),
      p_return_at: endAt.toISOString()
    });
    if (hourAvailabilityError) throw hourAvailabilityError;
    if (hourAvailable !== true) return json({
      code: "GLOBAL_TIME_BLOCK",
      error: "Wybrana godzina odbioru lub zwrotu jest zablokowana dla całego sprzętu. Wybierz inną godzinę.",
    }, 409);

    const { data: available, error: availabilityError } = await admin.rpc("check_public_rental_availability", {
      p_product_id: product.id,
      p_from: startAt.toISOString(),
      p_until: endAt.toISOString()
    });
    if (availabilityError) throw availabilityError;
    if (available !== true) {
      const conflict = await getAvailabilityConflict(admin, product.id, startAt, endAt);
      return json({ code: conflict.code, error: conflict.message }, 409);
    }

    const [billingGraceHours, weeklyHours] = await Promise.all([
      getRentalBillingGraceHours(admin),
      getRentalWeeklyHours(admin),
    ]);
    const rentalDays = rentalBillableDays(startAt, endAt, billingGraceHours, weeklyHours);
    const dailyPrice = Number(product.daily_price);
    const pricing = calculateRentalPrice(
      startAt, rentalDays, dailyPrice, product.weekday_prices || {},
      { day2: product.day2_discount_percent, day3: product.day3_discount_percent, day4plus: product.day4plus_discount_percent },
    );
    const undiscountedTotal = pricing.undiscounted;
    const calculatedTotal = pricing.total;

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

    // Add-ons are charged once per selected item and are not reduced by the rental coupon.
    totalPrice = Number((totalPrice + addonsTotal).toFixed(2));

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
      selected_addons: selectedAddons,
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
    const errorRecord = error && typeof error === "object" ? error as Record<string, unknown> : {};
    const detail = [
      error instanceof Error ? error.message : "",
      typeof errorRecord.details === "string" ? errorRecord.details : "",
      typeof errorRecord.hint === "string" ? errorRecord.hint : "",
      typeof errorRecord.code === "string" ? errorRecord.code : "",
    ].filter(Boolean).join(" ");

    if (detail.includes("GLOBAL_RENTAL_TIME_BLOCK_CONFLICT")) {
      return json({
        code: "GLOBAL_TIME_BLOCK",
        error: "Nie można dodać zamówienia. Godzina odbioru lub zwrotu jest zablokowana dla całego sprzętu.",
      }, 409);
    }
    if (detail.includes("RENTAL_CALENDAR_DAY_CONFLICT")) {
      return json({
        code: "RENTAL_ALREADY_RESERVED",
        error: "Nie można dodać zamówienia. Produkt został w międzyczasie zarezerwowany na co najmniej jeden z wybranych dni. Wybierz inny termin.",
      }, 409);
    }
    if (detail.includes("RENTAL_CALENDAR_BLOCK_CONFLICT")) {
      return json({
        code: "CALENDAR_BLOCKED",
        error: "Nie można dodać zamówienia. Wybrany termin koliduje z blokadą kalendarza lub dniem, w którym DIAGRENT jest nieczynny. Zmień termin albo sprawdź ustawione blokady.",
      }, 409);
    }
    if (detail.includes("23505")) {
      return json({
        code: "DUPLICATE_SUBMISSION",
        error: "To zgłoszenie zostało już zapisane. Odśwież listę w Centrum obsługi i sprawdź, czy zamówienie już się pojawiło.",
      }, 409);
    }
    return json({
      code: "INTERNAL_ERROR",
      error: "Wystąpił błąd podczas zapisywania zamówienia. Spróbuj ponownie. Jeśli problem się powtórzy, sprawdź logi Edge Function.",
    }, 500);
  }
});
