export const RENTAL_TIME_ZONE = "Europe/Warsaw";

const DAY_MS = 86_400_000;

export interface RentalWeeklyHour {
  day_of_week: number;
  is_open: boolean;
  opens_at: string;
  closes_at: string;
}

/** Exact started 24-hour periods, used for elapsed-time limits rather than pricing. */
export function rentalCalendarDays(start: Date, end: Date): number {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("Invalid rental date range");
  }
  return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / DAY_MS));
}

function businessDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: RENTAL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function addCalendarDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function weekdayForDateKey(dateKey: string): number {
  const weekday = new Date(dateKey + "T12:00:00.000Z").getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** Convert a Warsaw wall-clock date/time to an instant, including DST offset changes. */
function businessLocalDateTimeToEpoch(dateKey: string, timeValue: string): number | null {
  const time = String(timeValue || "").slice(0, 5);
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;

  const [year, month, day] = dateKey.split("-").map(Number);
  const desiredAsUtc = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = desiredAsUtc;
  for (let attempt = 0; attempt < 4; attempt++) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: RENTAL_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(candidate));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const representedAsUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour),
      Number(values.minute),
      Number(values.second),
    );
    const offset = representedAsUtc - candidate;
    const adjusted = desiredAsUtc - offset;
    if (adjusted === candidate) break;
    candidate = adjusted;
  }
  return candidate;
}

function toWeeklyHoursMap(
  weeklyHours?: readonly RentalWeeklyHour[] | Map<number, RentalWeeklyHour>,
): Map<number, RentalWeeklyHour> {
  if (weeklyHours instanceof Map) return weeklyHours;
  return new Map((weeklyHours || []).map((row) => [Number(row.day_of_week), row]));
}

function nextAvailableReturnOpening(
  fromDateKey: string,
  weeklyHoursByDay: Map<number, RentalWeeklyHour>,
): { dateKey: string; timestamp: number } | null {
  for (let offset = 0; offset < 7; offset++) {
    const candidateDateKey = addCalendarDays(fromDateKey, offset);
    const config = weeklyHoursByDay.get(weekdayForDateKey(candidateDateKey));
    if (!config?.is_open) continue;
    const timestamp = businessLocalDateTimeToEpoch(candidateDateKey, config.opens_at);
    if (timestamp !== null && Number.isFinite(timestamp)) {
      return { dateKey: candidateDateKey, timestamp };
    }
  }
  return null;
}

/**
 * Billable rental days.
 *
 * Every 24-hour billing boundary is moved forward when the business opens later
 * than that boundary. The configured grace period is then added after the later
 * of those two moments. Closed days are skipped when finding the next available
 * return opening. With no weekly schedule, the legacy elapsed-time calculation
 * is retained for compatibility with callers that do not have schedule data.
 */
export function rentalBillableDays(
  start: Date,
  end: Date,
  graceHours = 2,
  weeklyHours?: readonly RentalWeeklyHour[] | Map<number, RentalWeeklyHour>,
): number {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("Invalid rental date range");
  }
  const grace = Number(graceHours);
  if (!Number.isFinite(grace) || grace < 0 || grace > 12 || Math.round(grace * 2) !== grace * 2) {
    throw new Error("Invalid rental billing grace configuration");
  }

  const schedule = toWeeklyHoursMap(weeklyHours);
  if (schedule.size === 0) {
    const durationMs = end.getTime() - start.getTime();
    return Math.max(1, Math.ceil((durationMs - grace * 3_600_000) / DAY_MS));
  }

  const startDateKey = businessDateKey(start);
  const startMs = start.getTime();
  const endMs = end.getTime();
  const graceMs = grace * 3_600_000;
  const maxBoundaries = Math.ceil((endMs - startMs) / DAY_MS) + 8;
  let billableDays = 1;
  let previousOpeningDateKey = "";

  for (let boundary = 1; boundary <= maxBoundaries; boundary++) {
    let candidateDateKey = addCalendarDays(startDateKey, boundary);
    if (previousOpeningDateKey && candidateDateKey <= previousOpeningDateKey) {
      candidateDateKey = addCalendarDays(previousOpeningDateKey, 1);
    }

    const nextOpening = nextAvailableReturnOpening(candidateDateKey, schedule);
    let thresholdBase = startMs + boundary * DAY_MS;
    if (nextOpening) {
      thresholdBase = Math.max(thresholdBase, nextOpening.timestamp);
      previousOpeningDateKey = nextOpening.dateKey;
    }

    if (endMs > thresholdBase + graceMs) billableDays++;
    else break;
  }

  return billableDays;
}

/** Read the single shared billing setting using a trusted service-role client. */
export async function getRentalBillingGraceHours(client: any): Promise<number> {
  const { data, error } = await client
    .from("lessor_settings")
    .select("billing_grace_hours")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    throw new Error("Could not read rental billing grace setting: " + error.message);
  }
  const value = Number(data?.billing_grace_hours ?? 2);
  if (!Number.isFinite(value) || value < 0 || value > 12 || Math.round(value * 2) !== value * 2) {
    throw new Error("Invalid rental billing grace configuration");
  }
  return value;
}

/** Read all seven business opening-hour rules for consistent server-side pricing. */
export async function getRentalWeeklyHours(client: any): Promise<RentalWeeklyHour[]> {
  const { data, error } = await client
    .from("rental_weekly_hours")
    .select("day_of_week,is_open,opens_at,closes_at");
  if (error) {
    throw new Error("Could not read rental weekly hours: " + error.message);
  }
  const rows = (data || []) as RentalWeeklyHour[];
  const days = new Set(rows.map((row) => Number(row.day_of_week)));
  if ([1, 2, 3, 4, 5, 6, 7].some((day) => !days.has(day))) {
    throw new Error("Rental weekly hours are missing one or more weekdays");
  }
  return rows;
}


export type WeekdayRentalPrices = Record<string, number | null | undefined>;

export function calculateRentalPrice(
  start: Date,
  billableDays: number,
  dailyPrice: number,
  weekdayPrices: WeekdayRentalPrices = {},
  discounts: { day2?: number | null; day3?: number | null; day4plus?: number | null } = {},
  couponPercent: number | null = null,
): { total: number; undiscounted: number; dailyRates: number[] } {
  if (!Number.isFinite(start.getTime()) || !Number.isInteger(billableDays) || billableDays < 1 || billableDays > 366) {
    throw new Error("Invalid rental pricing dates");
  }
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: RENTAL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(start);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const first = `${values.year}-${values.month}-${values.day}`;
  const rates = Array.from({ length: billableDays }, (_, index) => {
    const key = addCalendarDays(first, index);
    const weekday = new Date(key + "T12:00:00.000Z").getUTCDay() || 7;
    const rate = Number(weekdayPrices[String(weekday)] ?? dailyPrice);
    if (!Number.isFinite(rate) || rate < 0 || rate > 1000000) throw new Error("Invalid weekday rental price");
    return rate;
  });
  const undiscounted = rates.reduce((sum, rate) => sum + rate, 0);
  let total = 0;
  if (couponPercent !== null) {
    total = undiscounted * (1 - couponPercent / 100);
  } else {
    rates.forEach((rate, index) => {
      const day = index + 1;
      const discount = day === 1 ? 0 : day === 2 ? Number(discounts.day2 ?? 10) : day === 3 ? Number(discounts.day3 ?? 20) : Number(discounts.day4plus ?? 30);
      if (!Number.isFinite(discount) || discount < 0 || discount > 100) throw new Error("Invalid rental discount");
      total += rate * (1 - discount / 100);
    });
  }
  return {
    total: Math.round((total + Number.EPSILON) * 100) / 100,
    undiscounted: Math.round((undiscounted + Number.EPSILON) * 100) / 100,
    dailyRates: rates,
  };
}


/**
 * Calculate only the newly added billable days of an existing rental.
 * Weekday prices are resolved against the original pickup date in Warsaw.
 * A coupon replaces tier discounts, but still applies to each weekday rate.
 */
export function calculateRentalAdditionalPrice(
  start: Date,
  currentBillableDays: number,
  newBillableDays: number,
  dailyPrice: number,
  weekdayPrices: WeekdayRentalPrices = {},
  discounts: { day2?: number | null; day3?: number | null; day4plus?: number | null } = {},
  couponPercent: number | null = null,
): { total: number; undiscounted: number; dailyRates: number[] } {
  if (
    !Number.isFinite(start.getTime())
    || !Number.isInteger(currentBillableDays)
    || currentBillableDays < 1
    || !Number.isInteger(newBillableDays)
    || newBillableDays < currentBillableDays
    || newBillableDays > 366
  ) {
    throw new Error("Invalid rental extension pricing dates");
  }
  if (couponPercent !== null && (!Number.isFinite(couponPercent) || couponPercent < 0 || couponPercent > 100)) {
    throw new Error("Invalid rental coupon discount");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: RENTAL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(start);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const first = `${values.year}-${values.month}-${values.day}`;
  const rates = Array.from({ length: newBillableDays - currentBillableDays }, (_, index) => {
    const rentalDay = currentBillableDays + index + 1;
    const key = addCalendarDays(first, rentalDay - 1);
    const weekday = new Date(key + "T12:00:00.000Z").getUTCDay() || 7;
    const rate = Number(weekdayPrices[String(weekday)] ?? dailyPrice);
    if (!Number.isFinite(rate) || rate < 0 || rate > 1000000) {
      throw new Error("Invalid weekday rental price");
    }
    return rate;
  });

  const undiscounted = rates.reduce((sum, rate) => sum + rate, 0);
  let total = 0;
  rates.forEach((rate, index) => {
    const rentalDay = currentBillableDays + index + 1;
    const discount = couponPercent !== null
      ? couponPercent
      : rentalDay === 1 ? 0
        : rentalDay === 2 ? Number(discounts.day2 ?? 10)
        : rentalDay === 3 ? Number(discounts.day3 ?? 20)
        : Number(discounts.day4plus ?? 30);
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
      throw new Error("Invalid rental discount");
    }
    total += rate * (1 - discount / 100);
  });

  return {
    total: Math.round((total + Number.EPSILON) * 100) / 100,
    undiscounted: Math.round((undiscounted + Number.EPSILON) * 100) / 100,
    dailyRates: rates,
  };
}
