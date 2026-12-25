import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv, enforceRateLimit } from "../_shared/http.ts";
import { getRentalBillingGraceHours, rentalBillableDays, rentalCalendarDays } from "../_shared/rental-duration.ts";
import { canRequestRentalExtension, getRentalExtensionRequestDeadline } from "../_shared/rental-extension-window.ts";

type ProductPricing = {
  name: string;
  day2_discount_percent: number;
  day3_discount_percent: number;
  day4plus_discount_percent: number;
};

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return hex(new Uint8Array(digest));
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateAdditionalPrice(
  currentDays: number,
  newDays: number,
  dailyPrice: number,
  product: ProductPricing,
  couponDiscountPercent: number | null,
): number {
  let total = 0;
  for (let day = currentDays + 1; day <= newDays; day++) {
    // When the original booking has a promo code, apply that full coupon
    // to added days and do not stack the long-rental tier discount.
    const discount = couponDiscountPercent && couponDiscountPercent > 0
      ? couponDiscountPercent
      : day === 1 ? 0
        : day === 2 ? Number(product.day2_discount_percent ?? 10)
        : day === 3 ? Number(product.day3_discount_percent ?? 20)
        : Number(product.day4plus_discount_percent ?? 30);
    total += dailyPrice * (1 - discount / 100);
  }
  return roundMoney(total);
}

function localWeekdayAndMinutes(value: Date): { weekday: number; minutes: number } {
  const weekdayText = new Intl.DateTimeFormat("en-US", {
    timeZone: "Europe/Warsaw",
    weekday: "short",
  }).format(value);
  const weekday = ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[weekdayText] || 0;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  return { weekday, minutes: hour * 60 + minute };
}

function timeToMinutes(value: string): number {
  const [hour, minute] = String(value).slice(0, 5).split(":").map(Number);
  return hour * 60 + minute;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const payload = await req.json();
    const action = String(payload.action || "");
    const token = String(payload.token || "").trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(token)) {
      return json({ error: "Link do przedłużenia jest nieprawidłowy lub wygasł." }, 400);
    }

    const admin = createClient(
      requiredEnv("SUPABASE_URL"),
      requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const billingGraceHours = await getRentalBillingGraceHours(admin);

    if (action === "request" && !(await enforceRateLimit(admin, req, "rental-extension-request", 3, 900))) {
      return json({ error: "Wysłano już kilka próśb. Spróbuj ponownie za 15 minut." }, 429);
    }
    if (!["load", "request"].includes(action)) {
      return json({ error: "Nieobsługiwana operacja." }, 400);
    }

    const tokenHash = await hashToken(token);
    const { data: link, error: linkError } = await admin
      .from("rental_extension_links")
      .select("rental_id,expires_at")
      .eq("token_hash", tokenHash)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (linkError) throw linkError;
    if (!link) return json({ error: "Link do przedłużenia jest nieprawidłowy lub wygasł." }, 404);

    const { data: rental, error: rentalError } = await admin
      .from("rental_inquiries")
      .select("id,product_id,first_name,last_name,email,start_at,end_at,rental_days,daily_price,total_price,status,coupon_discount_percent,products(name,day2_discount_percent,day3_discount_percent,day4plus_discount_percent)")
      .eq("id", link.rental_id)
      .maybeSingle();
    if (rentalError) throw rentalError;
    if (!rental || rental.status !== "confirmed") {
      return json({ error: "Ten wynajem nie jest już aktywny. Nie można złożyć prośby o przedłużenie." }, 409);
    }
    const requestDeadline = getRentalExtensionRequestDeadline(rental.end_at);
    if (!requestDeadline) throw new Error("Nieprawidłowy termin zwrotu.");
    if (action === "request" && !canRequestRentalExtension(rental.end_at)) {
      return json({
        error: "Prośbę o przedłużenie online można złożyć najpóźniej 2 godziny przed zakończeniem najmu. Skontaktuj się z DIAGRENT telefonicznie.",
        request_deadline_at: requestDeadline.toISOString(),
      }, 410);
    }
    if (Date.now() >= new Date(rental.end_at).getTime()) {
      return json({ error: "Termin zwrotu już minął. Skontaktuj się z DIAGRENT telefonicznie." }, 410);
    }

    const productRelation = rental.products as ProductPricing[] | ProductPricing | null;
    const product = Array.isArray(productRelation) ? (productRelation[0] ?? null) : productRelation;
    if (!product) throw new Error("Nie udało się odczytać danych wynajmowanego sprzętu.");

    const { data: latestRequests, error: requestsError } = await admin
      .from("rental_extension_requests")
      .select("id,status,requested_end_at,additional_price,proposed_total_price,created_at")
      .eq("rental_id", rental.id)
      .order("created_at", { ascending: false })
      .limit(1);
    if (requestsError) throw requestsError;
    const latestRequest = latestRequests?.[0] ?? null;

    const basePayload = {
      success: true,
      rental: {
        id: rental.id,
        product_id: rental.product_id,
        product_name: product.name,
        start_at: rental.start_at,
        end_at: rental.end_at,
        total_price: Number(rental.total_price),
        daily_price: Number(rental.daily_price),
        rental_days: Number(rental.rental_days),
        billing_grace_hours: billingGraceHours,
        coupon_discount_percent: rental.coupon_discount_percent === null ? null : Number(rental.coupon_discount_percent),
        day2_discount_percent: Number(product.day2_discount_percent ?? 10),
        day3_discount_percent: Number(product.day3_discount_percent ?? 20),
        day4plus_discount_percent: Number(product.day4plus_discount_percent ?? 30),
      },
      latest_request: latestRequest,
      pending: latestRequest?.status === "pending",
      request_deadline_at: requestDeadline.toISOString(),
      can_request: canRequestRentalExtension(rental.end_at),
    };

    if (action === "load") return json(basePayload);

    const requestedEndAt = new Date(payload.requested_end_at);
    const customerNote = String(payload.customer_note || "").trim();
    if (!Number.isFinite(requestedEndAt.getTime()) || requestedEndAt <= new Date(rental.end_at)) {
      return json({ error: "Nowy termin zwrotu musi przypadać później niż obecny." }, 400);
    }
    if (customerNote.length > 500) return json({ error: "Uwagi mogą zawierać maksymalnie 500 znaków." }, 400);

    const extensionDays = rentalCalendarDays(new Date(rental.end_at), requestedEndAt);
    if (extensionDays > 90) {
      return json({ error: "Online możesz poprosić o przedłużenie maksymalnie o 90 dób. Dłuższy okres ustalimy indywidualnie." }, 400);
    }

    const returnTime = localWeekdayAndMinutes(requestedEndAt);
    const { data: hours, error: hoursError } = await admin
      .from("rental_weekly_hours")
      .select("is_open,opens_at,closes_at")
      .eq("day_of_week", returnTime.weekday)
      .maybeSingle();
    if (hoursError) throw hoursError;
    if (!hours?.is_open) return json({ error: "W wybranym dniu DIAGRENT nie obsługuje zwrotów. Wybierz inny dzień." }, 400);
    const openingMinutes = timeToMinutes(hours.opens_at);
    const closingMinutes = timeToMinutes(hours.closes_at);
    if (returnTime.minutes < openingMinutes || returnTime.minutes > closingMinutes) {
      return json({
        error: "Godzina zwrotu musi mieścić się w przedziale " +
          String(hours.opens_at).slice(0, 5) + "–" + String(hours.closes_at).slice(0, 5) + ".",
      }, 400);
    }
    // Use the same 30-minute slots anchored at the opening time as the main rental form.
    if ((returnTime.minutes - openingMinutes) % 30 !== 0) {
      return json({
        error: "Wybierz jedną z dostępnych godzin zwrotu, wyświetlonych w kalendarzu.",
      }, 400);
    }

    const requestedEndIso = requestedEndAt.toISOString();
    const currentEndIso = new Date(rental.end_at).toISOString();
    const { data: dayAvailable, error: dayAvailabilityError } = await admin.rpc("check_rental_day_availability", {
      p_product_id: rental.product_id,
      p_from: currentEndIso,
      p_until: requestedEndIso,
      p_exclude_inquiry_id: rental.id,
    });
    if (dayAvailabilityError) throw dayAvailabilityError;
    if (dayAvailable !== true) {
      return json({
        error: "Wybrany okres koliduje z innym wynajmem lub blokadą sprzętu. Pierwszy możliwy zwrot musi przypadać po całym zajętym dniu.",
      }, 409);
    }

    const currentDays = Number(rental.rental_days);
    const newDays = Math.max(currentDays, rentalBillableDays(new Date(rental.start_at), requestedEndAt, billingGraceHours));
    // Keep the already agreed rental price intact. Charge only the extra billed days,
    // using the same declining daily discounts as the normal rental price list.
    const additionalPrice = calculateAdditionalPrice(
      currentDays,
      newDays,
      Number(rental.daily_price),
      product,
      rental.coupon_discount_percent === null ? null : Number(rental.coupon_discount_percent),
    );
    const proposedTotal = roundMoney(Number(rental.total_price) + additionalPrice);

    // Re-check immediately before inserting: availability checks may take long enough
    // for the two-hour request window to close while this request is being processed.
    if (!canRequestRentalExtension(rental.end_at)) {
      return json({
        error: "Minął termin składania próśb online. Można je składać najpóźniej 2 godziny przed zakończeniem najmu. Skontaktuj się z DIAGRENT telefonicznie.",
        request_deadline_at: requestDeadline.toISOString(),
      }, 410);
    }

    const { data: createdRequest, error: insertError } = await admin
      .from("rental_extension_requests")
      .insert({
        rental_id: rental.id,
        base_end_at: currentEndIso,
        base_rental_days: currentDays,
        base_total_price: Number(rental.total_price),
        requested_end_at: requestedEndIso,
        additional_days: Math.max(0, newDays - currentDays),
        proposed_total_price: proposedTotal,
        additional_price: additionalPrice,
        customer_note: customerNote || null,
      })
      .select("id,status,requested_end_at,additional_days,additional_price,proposed_total_price,created_at")
      .single();

    if (insertError?.code === "23505") {
      return json({ error: "Masz już oczekującą prośbę o przedłużenie. Poczekaj na odpowiedź DIAGRENT." }, 409);
    }
    if (insertError) throw insertError;

    return json({
      success: true,
      request: createdRequest,
      estimated_additional_price: additionalPrice,
      message: "Prośba o przedłużenie została wysłana. Poczekaj na potwierdzenie DIAGRENT.",
    });
  } catch (error) {
    console.error("Rental extension request failed:", error);
    return json({ error: error instanceof Error ? error.message : "Nie udało się obsłużyć prośby o przedłużenie." }, 500);
  }
});
