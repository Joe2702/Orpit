import type { Range } from '../types';
import { monthToDate, MONTH_PCT_FROM_DAY } from './money';
import { addDays, daysBetween, startOfDay, startOfMonth, type Bucket, type Period } from './period';
import { isRTL, t, tn } from '../i18n';

// The arithmetic behind the charts' extras: what to compare a period with, the
// average line, and the sentence a screen reader hears instead of the bars.

export interface Window {
  start: number;
  end: number;
  prevStart: number;
  prevEnd: number;
}

/**
 * The stretch of a period worth comparing, and the same stretch of the period
 * before it. A finished period is compared whole with the one before. One still
 * running is compared with the same days of the last one, the rule money uses
 * (lib/money.ts monthToDate): 1–4 December against 1–4 November, never four
 * days against a whole month. Only whole days count: today isn't over, so
 * Sunday morning against all of last Sunday would read as "−100%". Null where a
 * comparison would mislead: all time has nothing before it, and in the first
 * days of a week, month or year a percentage is mostly noise
 * (MONTH_PCT_FROM_DAY for the month and the year, two whole days for a week).
 *
 * `withToday`, for sleep: a night belongs to the morning it ended on, so by
 * then today's is whole, and leaving it out left last night out.
 */
export function comparisonWindow(P: Pick<Period, 'range' | 'start' | 'end' | 'isCurrent'>, now: number = Date.now(), withToday = false): Window | null {
  const { range, start, end } = P;
  if (range === 'All') return null;
  if (!P.isCurrent) {
    const prevStart = range === 'Week' ? addDays(start, -7) : range === 'Month' ? startOfMonth(start, -1) : new Date(new Date(start).getFullYear() - 1, 0, 1).getTime();
    return { start, end, prevStart, prevEnd: start };
  }
  if (withToday) {
    // As it will stand at midnight; on a period's last day, that's all of it.
    const midnight = addDays(startOfDay(now), 1);
    return comparisonWindow(midnight >= end ? { ...P, isCurrent: false } : P, midnight);
  }
  const today = startOfDay(now);
  if (range === 'Week') {
    const whole = daysBetween(start, now);
    if (whole < 2) return null;
    const prevStart = addDays(start, -7);
    return { start, end: today, prevStart, prevEnd: addDays(prevStart, whole) };
  }
  if (range === 'Month') {
    const m = monthToDate(now);
    if (m.day < MONTH_PCT_FROM_DAY) return null;
    // Up to yesterday in both months; the 31st of a 30-day month's day before
    // is the 30th, all of last month.
    const prevDays = daysBetween(m.prevStart, m.start);
    return { start: m.start, end: today, prevStart: m.prevStart, prevEnd: addDays(m.prevStart, Math.min(m.day - 1, prevDays)) };
  }
  // The year so far against last year up to the same date, both up to
  // yesterday (on 29 February, 1 January to 28 February in each).
  if (daysBetween(start, now) + 1 < MONTH_PCT_FROM_DAY) return null;
  const d = new Date(now);
  return { start, end: today, prevStart: new Date(d.getFullYear() - 1, 0, 1).getTime(), prevEnd: new Date(d.getFullYear() - 1, d.getMonth(), d.getDate()).getTime() };
}

/** Whole-number percentage change; null when there was nothing before. */
export function pctChange(cur: number, prev: number): number | null {
  if (!(prev > 0)) return null;
  return Math.round(((cur - prev) / prev) * 100);
}

/** "+12%", "−8%", "0%". A real minus sign, as the money figures use. */
export const signedPct = (pct: number): string => `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct)}%`;

/** "+8 pts": a change in a share, in percentage points. */
export const signedPts = (pts: number): string =>
  tn(Math.abs(pts), '{delta} pt', '{delta} pts', { delta: `${pts > 0 ? '+' : pts < 0 ? '−' : ''}${Math.abs(pts)}` });

/** "+12% vs last week": a change already written out, with what it is against. */
export function vsPrevious(range: Range, offset: number, raw: string): string {
  // Isolated, so the sign stays with its number in Arabic. A first-strong
  // isolate keeps "+12%" one left-to-right piece, and lets "+24 دقيقة" run
  // right to left with its unit on the reading side.
  const delta = isRTL() ? `\u2068${raw}\u2069` : raw;
  const cur = offset === 0;
  if (range === 'Week') return cur ? t('{delta} vs last week', { delta }) : t('{delta} vs the week before', { delta });
  if (range === 'Month') return cur ? t('{delta} vs last month', { delta }) : t('{delta} vs the month before', { delta });
  return cur ? t('{delta} vs last year', { delta }) : t('{delta} vs the year before', { delta });
}

/** The buckets that have a value: past ones, and in an average series only those with data. */
function shown(buckets: Bucket[], values: (number | null)[]): { i: number; v: number }[] {
  return buckets.map((b, i) => ({ i, v: b.future ? null : values[i] })).filter((x): x is { i: number; v: number } => x.v != null);
}

/**
 * Where the dashed average line sits: the mean of the buckets shown, so empty
 * days count as the zero they were. Null with fewer than two buckets, where a
 * line would only repeat the one bar.
 */
export function seriesMean(buckets: Bucket[], values: (number | null)[]): number | null {
  const xs = shown(buckets, values);
  if (xs.length < 2) return null;
  const m = xs.reduce((s, x) => s + x.v, 0) / xs.length;
  return m > 0 ? m : null;
}

/**
 * A bar chart in one sentence, for a screen reader: the total or the average,
 * then the span and its highest and lowest bucket.
 */
export function seriesSummary(buckets: Bucket[], values: (number | null)[], format: (v: number) => string, kind: 'total' | 'average', value?: number | null): string {
  const xs = shown(buckets, values);
  if (!xs.length || !xs.some((x) => x.v > 0)) return t('No data yet');
  const sum = xs.reduce((s, x) => s + x.v, 0);
  const hi = xs.reduce((a, x) => (x.v > a.v ? x : a));
  const lo = xs.reduce((a, x) => (x.v < a.v ? x : a));
  // `value`, where given, is the figure the screen shows: the mean of a year's
  // monthly averages would weigh a month of one night like a month of thirty.
  const whole = value ?? (kind === 'total' ? sum : sum / xs.length);
  const head = kind === 'total' ? t('Total {v}.', { v: format(whole) }) : t('Average {v}.', { v: format(whole) });
  return `${head} ${t('From {from} to {to}. Highest {high} ({when}), lowest {low} ({when2}).', {
    from: buckets[0].name,
    to: buckets[buckets.length - 1].name,
    high: format(hi.v),
    when: buckets[hi.i].name,
    low: format(lo.v),
    when2: buckets[lo.i].name,
  })}`;
}

/**
 * "Day 4 of 31" for a period still running, so a chart a few days into a month
 * reads as early rather than empty. Empty for finished periods and all time.
 */
export function dayOf(P: Pick<Period, 'range' | 'start' | 'end' | 'days' | 'isCurrent'>): string {
  if (!P.isCurrent || P.range === 'All') return '';
  return t('Day {n} of {total}', { n: P.days, total: daysBetween(P.start, P.end) });
}

/**
 * The bucket under a finger `f` of the way across the plot (0 at the left
 * edge, 1 at the right), for scrubbing. In Arabic the buckets run from the
 * right. A finger over a bucket that can't be picked (a day still to come, a
 * night not logged) lands on the nearest one that can, the earlier first, so
 * dragging past today holds on today. -1 when none can be picked.
 */
export function bucketAt(f: number, n: number, ok: (i: number) => boolean, rtl = false): number {
  if (!(n > 0) || !Number.isFinite(f)) return -1;
  const x = rtl ? 1 - f : f;
  const at = Math.max(0, Math.min(n - 1, Math.floor(x * n)));
  for (let d = 0; d < n; d++) {
    if (at - d >= 0 && ok(at - d)) return at - d;
    if (at + d < n && ok(at + d)) return at + d;
  }
  return -1;
}
