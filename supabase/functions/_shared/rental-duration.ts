export const RENTAL_TIME_ZONE = "Europe/Warsaw";

/** Exact started 24-hour periods, used for elapsed-time limits rather than pricing. */
export function rentalCalendarDays(start: Date, end: Date): number {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("Invalid rental date range");
  }
  return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
}

/**
 * Billable rental days with a configurable grace period after every 24-hour period.
 * Example: with 2 hours grace, 26:00:00 is still one day and 26:00:01 is two.
 */
export function rentalBillableDays(start: Date, end: Date, graceHours = 2): number {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("Invalid rental date range");
  }
  const grace = Number(graceHours);
  if (!Number.isFinite(grace) || grace < 0 || grace > 12 || Math.round(grace * 2) !== grace * 2) {
    throw new Error("Invalid rental billing grace configuration");
  }
  const durationMs = end.getTime() - start.getTime();
  return Math.max(1, Math.ceil((durationMs - grace * 3_600_000) / 86_400_000));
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
