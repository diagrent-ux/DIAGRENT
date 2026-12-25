import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { calculateRentalAdditionalPrice, calculateRentalPrice, rentalBillableDays, rentalCalendarDays } from "./rental-duration.ts";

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

Deno.test("extension uses each next day's opening time and configured 30-minute grace", () => {
  const weeklyHours = everyDayOpenAt("10:00").map((row) => ({
    ...row,
    opens_at: row.day_of_week === 1 ? "17:30" : row.day_of_week === 2 ? "16:00" : row.opens_at,
  }));
  const start = new Date("2026-12-27T09:00:00.000Z"); // Sunday 27 Dec, 10:00 Warsaw

  assertEquals(rentalBillableDays(start, new Date("2026-12-28T17:00:00.000Z"), 0.5, weeklyHours), 1); // Monday 18:00
  assertEquals(rentalBillableDays(start, new Date("2026-12-29T15:00:00.000Z"), 0.5, weeklyHours), 2); // Tuesday 16:00
  assertEquals(rentalBillableDays(start, new Date("2026-12-29T15:30:00.000Z"), 0.5, weeklyHours), 2); // Tuesday 16:30
  assertEquals(rentalBillableDays(start, new Date("2026-12-29T15:31:00.000Z"), 0.5, weeklyHours), 3); // Tuesday 16:31
});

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


Deno.test("weekday rental prices are applied to each calendar date in Warsaw", () => {
  const result = calculateRentalPrice(
    new Date("2026-12-25T09:00:00.000Z"), // Friday 10:00 in Warsaw
    3,
    100,
    { "6": 200, "7": 300 },
    { day2: 10, day3: 20 },
  );
  assertEquals(result.dailyRates, [100, 200, 300]);
  assertEquals(result.total, 100 + 180 + 240);
});

Deno.test("extension pricing uses weekday prices and existing rental-day discount tiers", () => {
  const result = calculateRentalAdditionalPrice(
    new Date("2026-12-25T09:00:00.000Z"), // Friday 10:00 in Warsaw
    1,
    4,
    100,
    { "6": 200, "7": 300, "1": 400 },
    { day2: 10, day3: 20, day4plus: 30 },
  );
  assertEquals(result.dailyRates, [200, 300, 400]);
  assertEquals(result.undiscounted, 900);
  assertEquals(result.total, 700);
});

Deno.test("extension coupon replaces tier discounts and applies to weekday-specific rates", () => {
  const result = calculateRentalAdditionalPrice(
    new Date("2026-12-25T09:00:00.000Z"), // Friday 10:00 in Warsaw
    1,
    4,
    100,
    { "6": 200, "7": 300, "1": 400 },
    { day2: 10, day3: 20, day4plus: 30 },
    10,
  );
  assertEquals(result.dailyRates, [200, 300, 400]);
  assertEquals(result.undiscounted, 900);
  assertEquals(result.total, 810);
});

Deno.test("empty weekday prices fall back to the product base price for extension days", () => {
  const result = calculateRentalAdditionalPrice(
    new Date("2026-12-25T09:00:00.000Z"),
    1,
    3,
    125,
    {},
    { day2: 10, day3: 20 },
  );
  assertEquals(result.dailyRates, [125, 125]);
  assertEquals(result.total, 125 * 0.9 + 125 * 0.8);
});
