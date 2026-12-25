import type { Habit } from '../types';

// The order habits come in: Daily Check-In, then Steps, then the rest as the
// person arranged them. The first two hold their places: nothing is dragged
// above them, and they aren't dragged themselves. The server sends them in
// this order too (server/src/state.ts), whatever an older app asks for.
//
// Both are also there for good: neither can be paused, archived or deleted.
// Steps still opens, to see the day's count and change its goal.

const rank = (h: Pick<Habit, 'locked' | 'auto'>) => (h.locked ? 0 : h.auto === 'steps' ? 1 : 2);

/** Whether a habit is one of the two that stay: locked, in a place of its own at the top. */
export const isPinned = (h: Pick<Habit, 'locked' | 'auto'>): boolean => rank(h) < 2;

/** The same habits, those with places of their own first. */
export const pinnedFirst = <T extends Pick<Habit, 'locked' | 'auto'>>(habits: T[]): T[] => [...habits].sort((a, b) => rank(a) - rank(b));
