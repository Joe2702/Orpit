import { describe, it, expect } from 'vitest';
import { bucketAt, comparisonWindow, dayOf, pctChange, seriesMean, seriesSummary, signedPct, signedPts, vsPrevious } from '../lib/chartMath';
import { monthToDate } from '../lib/money';
import { period } from '../lib/period';
import { derive, deriveHabits } from '../lib/derive';
import type { AppState } from '../types';

const at = (y: number, m: number, d: number, h = 15) => new Date(y, m, d, h).getTime();
const day = (y: number, m: number, d: number) => new Date(y, m, d).getTime();

describe('what a chart compares with', () => {
  it('compares a running week with the same whole days of last week', () => {
    const now = at(2026, 11, 3); // Thursday 3 December
    const w = comparisonWindow(period('Week', 0, { now }), now)!;
    expect(w.start).toBe(day(2026, 10, 29));
    expect(w.end).toBe(day(2026, 11, 3)); // today isn't over, so it isn't counted
    expect(w.prevStart).toBe(day(2026, 10, 22));
    expect(w.prevEnd).toBe(day(2026, 10, 26)); // Sunday to Wednesday, four days each
  });

  it("doesn't set this morning against a whole day", () => {
    // Sunday and Monday morning: nothing, or one whole day, to compare.
    expect(comparisonWindow(period('Week', 0, { now: at(2026, 11, 6, 9) }), at(2026, 11, 6, 9))).toBeNull();
    expect(comparisonWindow(period('Week', 0, { now: at(2026, 11, 7, 9) }), at(2026, 11, 7, 9))).toBeNull();
    // Wednesday: Sunday to Tuesday against Sunday to Tuesday.
    const now = at(2026, 11, 9, 9);
    const w = comparisonWindow(period('Week', 0, { now }), now)!;
    expect(w).toEqual({ start: day(2026, 11, 6), end: day(2026, 11, 9), prevStart: day(2026, 10, 29), prevEnd: day(2026, 11, 2) });
    // The year's first days are as noisy as the month's.
    expect(comparisonWindow(period('Year', 0, { now: at(2027, 0, 2, 9) }), at(2027, 0, 2, 9))).toBeNull();
  });

  it('uses the month-to-date rule for a running month, up to yesterday', () => {
    const now = at(2026, 11, 10);
    const w = comparisonWindow(period('Month', 0, { now }), now)!;
    const m = monthToDate(now);
    expect(w).toEqual({ start: m.start, end: day(2026, 11, 10), prevStart: m.prevStart, prevEnd: day(2026, 10, 10) });
    // The 31st against a 30-day month: all of last month.
    const end = at(2026, 11, 31);
    expect(comparisonWindow(period('Month', 0, { now: end }), end)!.prevEnd).toBe(day(2026, 11, 1));
  });

  it('says nothing in the first days of a month, where a percentage is noise', () => {
    const now = at(2026, 11, 4);
    expect(comparisonWindow(period('Month', 0, { now }), now)).toBeNull();
  });

  it('compares a finished month whole with the whole month before', () => {
    const now = at(2026, 11, 4);
    const w = comparisonWindow(period('Month', 1, { now }), now)!;
    expect(w).toEqual({ start: day(2026, 10, 1), end: day(2026, 11, 1), prevStart: day(2026, 9, 1), prevEnd: day(2026, 10, 1) });
  });

  it('compares the year so far with last year to the same date, 29 February with the 28th', () => {
    const now = at(2028, 1, 29);
    const w = comparisonWindow(period('Year', 0, { now }), now)!;
    expect(w.start).toBe(day(2028, 0, 1));
    expect(w.end).toBe(day(2028, 1, 29));
    expect(w.prevStart).toBe(day(2027, 0, 1));
    expect(w.prevEnd).toBe(day(2027, 2, 1)); // 1 January to 28 February in both
  });

  it('has nothing to compare all time with', () => {
    const now = at(2026, 11, 4);
    expect(comparisonWindow(period('All', 0, { now, earliest: day(2025, 0, 1) }), now)).toBeNull();
  });

  it('works out the change and writes it with its sign', () => {
    expect(pctChange(112, 100)).toBe(12);
    expect(pctChange(50, 0)).toBeNull();
    expect(signedPct(12)).toBe('+12%');
    expect(signedPct(-8)).toBe('−8%');
    expect(signedPct(0)).toBe('0%');
    expect(vsPrevious('Week', 0, '+12%')).toBe('+12% vs last week');
    expect(vsPrevious('Month', 2, '−3%')).toBe('−3% vs the month before');
    // A share moves in points: 62% to 70% is +8 points, not +13%.
    expect(signedPts(8)).toBe('+8 pts');
    expect(signedPts(-1)).toBe('−1 pt');
  });
});

describe('the average line and the summary', () => {
  const now = at(2026, 11, 3); // Thursday: Fri and Sat are still to come
  const P = period('Week', 0, { now });
  const values = [30, 0, 60, null, 30, null, null];

  it('averages the days shown, empty ones as the zero they were', () => {
    // An average series leaves a day without data as null; it isn't counted.
    expect(seriesMean(P.buckets, values)).toBe(30);
    expect(seriesMean(P.buckets, [10, null, null, null, null, null, null])).toBeNull();
  });

  it('sums up the bars in one sentence', () => {
    const s = seriesSummary(P.buckets, values, (v) => `${v} min`, 'total');
    expect(s).toContain('Total 120 min.');
    expect(s).toContain('Highest 60 min (Tuesday, Dec 1)');
    expect(s).toContain('lowest 0 min (Monday, Nov 30)');
    expect(seriesSummary(P.buckets, [0, 0, 0, 0, 0, null, null], String, 'total')).toBe('No data yet');
  });

  it("starts with the screen's own figure where it gives one", () => {
    // A year's sleep: the mean of the months would weigh a month of one night
    // like a month of thirty, so the screen's average over nights is used.
    expect(seriesSummary(P.buckets, values, (v) => `${v} min`, 'average', 42)).toMatch(/^Average 42 min\./);
  });

  it('says how far into a running period it is', () => {
    expect(dayOf(period('Month', 0, { now: at(2026, 11, 4) }))).toBe('Day 4 of 31');
    expect(dayOf(period('Month', 1, { now: at(2026, 11, 4) }))).toBe('');
  });
});

describe('the period before, in derive', () => {
  // Thursday 10 December 2026: a week and a month under way.
  const now = at(2026, 11, 10);
  const w = (y: number, m: number, d: number, dur: number) => ({ id: `w${y}${m}${d}`, name: 'Run', catId: null, dur, ts: at(y, m, d, 9) });
  const state = {
    profile: { createdAt: day(2026, 0, 1), avatar: null },
    habits: [], checkins: [], wCats: [], nights: [], txns: [], accounts: [], fcats: [], budgets: [], goals: [], recurring: [],
    counters: [], countLogs: [], wTemplates: [],
    archive: { workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0, txnSum: 0, activeDays: 0, earliestTs: null, accSums: {}, windowDays: 400 },
    workouts: [w(2026, 9, 20, 30), w(2026, 10, 2, 40), w(2026, 10, 9, 20), w(2026, 10, 20, 60), w(2026, 11, 3, 30), w(2026, 11, 8, 36)],
  } as unknown as AppState;

  it('lines last month up behind this one, day by day', () => {
    const d = derive(state, 'Month', 0, now);
    expect(d.ghost!.label).toBe('Last month');
    expect(d.ghost!.wMin).toHaveLength(31);
    expect(d.ghost!.wMin[1]).toBe(40); // 2 November behind 2 December
    expect(d.ghost!.wMin[30]).toBeNull(); // November has no 31st
  });

  it('compares 1–9 December with 1–9 November', () => {
    // 66 minutes up to yesterday against 60 by the same day last month.
    expect(derive(state, 'Month', 0, now).compare.workouts).toBe(10);
  });

  it('compares the habits share in points with the same days of last week', () => {
    const now = at(2026, 11, 3); // Thursday
    const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => new Date(2026, 10, from + i));
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const s = {
      ...state,
      habits: [{ id: 'h1', name: 'Read', days: '1111111', color: 'teal', since: '2026-11-01', archived: false, paused: false }],
      // Whole days only, Sunday to Wednesday: last week 2 of 4, this week
      // (29 Nov–2 Dec) 4 of 4. Today isn't done yet, so the share so far is 4 of 5.
      checkins: [...days(22, 23), new Date(2026, 10, 29), new Date(2026, 10, 30), new Date(2026, 11, 1), new Date(2026, 11, 2)].map((d) => ({ habitId: 'h1', day: key(d) })),
    } as unknown as AppState;
    const h = deriveHabits(s, 'Week', 0, now);
    expect(h.rangePct).toBe(80);
    expect(h.rangeVsPts).toBe(50);
    expect(deriveHabits(s, 'All', 0, now).rangeVsPts).toBeNull();
  });

  it('says nothing when the window reaches back before the first entry', () => {
    // Workouts began on 8 November: 1–7 November weren't recorded, so 1–9
    // December has nothing fair to compare with.
    const late = { ...state, workouts: [w(2026, 10, 8, 40), w(2026, 11, 3, 30)] } as unknown as AppState;
    expect(derive(late, 'Month', 0, now).compare.workouts).toBeNull();
  });

  it('reads a refund bigger than the spending as nothing spent', () => {
    const tx = (m: number, d: number, amount: number) => ({ id: `t${m}${d}${amount}`, name: 'Shop', cat: 'Food', amount, ts: at(2026, m, d, 9), accId: '' });
    const s = {
      ...state,
      // 100 last week (from Sunday 29 November); this week, Sunday 6 to
      // Wednesday 9 December, 50 spent and 80 back (a refund).
      txns: [tx(10, 29, -100), tx(11, 7, -50), tx(11, 8, 80)],
    } as unknown as AppState;
    expect(derive(s, 'Week', 0, at(2026, 11, 10)).compare.spend).toBe(-100);
  });

  it('draws no faint bars behind a year', () => {
    expect(derive(state, 'Year', 0, now).ghost).toBeNull();
  });
});

describe('the bar under a scrubbing finger', () => {
  const all = () => true;

  it('maps the finger to the bucket under it', () => {
    expect(bucketAt(0, 7, all)).toBe(0);
    expect(bucketAt(0.5, 7, all)).toBe(3);
    expect(bucketAt(0.999, 7, all)).toBe(6);
  });

  it('holds on the edges when the finger runs off the chart', () => {
    expect(bucketAt(-0.4, 7, all)).toBe(0);
    expect(bucketAt(1.6, 7, all)).toBe(6);
  });

  it('runs from the right in Arabic', () => {
    expect(bucketAt(0.05, 7, all, true)).toBe(6);
    expect(bucketAt(0.95, 7, all, true)).toBe(0);
  });

  it('holds on today past the days still to come', () => {
    const past = (i: number) => i <= 3; // Sunday to Wednesday have happened
    expect(bucketAt(0.95, 7, past)).toBe(3);
    expect(bucketAt(0.3, 7, past)).toBe(2);
  });

  it('lands on the nearest night logged, the earlier first', () => {
    const logged = (i: number) => i === 1 || i === 5;
    expect(bucketAt(3.5 / 7, 7, logged)).toBe(1); // two from each: the earlier
    expect(bucketAt(4.5 / 7, 7, logged)).toBe(5);
  });

  it('finds nothing when nothing can be picked', () => {
    expect(bucketAt(0.5, 7, () => false)).toBe(-1);
    expect(bucketAt(0.5, 0, all)).toBe(-1);
    expect(bucketAt(NaN, 7, all)).toBe(-1);
  });
});
