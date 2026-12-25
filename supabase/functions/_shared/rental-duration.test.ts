import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { rentalBillableDays, rentalCalendarDays } from "./rental-duration.ts";

Deno.test("elapsed-time limit counts a duration over 24 hours as two started days", () => {
  assertEquals(rentalCalendarDays(new Date("2026-12-20T13:36:00.000Z"), new Date("2026-12-21T22:59:00.000Z")), 2);
});

Deno.test("20 Dec to 22 Dec is two rental days", () => {
  assertEquals(rentalCalendarDays(new Date("2026-12-20T13:36:00.000Z"), new Date("2026-12-22T10:00:00.000Z")), 2);
});

Deno.test("same-calendar-day rental is charged as one day", () => {
  assertEquals(rentalCalendarDays(new Date("2026-12-20T08:00:00.000Z"), new Date("2026-12-20T16:00:00.000Z")), 1);
});

Deno.test("calendar-day calculation follows Warsaw time across UTC midnight", () => {
  assertEquals(rentalCalendarDays(new Date("2026-12-20T22:30:00.000Z"), new Date("2026-12-21T00:30:00.000Z")), 1);
});

Deno.test("rejects invalid date ranges", () => {
  assertThrows(() => rentalCalendarDays(new Date("2026-12-21T10:00:00Z"), new Date("2026-12-20T10:00:00Z")));
});

Deno.test("2-hour grace keeps a 25-hour rental at one billable day without a weekly schedule", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T16:30:00.000Z"), 2), 1);
});

Deno.test("2-hour grace includes the exact 26-hour threshold without a weekly schedule", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T17:30:00.000Z"), 2), 1);
});

Deno.test("one minute beyond the grace threshold starts the next billable day without a weekly schedule", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T17:31:00.000Z"), 2), 2);
});

Deno.test("grace applies at every 24-hour billing boundary without a weekly schedule", () => {
  const start = new Date("2026-12-26T15:30:00.000Z");
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T17:30:00.000Z"), 2), 2);
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T17:31:00.000Z"), 2), 3);
});

Deno.test("zero grace preserves the original started-24-hour calculation without a weekly schedule", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T16:30:00.000Z"), 0), 2);
});

const everyDayOpenAt = (opensAt: string) => [1, 2, 3, 4, 5, 6, 7].map((day) => ({
  day_of_week: day,
  is_open: true,
  opens_at: opensAt,
  closes_at: "21:00",
}));

Deno.test("Sunday 13:00 pickup with Monday opening at 17:30 stays one day through 19:30 with 2-hour grace", () => {
  const weeklyHours = everyDayOpenAt("17:30");
  const start = new Date("2026-12-27T12:00:00.000Z"); // Sunday 13:00 in Warsaw
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T18:30:00.000Z"), 2, weeklyHours), 1); // Monday 19:30
});

Deno.test("one minute after the opening-aware grace boundary starts the second day", () => {
  const weeklyHours = everyDayOpenAt("17:30");
  const start = new Date("2026-12-27T12:00:00.000Z");
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T18:31:00.000Z"), 2, weeklyHours), 2); // Monday 19:31
});

Deno.test("opening-aware billing boundary also applies to every following day", () => {
  const weeklyHours = everyDayOpenAt("17:30");
  const start = new Date("2026-12-27T12:00:00.000Z");
  assertEquals(rentalBillableDays(start, new Date("2026-12-29T18:30:00.000Z"), 2, weeklyHours), 2); // Tuesday 19:30
  assertEquals(rentalBillableDays(start, new Date("2026-12-29T18:31:00.000Z"), 2, weeklyHours), 3); // Tuesday 19:31
});

Deno.test("an earlier opening does not shorten the existing 24-hour grace threshold", () => {
  const weeklyHours = everyDayOpenAt("10:00");
  const start = new Date("2026-12-27T12:00:00.000Z"); // Sunday 13:00
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T14:00:00.000Z"), 2, weeklyHours), 1); // Monday 15:00
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T14:01:00.000Z"), 2, weeklyHours), 2);
});

Deno.test("when the next day is closed, the first available return day is used once", () => {
  const weeklyHours = everyDayOpenAt("17:30").map((row) => ({
    ...row,
    is_open: row.day_of_week !== 1,
  }));
  const start = new Date("2026-12-27T12:00:00.000Z"); // Sunday 13:00
  assertEquals(rentalBillableDays(start, new Date("2026-12-29T18:30:00.000Z"), 2, weeklyHours), 1); // Tuesday 19:30
  assertEquals(rentalBillableDays(start, new Date("2026-12-30T18:30:00.000Z"), 2, weeklyHours), 2); // Wednesday 19:30
});
