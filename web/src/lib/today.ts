import type { AppState, Habit, Todo } from '../types';
import { enabled } from './modules';
import { dueNow } from './todos';

// What the Today tab shows, worked out apart from the screen so it can be
// tested: the habits on today's list, the late and due tasks, and the two
// tiles under them. Today answers one question, what does today need, and
// fits in about a screen and a half.

/** Habits on today's list: not paused, and planned for today's weekday (the mask runs Sun..Sat). */
export function habitsDueToday<T extends Pick<Habit, 'paused' | 'days'>>(habits: T[], now: number = Date.now()): T[] {
  const dow = new Date(now).getDay();
  return habits.filter((h) => !h.paused && (/^[01]{7}$/.test(h.days || '') ? h.days : '1111111')[dow] === '1');
}

/** How many late and due tasks Today lists before "All tasks" takes over. */
export const TODAY_TASKS = 3;

/** Late tasks first, then today's, cut to a few; `more` is how many are left out. */
export function tasksForToday(s: AppState, now: number = Date.now(), max: number = TODAY_TASKS): { shown: Todo[]; more: number } {
  const all = dueNow(s, now);
  return { shown: all.slice(0, max), more: Math.max(0, all.length - max) };
}

/** Last night, for the Sleep tile (lib/nights.ts). */
export { lastNight } from './nights';

export type TodayTile = 'safe' | 'sleep';

/**
 * The tiles under the tasks: Safe to spend for someone who tracks money, last
 * night's sleep for someone who tracks sleep. A tile shows even before there's
 * a figure for it, as the way to start (its empty state says how).
 */
export function todayTiles(s: AppState): TodayTile[] {
  return [...(enabled(s, 'finances') ? (['safe'] as const) : []), ...(enabled(s, 'sleep') ? (['sleep'] as const) : [])];
}

/** Today keeps at most two short nudges above Habits, the most urgent first. */
export const MAX_NUDGES = 2;
export const topNudges = <T,>(candidates: (T | null | undefined | false)[], max: number = MAX_NUDGES): T[] =>
  candidates.filter((c): c is T => !!c).slice(0, max);
