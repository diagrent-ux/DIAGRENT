import {
  canRequestRentalExtension,
  getRentalExtensionRequestDeadline,
} from "./rental-extension-window.ts";

Deno.test("rental extension request is allowed just before the two-hour cutoff", () => {
  const endAt = "2026-12-24T18:00:00.000Z";
  const deadline = new Date(endAt).getTime() - 2 * 60 * 60 * 1000;
  if (!canRequestRentalExtension(endAt, deadline - 1)) {
    throw new Error("A request must remain possible before the two-hour cutoff.");
  }
});

Deno.test("rental extension request is blocked exactly two hours before return", () => {
  const endAt = "2026-12-24T18:00:00.000Z";
  const deadline = new Date(endAt).getTime() - 2 * 60 * 60 * 1000;
  if (canRequestRentalExtension(endAt, deadline)) {
    throw new Error("A request must be blocked at the two-hour cutoff.");
  }
});

Deno.test("rental extension request remains blocked after the cutoff", () => {
  const endAt = "2026-12-24T18:00:00.000Z";
  const deadline = new Date(endAt).getTime() - 2 * 60 * 60 * 1000;
  if (canRequestRentalExtension(endAt, deadline + 60_000)) {
    throw new Error("A request must remain blocked after the cutoff.");
  }
});

Deno.test("deadline is calculated exactly two hours before the end timestamp", () => {
  const endAt = "2026-12-24T18:00:00.000Z";
  const deadline = getRentalExtensionRequestDeadline(endAt);
  if (!deadline || deadline.toISOString() !== "2026-12-24T16:00:00.000Z") {
    throw new Error("The request deadline must be exactly two hours before the return time.");
  }
});

Deno.test("invalid return timestamp does not allow an extension request", () => {
  if (canRequestRentalExtension("not-a-date", Date.now())) {
    throw new Error("An invalid return timestamp must never allow a request.");
  }
});
