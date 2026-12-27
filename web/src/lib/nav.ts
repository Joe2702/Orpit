// Where each screen was opened from, so Back returns there.
//
// The tabs (Today, Money, Trends, You) are roots: going to one starts afresh.
// Going to the screen just below on the stack is a step back, not a new
// level, so a list's back arrow that names its parent can't pile up a loop.
// The screens keep their old names inside the app ('home' is Today,
// 'finances' is Money, 'analytics' is Trends); only 'you' is new.

export interface NavEntry {
  s: string;
  data: unknown;
}

/** The tabs, in tab bar order. */
export const ROOTS = ['home', 'finances', 'analytics', 'you'];

/** Workouts' forms, and the page each turns into once saved. */
const SAVED_FROM: Record<string, string> = { wfinish: 'wsession', wroutineEdit: 'wroutine', wexerciseEdit: 'wexercise' };

export function nextHistory(hist: NavEntry[], from: NavEntry, to: string): NavEntry[] {
  if (ROOTS.includes(to)) return [];
  if (to === from.s) return hist;
  const top = hist[hist.length - 1];
  if (top && top.s === to) return hist.slice(0, -1);
  // Saved: the list takes the form's place, or Back would open it again, empty.
  if (from.s === 'faddtx' && to === 'ftxns') return hist;
  // The same for Workouts' forms, and the live workout a finished one came from.
  const form = SAVED_FROM[from.s];
  if (form === to || (from.s === 'wlog' && to === 'wsession')) {
    const left = hist.filter((h) => h.s !== 'wlive');
    return left[left.length - 1]?.s === to ? left.slice(0, -1) : left;
  }
  // A plan added: its routines, with neither the plan nor the list of plans behind them.
  if (from.s === 'wplan' && to === 'wroutines') {
    const at = hist.findIndex((h) => h.s === 'wroutines' || h.s === 'wplans');
    return at >= 0 ? hist.slice(0, at) : hist;
  }
  // Back to a workout that's going, from anywhere it was left for.
  if (to === 'wlive') {
    const at = hist.findIndex((h) => h.s === 'wlive');
    if (at >= 0) return hist.slice(0, at);
  }
  return [...hist, from].slice(-20);
}

export type BackStep = 'away' | 'password' | 'confirm' | 'stay' | 'tour' | 'tips' | 'report' | 'sheet' | 'home' | 'back' | 'ask';

/**
 * What the phone's Back button does, taking whatever is on top first: nothing
 * behind the lock moves, a question gets its "no", and only Today (or a
 * signed-out screen) asks to leave. From another tab it goes to Today first,
 * as Android's bottom bars do.
 */
export function backStep(n: {
  booting: boolean;
  locked: boolean;
  authed: boolean;
  passwordState: unknown;
  confirmState: unknown;
  exitPrompt: boolean;
  intro: boolean;
  tips: boolean;
  report: unknown;
  sheet: unknown;
  screen: string;
}): BackStep {
  if (n.booting || (n.locked && n.authed)) return 'away';
  if (n.passwordState) return 'password';
  if (n.confirmState) return 'confirm';
  if (n.exitPrompt) return 'stay';
  if (n.intro) return 'tour';
  if (n.tips) return 'tips';
  if (n.report) return 'report';
  if (n.sheet) return 'sheet';
  if (n.screen === 'home') return 'ask';
  if (ROOTS.includes(n.screen)) return 'home';
  if (!n.authed && (n.screen === 'welcome' || n.screen === 'signin')) return 'ask';
  return 'back';
}

/** The tour's own step back, while it is on screen: false on its first step. */
export const tourBack: { current: (() => boolean) | null } = { current: null };
/** The same for the quick tour over the app (QuickTour.tsx): a stop back, or out of it from the first. */
export const tipsBack: { current: (() => void) | null } = { current: null };

// The tab a screen usually sits under, for when its stack doesn't say.
// Anything not listed sits under Today.
const PARENT: Record<string, string> = {
  ftxns: 'finances',
  faddtx: 'finances',
  faccounts: 'finances',
  networth: 'finances',
  fcats: 'finances',
  fbudgets: 'finances',
  fgoals: 'finances',
  frecurring: 'finances',
  finsights: 'finances',
  freview: 'finances',
  insights: 'analytics',
  achievements: 'analytics',
  settings: 'you',
  privacy: 'you',
  feedbackInbox: 'you',
  partner: 'you',
  partnerThread: 'you',
  friends: 'you',
  addFriends: 'you',
  friend: 'you',
  sharedNotes: 'you',
  sharedNote: 'you',
  sharedNoteEdit: 'you',
  weekreview: 'you',
  // Written things, and the month's recap, are kept under You.
  notes: 'you',
  notesYear: 'you',
  notesMonth: 'you',
  page: 'you',
  reflections: 'you',
  reflect: 'you',
  recap: 'you',
};

/** The tab a screen belongs to by default: itself for a tab, else its usual parent. */
export function homeTab(screen: string): string {
  return ROOTS.includes(screen) ? screen : PARENT[screen] ?? 'home';
}

/**
 * The tab that stays lit on the tab bar: the tab itself, else the tab this
 * stack was opened from (Workouts opened from Trends stays under Trends, as
 * a pushed screen does on iOS), else its usual parent.
 */
export function owningTab(hist: NavEntry[], screen: string): string {
  if (ROOTS.includes(screen)) return screen;
  const from = hist.find((h) => ROOTS.includes(h.s));
  return from ? from.s : homeTab(screen);
}

/**
 * The stack under a screen opened from outside the app (a notification, a
 * widget, a home-screen shortcut): its usual tab, so Back and the lit tab are
 * what they'd be had you walked there.
 */
export function deepStack(screen: string): NavEntry[] {
  if (ROOTS.includes(screen)) return [];
  const tab = { s: homeTab(screen), data: null };
  if (screen === 'night') return [tab, { s: 'sleep', data: null }];
  return GYM_PAGES.includes(screen) ? [tab, { s: 'workouts', data: null }] : [tab];
}

/** The pages under Workouts. */
export const GYM_PAGES = [
  'wlive', 'wfinish', 'wlog', 'wsession', 'wroutines', 'wroutine', 'wroutineEdit', 'wexercises', 'wpick', 'wexercise', 'wexerciseEdit',
  'whistory', 'wrecords', 'wmuscles', 'wbody', 'wbodyLog', 'wplans', 'wplan', 'wtools', 'wsettings', 'wimport',
];

export type NavKind = 'push' | 'pop' | 'switch' | 'none';

/**
 * How the screen changed, from the stacks before and after, so it can move
 * the way it does on a phone: a push slides the new screen in, a pop slides
 * it back out, and anything else (a tab, signing in) swaps at once.
 *
 * A pop leaves the stack one shorter, everything below untouched, and lands
 * on the entry it dropped (Back, or a back arrow naming its parent). A push
 * adds the screen being left on top (the oldest may have fallen off the
 * bottom at the cap). Going to any tab is never a push: from another tab,
 * or from deep in one, it's a switch. Stacks are compared by entry, not by
 * screen name.
 */
export function navKind(prev: NavEntry[], from: string, next: NavEntry[], to: string): NavKind {
  if (from === to) return 'none';
  if (next.length === prev.length - 1 && prev[next.length].s === to && next.every((e, i) => e === prev[i])) return 'pop';
  const top = next[next.length - 1];
  if (top && top.s === from && !prev.includes(top) && !ROOTS.includes(to)) return 'push';
  return 'switch';
}

/**
 * The section a screen belongs to, by the names in lib/modules.ts, for leaving
 * it when a Focus on the phone hides that section. Null for the rest, and for
 * something being written down or a workout under way, which is let finish.
 */
export function sectionOf(screen: string): string | null {
  if (['faddtx', 'wlive', 'wfinish', 'wlog'].includes(screen)) return null;
  if (screen === 'workouts' || GYM_PAGES.includes(screen)) return 'workouts';
  if (screen === 'todos' || screen === 'todolist') return 'todos';
  if (screen === 'night') return 'sleep';
  if (['habits', 'sleep', 'counters'].includes(screen)) return screen;
  return homeTab(screen) === 'finances' ? 'finances' : null;
}
