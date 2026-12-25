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

Deno.test("2-hour grace keeps a 25-hour rental at one billable day", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T16:30:00.000Z"), 2), 1);
});

Deno.test("2-hour grace includes the exact 26-hour threshold", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T17:30:00.000Z"), 2), 1);
});

Deno.test("one minute beyond the grace threshold starts the next billable day", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T17:31:00.000Z"), 2), 2);
});

Deno.test("grace applies at every 24-hour billing boundary", () => {
  const start = new Date("2026-12-26T15:30:00.000Z");
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T17:30:00.000Z"), 2), 2);
  assertEquals(rentalBillableDays(start, new Date("2026-12-28T17:31:00.000Z"), 2), 3);
});

Deno.test("zero grace preserves the original started-24-hour calculation", () => {
  assertEquals(rentalBillableDays(new Date("2026-12-26T15:30:00.000Z"), new Date("2026-12-27T16:30:00.000Z"), 0), 2);
});
