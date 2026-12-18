import { accountBalance } from './ledger';
import { addDays, startOfDay } from './period';
import { endOfToday } from './derive';
import { date, tk } from '../i18n';
import type { AppState, Txn } from '../types';
import { inNetWorth } from './nwExclude';

// Net worth over any stretch of time, like a stock chart: the last week, month,
// three months, six months, year, or two chosen days.
//
// Every point is what all the accounts held at that moment, worked out the
// same way as each account's balance (ledger.ts), so the line always ends on
// today's total. Rather than adding everything up again for every point, it
// starts from today's total and walks back through the payments: a balance at
// an earlier moment is today's minus whatever moved it since.

export type NwRange = '7d' | '1m' | '3m' | '6m' | '1y' | 'custom';

export const NW_RANGES: readonly { id: NwRange; label: string; over: string }[] = [
  { id: '7d', label: tk('7D'), over: tk('over 7 days') },
  { id: '1m', label: tk('1M'), over: tk('over a month') },
  { id: '3m', label: tk('3M'), over: tk('over 3 months') },
  { id: '6m', label: tk('6M'), over: tk('over 6 months') },
  { id: '1y', label: tk('1Y'), over: tk('over a year') },
  { id: 'custom', label: tk('Custom'), over: tk('over these dates') },
];

/**
 * How far back a range can start. Payments older than 400 days reach the
 * device only as totals, so a balance before then can't be told apart.
 */
export const NW_MAX_DAYS = 395;

export type NwStep = 'day' | 'week' | 'month';

export interface NwPoint {
  /** The moment the value is for: the end of that day, or now for the last point. */
  ts: number;
  value: number;
  /** For the axis: "29 Nov" or "Nov". */
  label: string;
  /** For the tooltip: "29 November 2026". */
  title: string;
}

/** The first day of a preset range, counted back from today. */
export function rangeFrom(range: Exclude<NwRange, 'custom'>, now: number = Date.now()): number {
  const today = startOfDay(now);
  const d = new Date(today);
  if (range === '7d') return addDays(today, -6);
  if (range === '1m') d.setMonth(d.getMonth() - 1);
  if (range === '3m') d.setMonth(d.getMonth() - 3);
  if (range === '6m') d.setMonth(d.getMonth() - 6);
  if (range === '1y') d.setFullYear(d.getFullYear() - 1);
  return addDays(d.getTime(), 1);
}

/** The earliest day any range may start on. */
export const earliestDay = (now: number = Date.now()): number => addDays(startOfDay(now), -NW_MAX_DAYS);

/** Daily up to about three months, weekly up to a year, monthly beyond. */
export function stepFor(days: number): NwStep {
  return days <= 100 ? 'day' : days <= 400 ? 'week' : 'month';
}

/**
 * Net worth from the start of `fromDay` to the end of `toDay` (both clamped
 * to what the device can know: from NW_MAX_DAYS ago up to today).
 */
export function netWorthPoints(state: AppState, fromDay: number, toDay: number, now: number = Date.now()): { points: NwPoint[]; step: NwStep } {
  const todayEnd = endOfToday(now);
  const start = Math.max(startOfDay(Math.min(fromDay, toDay)), earliestDay(now));
  const end = Math.min(addDays(Math.max(fromDay, toDay), 1), todayEnd);
  const days = Math.max(1, Math.round((end - start) / 864e5));
  const step = stepFor(days);

  // The moments to measure at, oldest first: the end of each day, week or
  // month in the range, always finishing exactly at its end.
  const cuts: number[] = [];
  if (step === 'month') {
    const d = new Date(start);
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    for (let c = d.getTime(); c < end; ) {
      cuts.push(c);
      const n = new Date(c);
      n.setMonth(n.getMonth() + 1);
      c = n.getTime();
    }
  } else {
    const every = step === 'week' ? 7 : 1;
    for (let c = end; c > start; c = addDays(c, -every)) cuts.unshift(c);
  }
  if (cuts[cuts.length - 1] !== end) cuts.push(end);

  // Today's total, as the accounts show it.
  const accSums = state.archive?.accSums || {};
  const counted = state.accounts.filter((a) => inNetWorth(a.id));
  const total = counted.reduce((s, a) => s + accountBalance(a, state.txns, accSums[a.id] || 0, todayEnd), 0);
  // What each payment did to the accounts that are still here (a transfer
  // between two of them does nothing at all).
  const ids = new Set(counted.map((a) => a.id));
  const effect = (t: Txn) => (t.accId && ids.has(t.accId) ? t.amount : 0) + (t.toAccId && ids.has(t.toAccId) ? Math.abs(t.amount) : 0);
  const past = state.txns.filter((t) => t.ts < todayEnd).sort((a, b) => b.ts - a.ts);

  const values: number[] = new Array(cuts.length);
  let since = 0; // moved between the cut and the end of today
  let k = 0;
  for (let i = cuts.length - 1; i >= 0; i--) {
    while (k < past.length && past[k].ts >= cuts[i]) since += effect(past[k++]);
    values[i] = Math.round((total - since) * 100) / 100;
  }

  const points = cuts.map((c, i) => {
    // A cut is the first moment of the next day: name the day it closes.
    const day = c >= todayEnd ? now : c - 1;
    return {
      ts: c,
      value: values[i],
      label: step === 'month' ? date(day, { month: 'short' }) : date(day, { day: 'numeric', month: 'short' }),
      title: date(day, { day: 'numeric', month: 'long', year: 'numeric' }),
    };
  });
  return { points, step };
}
