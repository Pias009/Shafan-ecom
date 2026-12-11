// <input type="datetime-local"> has no timezone. Sent as-is, the server (UTC) reads a
// Gulf 10:00 as 10:00 UTC, so a coupon set to start "now" stays hidden for hours.
// Convert in the browser, in both directions. Client-side only: it uses the admin's timezone.

/** "2026-12-11T10:00" (admin's local time) -> ISO in UTC; "" stays "". */
export function localInputToIso(value: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

/** ISO date from the API -> value for a datetime-local input, in the admin's local time. */
export function isoToLocalInput(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
