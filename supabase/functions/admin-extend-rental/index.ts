import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, json, requiredEnv } from "../_shared/http.ts";
import { getRentalBillingGraceHours, getRentalWeeklyHours, rentalBillableDays, rentalCalendarDays } from "../_shared/rental-duration.ts";
import { sendRentalTemplateEmail } from "../_shared/rental-emails.ts";

type ProductPricing = {
  name: string;
  day2_discount_percent: number | null;
  day3_discount_percent: number | null;
  day4plus_discount_percent: number | null;
  weekday_prices: Record<string, number> | null;
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function calculateAdditionalPrice(
  currentDays: number,
  newDays: number,
  dailyPrice: number,
  product: ProductPricing,
  couponDiscountPercent: number | null,
  startAt: Date,
): number {
  let total = 0;
  const startParts = new Intl.DateTimeFormat("en-CA", { timeZone:"Europe/Warsaw", year:"numeric", month:"2-digit", day:"2-digit" }).formatToParts(startAt);
  const part = (type:string) => startParts.find((item) => item.type === type)?.value || "";
  const [year,month,dayOfMonth] = (part("year")+"-"+part("month")+"-"+part("day")).split("-").map(Number);
  for (let day = currentDays + 1; day <= newDays; day++) {
    const date = new Date(Date.UTC(year,month-1,dayOfMonth+day-1));
    const weekday = date.getUTCDay() || 7;
    const rate = Number(product.weekday_prices?.[String(weekday)] ?? dailyPrice);
    const discount = couponDiscountPercent && couponDiscountPercent > 0
      ? couponDiscountPercent
      : day === 1 ? 0
        : day === 2 ? Number(product.day2_discount_percent ?? 10)
        : day === 3 ? Number(product.day3_discount_percent ?? 20)
        : Number(product.day4plus_discount_percent ?? 30);
    total += rate * (1 - discount / 100);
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

function extensionError(outcome: string): { status: number; message: string } | null {
  const errors: Record<string, { status: number; message: string }> = {
    rental_not_found: { status: 404, message: "Nie znaleziono wynajmu." },
    rental_not_confirmed: { status: 409, message: "Wynajem nie jest już aktywny. Nie można go przedłużyć." },
    rental_changed: { status: 409, message: "Dane wynajmu zmieniły się. Odśwież Centrum obsługi i spróbuj ponownie." },
    rental_expired: { status: 409, message: "Obecny termin zwrotu już minął. Nie można przedłużyć tego wynajmu." },
    availability_conflict: { status: 409, message: "Wybrany okres koliduje z innym wynajmem sprzętu." },
    availability_block: { status: 409, message: "Wybrany okres obejmuje blokadę dostępności sprzętu." },
    product_not_found: { status: 404, message: "Nie znaleziono produktu przypisanego do wynajmu." },
  };
  return errors[outcome] || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return json({ error: "Brak autoryzacji." }, 401);

    const url = requiredEnv("SUPABASE_URL");
    const anonKey = requiredEnv("SUPABASE_ANON_KEY");
    const serviceKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");
    const authClient = createClient(url, anonKey);
    const { data: { user }, error: authError } = await authClient.auth.getUser(token);
    if (authError || !user) return json({ error: "Nieprawidłowa sesja." }, 401);

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: profile, error: profileError } = await admin.from("profiles")
      .select("role").eq("id", user.id).maybeSingle();
    if (profileError) throw profileError;
    if (String(profile?.role ?? "").trim().toLowerCase() !== "admin") {
      return json({ error: "Brak uprawnień administratora." }, 403);
    }

    const body = await req.json();
    const action = String(body.action || "").trim().toLowerCase();
    const adminNote = String(body.admin_note || "").trim();
    if (adminNote.length > 1000) return json({ error: "Notatka może zawierać maksymalnie 1000 znaków." }, 400);
    const rentalId = String(body.rental_id || "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(rentalId)) {
      return json({ error: "Nieprawidłowy identyfikator wynajmu." }, 400);
    }
    if (!["load", "extend"].includes(action)) {
      return json({ error: "Nieobsługiwana operacja." }, 400);
    }

    const { data: rental, error: rentalError } = await admin.from("rental_inquiries")
      .select("id,product_id,first_name,last_name,email,start_at,end_at,rental_days,daily_price,total_price,status,coupon_discount_percent,products(name,day2_discount_percent,day3_discount_percent,day4plus_discount_percent,weekday_prices)")
      .eq("id", rentalId)
      .maybeSingle();
    if (rentalError) throw rentalError;
    if (!rental) return json({ error: "Nie znaleziono wynajmu." }, 404);

    const productRelation = rental.products as ProductPricing[] | ProductPricing | null;
    const product = Array.isArray(productRelation) ? (productRelation[0] ?? null) : productRelation;
    if (!product) return json({ error: "Nie udało się odczytać danych wynajmowanego sprzętu." }, 409);
    const [billingGraceHours, weeklyHours] = await Promise.all([
      getRentalBillingGraceHours(admin),
      getRentalWeeklyHours(admin),
    ]);
    const hoursByDay = new Map(weeklyHours.map((row) => [Number(row.day_of_week), row]));

    if (action === "load") {
      if (rental.status !== "confirmed") {
        return json({ error: "Przedłużyć można wyłącznie aktywny, potwierdzony wynajem." }, 409);
      }
      if (Date.now() >= new Date(rental.end_at).getTime()) {
        return json({ error: "Obecny termin zwrotu już minął. Nie można przedłużyć tego wynajmu." }, 410);
      }
      return json({
        success: true,
        rental: {
          id: rental.id,
          product_id: rental.product_id,
          product_name: product.name,
          first_name: rental.first_name,
          last_name: rental.last_name,
          email: rental.email,
          start_at: rental.start_at,
          end_at: rental.end_at,
          rental_days: Number(rental.rental_days),
          billing_grace_hours: billingGraceHours,
          daily_price: Number(rental.daily_price),
          total_price: Number(rental.total_price),
          coupon_discount_percent: rental.coupon_discount_percent === null ? null : Number(rental.coupon_discount_percent),
          day2_discount_percent: Number(product.day2_discount_percent ?? 10),
          day3_discount_percent: Number(product.day3_discount_percent ?? 20),
          day4plus_discount_percent: Number(product.day4plus_discount_percent ?? 30),
          weekday_prices: product.weekday_prices || {},
        },
      });
    }

    if (rental.status !== "confirmed") {
      return json({ error: "Przedłużyć można wyłącznie aktywny, potwierdzony wynajem." }, 409);
    }
    if (Date.now() >= new Date(rental.end_at).getTime()) {
      return json({ error: "Obecny termin zwrotu już minął. Nie można przedłużyć tego wynajmu." }, 410);
    }

    const requestedEndAt = new Date(body.requested_end_at);
    if (!Number.isFinite(requestedEndAt.getTime()) || requestedEndAt <= new Date(rental.end_at)) {
      return json({ error: "Nowy termin zwrotu musi przypadać później niż obecny." }, 400);
    }
    const extensionDays = rentalCalendarDays(new Date(rental.end_at), requestedEndAt);
    if (extensionDays > 90) {
      return json({ error: "Jednorazowo można przedłużyć wynajem maksymalnie o 90 dób." }, 400);
    }

    const returnTime = localWeekdayAndMinutes(requestedEndAt);
    const hours = hoursByDay.get(returnTime.weekday);
    if (!hours?.is_open) {
      return json({ error: "W wybranym dniu DIAGRENT nie obsługuje zwrotów. Wybierz inny dzień." }, 400);
    }
    const openingMinutes = timeToMinutes(hours.opens_at);
    const closingMinutes = timeToMinutes(hours.closes_at);
    if (returnTime.minutes < openingMinutes || returnTime.minutes > closingMinutes) {
      return json({
        error: "Godzina zwrotu musi mieścić się w przedziale " +
          String(hours.opens_at).slice(0, 5) + "–" + String(hours.closes_at).slice(0, 5) + ".",
      }, 400);
    }
    if ((returnTime.minutes - openingMinutes) % 30 !== 0) {
      return json({ error: "Wybierz jedną z dostępnych godzin zwrotu." }, 400);
    }

    const { data: pendingRequests, error: pendingError } = await admin.from("rental_extension_requests")
      .select("id")
      .eq("rental_id", rental.id)
      .eq("status", "pending")
      .limit(1);
    if (pendingError) throw pendingError;
    if (pendingRequests?.length) {
      return json({ error: "Ten wynajem ma już oczekującą prośbę o przedłużenie. Najpierw ją rozpatrz." }, 409);
    }

    const { data: dayAvailable, error: availabilityError } = await admin.rpc("check_rental_day_availability", {
      p_product_id: rental.product_id,
      p_from: new Date(rental.end_at).toISOString(),
      p_until: requestedEndAt.toISOString(),
      p_exclude_inquiry_id: rental.id,
    });
    if (availabilityError) throw availabilityError;
    if (dayAvailable !== true) {
      return json({
        error: "Wybrany okres koliduje z innym wynajmem lub blokadą. W kalendarzu musi pozostać wolny cały dzień zwrotu.",
      }, 409);
    }

    const currentDays = Number(rental.rental_days);
    const newDays = Math.max(currentDays, rentalBillableDays(new Date(rental.start_at), requestedEndAt, billingGraceHours, weeklyHours));
    const additionalPrice = calculateAdditionalPrice(
      currentDays,
      newDays,
      Number(rental.daily_price),
      product,
      rental.coupon_discount_percent === null ? null : Number(rental.coupon_discount_percent),
      new Date(rental.start_at),
    );
    const proposedTotal = roundMoney(Number(rental.total_price) + additionalPrice);

    const { data: createdRequest, error: insertError } = await admin.from("rental_extension_requests")
      .insert({
        rental_id: rental.id,
        base_end_at: new Date(rental.end_at).toISOString(),
        base_rental_days: currentDays,
        base_total_price: Number(rental.total_price),
        requested_end_at: requestedEndAt.toISOString(),
        additional_days: Math.max(0, newDays - currentDays),
        proposed_total_price: proposedTotal,
        additional_price: additionalPrice,
        customer_note: null,
      })
      .select("id")
      .single();

    if (insertError?.code === "23505") {
      return json({ error: "Ten wynajem ma już oczekującą prośbę o przedłużenie." }, 409);
    }
    if (insertError) throw insertError;

    let reviewResult: any;
    try {
      const { data, error } = await admin.rpc("review_rental_extension", {
        p_request_id: createdRequest.id,
        p_decision: "approve",
        p_admin_note: adminNote || "Przedłużenie wykonane bezpośrednio w Centrum obsługi.",
      });
      if (error) throw error;
      reviewResult = data;
    } catch (error) {
      await admin.from("rental_extension_requests").update({
        status: "rejected",
        reviewed_at: new Date().toISOString(),
        admin_note: "Nie zatwierdzono automatycznie: " + String(error instanceof Error ? error.message : error).slice(0, 900),
      }).eq("id", createdRequest.id).eq("status", "pending");
      throw error;
    }

    const outcome = String(reviewResult?.result || "");
    if (outcome !== "approved") {
      await admin.from("rental_extension_requests").update({
        status: "rejected",
        reviewed_at: new Date().toISOString(),
        admin_note: "Nie zatwierdzono automatycznie: " + outcome,
      }).eq("id", createdRequest.id).eq("status", "pending");
      const mapped = extensionError(outcome);
      if (mapped) return json({ error: mapped.message, code: outcome }, mapped.status);
      return json({ error: "Nie udało się zatwierdzić przedłużenia. Odśwież dane i spróbuj ponownie." }, 409);
    }

    let emailSent = false;
    let emailError: string | null = null;
    try {
      const email = await sendRentalTemplateEmail(
        admin,
        rental.id,
        "extension_approved",
        "rental-extension:approved:" + createdRequest.id,
      );
      emailSent = Boolean(email.sent);
      if (!emailSent) emailError = email.error || "Wiadomość nie została wysłana.";
    } catch (error) {
      emailError = error instanceof Error ? error.message : "Nie udało się wysłać wiadomości e-mail.";
    }

    return json({
      success: true,
      decision: "approved",
      email_sent: emailSent,
      email_error: emailError,
      request_id: createdRequest.id,
      rental: {
        end_at: reviewResult.end_at,
        rental_days: reviewResult.rental_days,
        previous_total_price: reviewResult.previous_total_price,
        total_price: reviewResult.new_total_price,
        additional_price: reviewResult.additional_price,
      },
      message: "Wynajem został przedłużony.",
    });
  } catch (error) {
    console.error("Admin rental extension failed:", error);
    const detail = error instanceof Error ? error.message : "";
    if (detail.includes("GLOBAL_RENTAL_TIME_BLOCK_CONFLICT")) {
      return json({ error: "Nie można przedłużyć wynajmu do tej godziny. Zwrot przypada w zablokowanym przedziale." }, 409);
    }
    return json({
      error: detail || "Nie udało się przedłużyć wynajmu.",
    }, 500);
  }
});
