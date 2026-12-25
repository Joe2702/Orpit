import { computeBadges } from '../../lib/badges';
import type { AppState, SleepPrefs } from '../../types';

const archive = { workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0, txnSum: 0, activeDays: 0, earliestTs: null, accSums: {}, windowDays: 400 };

/** An account with nothing in it but what's given, for the sleep tests. */
export function base(over: Partial<AppState>, sleep: SleepPrefs | null = null): AppState {
  return {
    profile: { createdAt: new Date(2026, 0, 1).getTime(), avatar: null, claimedBadges: [], sleep },
    habits: [], checkins: [], wCats: [], workouts: [], nights: [], txns: [], accounts: [], fcats: [], budgets: [], goals: [], recurring: [],
    counters: [], countLogs: [], wTemplates: [], todos: [], todoLists: [], reflections: [], archive,
    ...over,
  } as unknown as AppState;
}

/** Which badges are earned, by id. */
export function badges(over: Partial<AppState>, seen: string[] = []): Record<string, boolean> {
  const s = base(over);
  s.profile.claimedBadges = seen;
  return Object.fromEntries(computeBadges(s).map((b) => [b.id, b.unlocked]));
}
