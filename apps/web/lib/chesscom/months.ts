/** Chess.com can add late games to an archive shortly after the month ends. */
export const SEAL_GRACE_MS = 48 * 3600 * 1000;

/** "YYYY-MM" of `now` in UTC. */
export function currentYearMonth(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * A month may be marked "complete" (never fetched again) only once UTC `now` is at least
 * 48 hours past its end, i.e. from 00:00 UTC on the 3rd of the next month. Until then it stays
 * "partial" and is re-checked with its ETag.
 */
export function isMonthSealed(yearMonth: string, now: Date = new Date()): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!m) return false;
  const end = Date.UTC(Number(m[1]), Number(m[2]), 1); // month index is 0-based, so this is the next month's 1st
  return now.getTime() >= end + SEAL_GRACE_MS;
}
