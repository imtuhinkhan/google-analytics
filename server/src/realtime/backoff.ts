/** Backoff after quota (429) or server errors: 1, 2, 5, then 10 minutes. */
export const BACKOFF_MINUTES = [1, 2, 5, 10];
/** Below this share of hourly quota left, a property is polled half as often. */
export const QUOTA_SLOW_THRESHOLD = 0.2;

export function backoffMs(failures: number): number {
  if (failures <= 0) return 0;
  return BACKOFF_MINUTES[Math.min(failures, BACKOFF_MINUTES.length) - 1] * 60_000;
}
