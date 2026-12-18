import { describe, it, expect } from 'vitest';
import { dayShares, heatLevel, heatWeeks } from '../lib/habitDay';
import { period } from '../lib/period';
import type { AppState, Habit } from '../types';

// What tapping a day on the habits heatmap says: done out of what was planned
// that day, for any day History can show.

const at = (y: number, m: number, d: number) => new Date(y, m, d).getTime();
const habit = (id: string, over: Partial<Habit> = {}): Habit => ({ id, name: id, color: 'teal', target: 'Daily', locked: false, days: '1111111', paused: false, archived: false, why: null, reminderTime: null, since: '2026-01-01', ...over });
const tick = (habitId: string, ...days: string[]) => days.map((day) => ({ habitId, day }));
const state = (habits: Habit[], checkins: AppState['checkins']) => ({ habits, checkins });

describe('a day’s share', () => {
  it('is out of the habits planned that day', () => {
    // Friday 18 December 2026. The gym isn't planned on Fridays, and Read was added on the 20th.
    const s = state(
      [habit('water'), habit('walk'), habit('gym', { days: '1111101' }), habit('read', { since: '2026-12-20' })],
      [...tick('water', '2026-12-18'), ...tick('walk', '2026-12-17')]
    );
    const share = dayShares(s);
    expect(share(at(2026, 11, 18))).toEqual({ done: 1, planned: 2, pct: 50 });
    expect(share(at(2026, 11, 21))).toEqual({ done: 0, planned: 4, pct: 0 });
  });
  it('gives a finished day in the past its full mark, whatever was archived or paused since', () => {
    const s = state([habit('water'), habit('old', { archived: true }), habit('rest', { paused: true })], [...tick('water', '2026-03-02', '2026-03-03'), ...tick('old', '2026-03-02')]);
    expect(dayShares(s)(at(2026, 2, 2))).toEqual({ done: 2, planned: 2, pct: 100 });
    // Not done that day, so it doesn't count against it.
    expect(dayShares(s)(at(2026, 2, 3))).toEqual({ done: 1, planned: 1, pct: 100 });
  });
  it('counts one done on a day off, and never passes 100%', () => {
    const s = state([habit('gym', { days: '0000000' })], tick('gym', '2026-12-18'));
    expect(dayShares(s)(at(2026, 11, 18))).toEqual({ done: 1, planned: 1, pct: 100 });
    expect(dayShares(s)(at(2026, 11, 19))).toEqual({ done: 0, planned: 0, pct: 0 });
  });
  it('shades from nothing to all of it, with any check-in showing', () => {
    expect([0, 1, 4, 6, 8].map((done) => heatLevel({ done, planned: 8, pct: 0 }))).toEqual([0, 1, 2, 3, 4]);
    expect(heatLevel({ done: 1, planned: 20, pct: 5 })).toBe(1);
  });
});

describe('the days drawn', () => {
  const NOW = new Date(2026, 11, 18, 15).getTime();
  const days = (p: { start: number; end: number }) => heatWeeks(p.start, p.end).flat().filter((d): d is number => d != null);
  it('are exactly the period’s, for every History option and the ones before it', () => {
    expect(days(period('Week', 0, { now: NOW }))).toHaveLength(7);
    expect(days(period('Month', 0, { now: NOW }))).toHaveLength(31);
    expect(days(period('Month', 10, { now: NOW }))).toHaveLength(28); // February 2026
    expect(days(period('Year', 0, { now: NOW }))).toHaveLength(365);
    expect(days(period('Year', 2, { now: NOW }))).toHaveLength(366); // 2024
  });
  it('sit under their own weekday', () => {
    const p = period('Month', 0, { now: NOW });
    for (const week of heatWeeks(p.start, p.end)) week.forEach((d, i) => d != null && expect(new Date(d).getDay()).toBe(i));
    expect(heatWeeks(p.start, p.end)[0].slice(0, 2)).toEqual([null, null]); // 1 December 2026 is a Tuesday
  });
  it('runs from one day to today for someone who just began', () => {
    expect(heatWeeks(at(2026, 11, 18), at(2026, 11, 18) + 1).flat().filter(Boolean)).toEqual([at(2026, 11, 18)]);
  });
});
