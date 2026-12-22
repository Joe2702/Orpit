import type { AppState, Reflection } from '../types';
import { dayKey } from './format';
import { t } from '../i18n';

// "Get better tomorrow": a few lines at the end of each day.
//
// One reflection a day: a line that sums the day up, a few sentences on what
// would make tomorrow better, or both. A day with neither is a day skipped,
// and the monthly recap counts those, with a word on how the month went.

/** How long each part may be (server/src/journal.ts keeps the same). */
export const SUMMARY_MAX = 140;
export const REFLECTION_MAX = 2000;

const pad = (n: number) => String(n).padStart(2, '0');
const key = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

export const reflectionOn = (s: Pick<AppState, 'reflections'>, day: string): Reflection | null => (s.reflections || []).find((r) => r.day === day) ?? null;

/**
 * The day Today asks about: this evening's from six o'clock, and yesterday's
 * until four in the morning for someone still up. The rest of the day, none.
 */
export function reflectionDay(now: number = Date.now()): string | null {
  const h = new Date(now).getHours();
  if (h >= 18) return dayKey(now);
  if (h < 4) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return dayKey(d.getTime());
  }
  return null;
}

/** Whether Today offers the reflection now: its time of day, not written yet, and not a day from before they had Orpit. */
export function reflectionDue(s: Pick<AppState, 'reflections' | 'profile'>, now: number = Date.now()): string | null {
  const day = reflectionDay(now);
  if (!day || (s.profile.createdAt && day < dayKey(s.profile.createdAt))) return null;
  return reflectionOn(s, day) ? null : day;
}

export interface SkipCount {
  /** Days in the month that count: since the account began, up to today. */
  days: number;
  written: number;
  skipped: number;
  /** Skipped as a share of the days that count, 0 to 1; 0 with no days. */
  rate: number;
}

/**
 * Days skipped in a month (`month` 0 to 11): days with no reflection, from
 * the later of the month's first day and the day the account began, to the
 * earlier of its last day and yesterday. Today isn't over, so it only counts
 * once it's written.
 */
export function skippedDays(s: Pick<AppState, 'reflections' | 'profile'>, year: number, month: number, now: number = Date.now()): SkipCount {
  const today = dayKey(now);
  const began = dayKey(s.profile.createdAt || now);
  const written = new Set((s.reflections || []).map((r) => r.day));
  const last = new Date(year, month + 1, 0).getDate();
  let days = 0;
  let done = 0;
  for (let d = 1; d <= last; d++) {
    const k = key(year, month, d);
    if (k < began || k > today) continue;
    if (k === today && !written.has(k)) continue;
    days++;
    if (written.has(k)) done++;
  }
  const skipped = days - done;
  return { days, written: done, skipped, rate: days ? skipped / days : 0 };
}

/** A word on the month's reflections, from how often they were skipped. Null when no day counted yet. */
export function skipMessage(c: SkipCount): string | null {
  if (!c.days) return null;
  // The count is shown beside it, so the words are about what to do next.
  if (c.skipped === 0) return t('Not one day skipped. That’s how tomorrow gets better.');
  if (c.rate <= 0.2) return t('Nearly every evening written. Keep it going.');
  if (c.rate <= 0.5) return t('Some evenings missed. Try a line right after dinner.');
  if (c.skipped < c.days) return t('Most days skipped. One line a night is enough to start.');
  return t('Every day skipped. Tonight is a good night to start.');
}
