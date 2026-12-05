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

export type NavKind = 'push' | 'pop' | 'switch' | 'none';

/**
 * How the screen changed, from the stacks before and after, so it can move
 * the way it does on a phone: a push slides the new screen in, a pop slides
 * it back out, and anything else (a tab, signing in) swaps at once.
 *
 * A pop leaves the stack one shorter, everything below untouched, and lands
 * on the entry it dropped (Back, or a back arrow naming its parent). A push
 * adds the screen being left on top (the oldest may have fallen off the
 * bottom at the cap). Stacks are compared by entry, not by screen name.
 */
export function navKind(prev: NavEntry[], from: string, next: NavEntry[], to: string): NavKind {
  if (from === to) return 'none';
  if (next.length === prev.length - 1 && prev[next.length].s === to && next.every((e, i) => e === prev[i])) return 'pop';
  const top = next[next.length - 1];
  if (top && top.s === from && !prev.includes(top) && !ROOTS.includes(to)) return 'push';
  return 'switch';
}
