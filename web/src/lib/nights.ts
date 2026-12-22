const HOURS = 3600_000;

/**
 * The night already logged that one waking up at `ts` would be: the nearest
 * ending within four hours of it. Logging it again puts that one right (the
 * server's rule, POST /api/nights); a nap later in the day is its own.
 */
export function sameNight<T extends { ts: number }>(nights: T[], ts: number): T | undefined {
  return nights
    .filter((n) => Math.abs(n.ts - ts) <= 4 * HOURS)
    .sort((a, b) => Math.abs(a.ts - ts) - Math.abs(b.ts - ts))[0];
}
