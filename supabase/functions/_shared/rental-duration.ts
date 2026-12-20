export const RENTAL_TIME_ZONE = "Europe/Warsaw";

/** Bill rental time in started 24-hour periods. A partial period counts as a full day. */
export function rentalCalendarDays(start: Date, end: Date): number {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("Invalid rental date range");
  }
  return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86_400_000));
}
