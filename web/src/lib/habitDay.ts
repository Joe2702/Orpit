import type { AppState } from '../types';
import { dayKey } from './format';
import { habitFrom } from './derive';
import { addDays, daysBetween, startOfDay, startOfWeek } from './period';

// How much of a day's habits got done: the figure behind each square of the
// heatmap, and what tapping one says. Out of the habits planned that day, not
// of every habit there is now: one added last week, one that isn't for
// Fridays, or one since archived would otherwise make a finished day in the
// past read as half done.

export interface DayShare {
  done: number;
  planned: number;
  /** 0 to 100; 0 when nothing was planned. */
  pct: number;
}

/** A reader for any day (given as any moment in it), built once per state. */
export function dayShares(state: Pick<AppState, 'habits' | 'checkins'>): (day: number) => DayShare {
  const byDay = new Map<string, Set<string>>();
  const byHabit = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, k: string, v: string) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
  for (const c of state.checkins) {
    add(byDay, c.day, c.habitId);
    add(byHabit, c.habitId, c.day);
  }
  const habits = state.habits.map((h) => ({
    id: h.id,
    mask: /^[01]{7}$/.test(h.days) ? h.days : '1111111',
    from: habitFrom(h, byHabit.get(h.id) ?? []),
    off: h.archived || h.paused,
  }));
  return (day) => {
    const at = startOfDay(day);
    const ticked = byDay.get(dayKey(at));
    const dow = new Date(at).getDay();
    let done = 0;
    let planned = 0;
    for (const h of habits) {
      // Done counts whatever the plan said, so a habit archived or paused
      // since, or done on a day off, still shows the work it was.
      if (ticked?.has(h.id)) {
        done++;
        planned++;
      } else if (!h.off && h.mask[dow] === '1' && (h.from == null || at >= h.from)) planned++;
    }
    return { done, planned, pct: planned ? Math.round((done / planned) * 100) : 0 };
  };
}

/** The shade of a day's square, 0 (nothing done) to 4 (all of it). */
export const heatLevel = (s: DayShare): number => (s.done ? Math.min(4, Math.max(1, Math.round((s.done / s.planned) * 4))) : 0);

/** The days from `from` up to (not including) `until`, in whole weeks from the first day of the week; null outside the span. */
export function heatWeeks(from: number, until: number): (number | null)[][] {
  const start = startOfDay(from);
  const first = startOfWeek(start);
  const last = startOfDay(until - 1);
  const weeks = Math.floor(daysBetween(first, last) / 7) + 1;
  return Array.from({ length: Math.max(1, weeks) }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const day = addDays(first, w * 7 + d);
      return day >= start && day <= last ? day : null;
    })
  );
}
