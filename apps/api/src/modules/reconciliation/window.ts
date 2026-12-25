const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The daily check looks back this far, for payments the provider changed. */
export const WIDE_WINDOW_MS = 7 * DAY;

/**
 * Where the next scheduled comparison starts. It continues from the last one
 * that completed, so a failed run leaves no hole: the next one covers it.
 */
export function nextWindowStart(
  now: Date,
  lastCompletedEnd: Date | null,
  lastWideFinished: Date | null,
  waitingSeconds: number,
): Date {
  const wideStart = now.getTime() - WIDE_WINDOW_MS;
  if (lastCompletedEnd === null) {
    return new Date(wideStart);
  }
  // Longer than the waiting period: a payment that was too recent last time
  // must be seen again.
  const overlap = waitingSeconds * 1000 + 10 * MINUTE;
  const start = lastCompletedEnd.getTime() - overlap;
  const wideIsDue =
    lastWideFinished === null ||
    now.getTime() - lastWideFinished.getTime() > DAY;
  return new Date(wideIsDue ? Math.min(start, wideStart) : start);
}
