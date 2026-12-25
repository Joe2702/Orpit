import type { Habit } from '../types';

// The order habits come in: Daily Check-In, then Steps, then the rest as the
// person arranged them. The first two hold their places: nothing is dragged
// above them, and they aren't dragged themselves. The server sends them in
// this order too (server/src/state.ts), whatever an older app asks for.

const rank = (h: Pick<Habit, 'locked' | 'auto'>) => (h.locked ? 0 : h.auto === 'steps' ? 1 : 2);

/** Whether a habit has a place of its own at the top. */
export const isPinned = (h: Pick<Habit, 'locked' | 'auto'>): boolean => rank(h) < 2;

/** The same habits, those with places of their own first. */
export const pinnedFirst = <T extends Pick<Habit, 'locked' | 'auto'>>(habits: T[]): T[] => [...habits].sort((a, b) => rank(a) - rank(b));
