export const RENTAL_EXTENSION_REQUEST_CUTOFF_MS = 2 * 60 * 60 * 1000;

/** The online request deadline is exactly two hours before the current return time. */
export function getRentalExtensionRequestDeadline(endAt: string | Date): Date | null {
  const endTime = new Date(endAt).getTime();
  if (!Number.isFinite(endTime)) return null;
  return new Date(endTime - RENTAL_EXTENSION_REQUEST_CUTOFF_MS);
}

export function canRequestRentalExtension(
  endAt: string | Date,
  now = Date.now(),
): boolean {
  const deadline = getRentalExtensionRequestDeadline(endAt);
  return Boolean(deadline && Number.isFinite(now) && now < deadline.getTime());
}
