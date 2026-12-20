import { assertEquals, assertThrows } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { rentalCalendarDays } from "./rental-duration.ts";

Deno.test("20 Dec to 21 Dec is one rental day even when more than 24 hours elapsed", () => {
  assertEquals(rentalCalendarDays(new Date("2026-12-20T13:36:00.000Z"), new Date("2026-12-21T22:59:00.000Z")), 1);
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
