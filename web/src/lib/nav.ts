// Where each screen was opened from, so Back returns there.
//
// The tabs (Home, Analytics, Profile) are roots: going to one starts afresh.
// Going to the screen just below on the stack is a step back, not a new
// level, so a list's back arrow that names its parent can't pile up a loop.

export interface NavEntry {
  s: string;
  data: unknown;
}

export const ROOTS = ['home', 'analytics', 'settings'];

export function nextHistory(hist: NavEntry[], from: NavEntry, to: string): NavEntry[] {
  if (ROOTS.includes(to)) return [];
  if (to === from.s) return hist;
  const top = hist[hist.length - 1];
  if (top && top.s === to) return hist.slice(0, -1);
  return [...hist, from].slice(-20);
}

// The tab a screen usually sits under, for when its stack doesn't say.
const PARENT: Record<string, string> = {
  insights: 'analytics',
  achievements: 'settings',
  privacy: 'settings',
  feedbackInbox: 'settings',
  partner: 'settings',
  partnerThread: 'settings',
};

/**
 * The tab that stays lit on the tab bar: the tab itself, else the tab this
 * stack was opened from (Finances opened from Analytics stays under
 * Analytics, as a pushed screen does on iOS), else its usual parent.
 */
export function owningTab(hist: NavEntry[], screen: string): string {
  if (ROOTS.includes(screen)) return screen;
  const from = hist.find((h) => ROOTS.includes(h.s));
  return from ? from.s : PARENT[screen] ?? 'home';
}
