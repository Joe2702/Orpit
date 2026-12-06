import type { AppState, Habit, Night, Todo } from '../types';
import { dayKey } from './format';
import { enabled } from './modules';
import { dueNow } from './todos';
import { briefDue, hasBriefData, type BriefPrefs } from './brief';
import { assistantUnread } from './assistant';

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

/**
 * Last night: the sleep that ended today. If there's more than one (a long
 * nap from Health, say), one that ended in the morning is the night, then the
 * longest, so an afternoon nap doesn't take the tile over for the rest of
 * the day, even after a short night.
 */
export function lastNight(s: Pick<AppState, 'nights'>, now: number = Date.now()): Night | null {
  const today = dayKey(now);
  const morning = (n: Night) => (new Date(n.ts).getHours() < 12 ? 1 : 0);
  return [...s.nights].filter((n) => dayKey(n.ts) === today).sort((a, b) => morning(b) - morning(a) || b.hours - a.hours || b.ts - a.ts)[0] || null;
}

export type TodayTile = 'safe' | 'sleep';

/**
 * The tiles under the tasks: Safe to spend for someone who tracks money, last
 * night's sleep for someone who tracks sleep. A tile shows even before there's
 * a figure for it, as the way to start (its empty state says how).
 */
export function todayTiles(s: AppState): TodayTile[] {
  return [...(enabled(s, 'finances') ? (['safe'] as const) : []), ...(enabled(s, 'sleep') ? (['sleep'] as const) : [])];
}

/**
 * Whether Today's header offers the morning brief: only while one has come in
 * today and is still unread. Otherwise the brief lives in You, under
 * Connected apps, and Today stays about today.
 */
export function briefWaiting(s: AppState, prefs: BriefPrefs, now: number = Date.now()): boolean {
  const ab = s.assistantBrief;
  if (assistantUnread(ab) && dayKey(ab.ts) === dayKey(now)) return true;
  return briefDue(now, prefs) && hasBriefData(s);
}

/** Today keeps at most two short nudges above Habits, the most urgent first. */
export const MAX_NUDGES = 2;
export const topNudges = <T,>(candidates: (T | null | undefined | false)[], max: number = MAX_NUDGES): T[] =>
  candidates.filter((c): c is T => !!c).slice(0, max);
