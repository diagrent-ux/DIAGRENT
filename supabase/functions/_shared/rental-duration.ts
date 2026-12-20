export const RENTAL_TIME_ZONE = "Europe/Warsaw";

export function rentalCalendarDays(start: Date, end: Date): number {
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
    throw new Error("Invalid rental date range");
  }
  const dateKey = (value: Date) => {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: RENTAL_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(value);
    const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return Date.UTC(Number(fields.year), Number(fields.month) - 1, Number(fields.day));
  };
  const calendarDays = Math.round((dateKey(end) - dateKey(start)) / 86_400_000);
  return Math.max(1, calendarDays);
}
