import { describe, it, expect } from 'vitest';
import { GYM_PAGES, ROOTS, backStep, deepStack, homeTab, navKind, nextHistory, owningTab, type NavEntry } from '../lib/nav';

// Walk a path of screens the way go() does, returning the stack at the end.
const walk = (path: string[]) => {
  let hist: NavEntry[] = [];
  let cur: NavEntry = { s: path[0], data: null };
  for (const s of path.slice(1)) {
    hist = nextHistory(hist, cur, s);
    cur = { s, data: null };
  }
  return hist.map((h) => h.s);
};

describe('the tabs', () => {
  it('are Today, Money, Trends and You, in that order', () => {
    expect(ROOTS).toEqual(['home', 'finances', 'analytics', 'you']);
  });
});

describe('going back', () => {
  it('returns to Trends after opening a tracker from it', () => {
    expect(walk(['home', 'analytics', 'workouts'])).toEqual(['analytics']);
  });

  it('steps back rather than looping when a back arrow names the parent', () => {
    expect(walk(['analytics', 'workouts', 'habits', 'workouts'])).toEqual(['analytics']);
    expect(walk(['home', 'todos', 'todolist', 'todos'])).toEqual(['home']);
    expect(walk(['finances', 'ftxns', 'finances'])).toEqual([]);
  });

  it('leaves a saved form out of the way', () => {
    // From a shortcut the form sits right on Money; after saving, Back is Money.
    expect(walk(['finances', 'faddtx', 'ftxns'])).toEqual(['finances']);
    // From the list it opened over, saving steps back to that list.
    expect(walk(['finances', 'ftxns', 'faddtx', 'ftxns'])).toEqual(['finances']);
  });

  it('starts afresh at a tab', () => {
    expect(walk(['home', 'workouts', 'analytics'])).toEqual([]);
    expect(walk(['home', 'todos', 'todolist', 'you', 'settings'])).toEqual(['you']);
    // Money is a tab now: a card on Trends that opens it switches to it.
    expect(walk(['analytics', 'workouts', 'finances'])).toEqual([]);
  });
});

describe("the phone's Back button", () => {
  const at = (o: Partial<Parameters<typeof backStep>[0]>) =>
    backStep({ booting: false, locked: false, authed: true, passwordState: null, confirmState: null, exitPrompt: false, intro: false, tips: false, report: null, sheet: null, screen: 'home', ...o });

  it('walks out one level at a time, then asks', () => {
    expect(at({ screen: 'settings', sheet: 'health' })).toBe('sheet');
    expect(at({ screen: 'settings' })).toBe('back');
    expect(at({ screen: 'you' })).toBe('home');
    expect(at({})).toBe('ask');
    expect(at({ exitPrompt: true })).toBe('stay');
  });

  it('answers what is on top before anything under it', () => {
    expect(at({ screen: 'settings', confirmState: {}, sheet: 'health' })).toBe('confirm');
    expect(at({ screen: 'settings', passwordState: {}, confirmState: {} })).toBe('password');
    expect(at({ intro: true, screen: 'settings' })).toBe('tour');
    expect(at({ tips: true })).toBe('tips');
    expect(at({ tips: true, confirmState: {} })).toBe('confirm');
    expect(at({ report: {}, sheet: 'health' })).toBe('report');
  });

  it('moves nothing behind the lock or the splash', () => {
    expect(at({ locked: true, sheet: 'health', confirmState: {} })).toBe('away');
    expect(at({ booting: true })).toBe('away');
  });

  it('asks to leave from the signed-out screens', () => {
    expect(at({ authed: false, screen: 'welcome' })).toBe('ask');
    expect(at({ authed: false, screen: 'signin' })).toBe('ask');
    // Signing in from inside the phone's own copy goes back to it.
    expect(at({ screen: 'signin' })).toBe('back');
    // A lock left on by the last account covers nothing here.
    expect(at({ authed: false, locked: true, screen: 'welcome' })).toBe('ask');
  });
});

describe('the lit tab', () => {
  const stack = (path: string[]) => {
    let hist: NavEntry[] = [];
    for (let i = 1; i < path.length; i++) hist = nextHistory(hist, { s: path[i - 1], data: null }, path[i]);
    return owningTab(hist, path[path.length - 1]);
  };

  it('is the tab itself on a tab', () => {
    expect(stack(['home', 'analytics'])).toBe('analytics');
    expect(stack(['analytics', 'you'])).toBe('you');
    expect(stack(['home', 'finances'])).toBe('finances');
  });

  it('is the tab a screen was opened from, however deep', () => {
    expect(stack(['home', 'finances', 'ftxns'])).toBe('finances');
    expect(stack(['home', 'analytics', 'workouts', 'sleep'])).toBe('analytics');
    expect(stack(['home', 'you', 'settings', 'privacy'])).toBe('you');
    expect(stack(['analytics', 'home', 'todos', 'todolist'])).toBe('home');
  });

  it('falls back to the usual parent when the stack has no tab', () => {
    expect(owningTab([{ s: 'welcome', data: null }], 'achievements')).toBe('analytics');
    expect(owningTab([], 'insights')).toBe('analytics');
    expect(owningTab([], 'ftxns')).toBe('finances');
    expect(owningTab([], 'frecurring')).toBe('finances');
    expect(owningTab([], 'settings')).toBe('you');
    expect(owningTab([], 'partner')).toBe('you');
    expect(owningTab([], 'workouts')).toBe('home');
  });
});

describe('opening a screen from outside the app', () => {
  it('puts its usual tab under it', () => {
    expect(deepStack('frecurring')).toEqual([{ s: 'finances', data: null }]);
    expect(deepStack('fbudgets')).toEqual([{ s: 'finances', data: null }]);
    expect(deepStack('weekreview')).toEqual([{ s: 'you', data: null }]);
  });

  it('opens a tab with nothing under it', () => {
    for (const tab of ROOTS) {
      expect(deepStack(tab)).toEqual([]);
      expect(homeTab(tab)).toBe(tab);
    }
  });

  it('lights the tab it put underneath', () => {
    expect(owningTab(deepStack('faddtx'), 'faddtx')).toBe('finances');
  });
});

describe('how the screen changed', () => {
  // One step of go(), with the stacks before and after, as the store makes them.
  const step = (hist: NavEntry[], from: string, to: string) => {
    const next = nextHistory(hist, { s: from, data: null }, to);
    return { next, kind: navKind(hist, from, next, to) };
  };
  // back() drops the top entry.
  const pop = (hist: NavEntry[], from: string) => navKind(hist, from, hist.slice(0, -1), hist[hist.length - 1].s);

  it('is a push going deeper, from a tab or a pushed screen', () => {
    const a = step([], 'home', 'workouts');
    expect(a.kind).toBe('push');
    expect(step(a.next, 'workouts', 'habits').kind).toBe('push');
    expect(step([], 'finances', 'ftxns').kind).toBe('push');
    expect(step([], 'you', 'settings').kind).toBe('push');
  });

  it('is a pop on Back, and on a back arrow naming the parent', () => {
    const a = step([], 'analytics', 'workouts');
    const b = step(a.next, 'workouts', 'habits');
    expect(pop(b.next, 'habits')).toBe('pop');
    expect(step(b.next, 'habits', 'workouts').kind).toBe('pop');
    // Back to the tab it was opened from.
    expect(step(a.next, 'workouts', 'analytics').kind).toBe('pop');
    expect(step(step([], 'finances', 'ftxns').next, 'ftxns', 'finances').kind).toBe('pop');
  });

  it('is a switch between any two of the four tabs', () => {
    for (const from of ROOTS) for (const to of ROOTS) if (from !== to) expect(step([], from, to).kind).toBe('switch');
  });

  it('is a switch to another tab from deep in one', () => {
    const a = step([], 'home', 'workouts');
    expect(step(a.next, 'workouts', 'finances').kind).toBe('switch');
    expect(step(a.next, 'workouts', 'you').kind).toBe('switch');
    const b = step(a.next, 'workouts', 'habits');
    // Two levels up at once is a fresh start, not a pop.
    expect(step(b.next, 'habits', 'home').kind).toBe('switch');
  });

  it('is a push when a notification opens a screen under the tab already showing, else a switch', () => {
    expect(navKind([], 'finances', deepStack('frecurring'), 'frecurring')).toBe('push');
    expect(navKind([], 'home', deepStack('frecurring'), 'frecurring')).toBe('switch');
  });

  it('is nothing when the screen stays the same', () => {
    expect(navKind([], 'home', [], 'home')).toBe('none');
  });

  it('is a switch when the screen changes without the stack (signing in)', () => {
    const h: NavEntry[] = [{ s: 'welcome', data: null }];
    expect(navKind(h, 'signin', h, 'home')).toBe('switch');
  });

  it('is still a push once the stack is at its cap', () => {
    let hist: NavEntry[] = [];
    let cur = 'home';
    for (let i = 0; i < 25; i++) {
      const to = `screen${i}`;
      const r = step(hist, cur, to);
      expect(r.kind).toBe('push');
      hist = r.next;
      cur = to;
    }
    expect(hist.length).toBe(20);
  });

  it('tells entries apart by identity, not by name', () => {
    const h: NavEntry[] = [{ s: 'home', data: null }, { s: 'workouts', data: null }];
    // Same names, different entries: not a pop of this stack.
    expect(navKind(h, 'habits', [{ s: 'home', data: null }], 'workouts')).toBe('switch');
  });
});

describe('the Workouts pages', () => {
  it('go back to the list after saving, not to the form', () => {
    expect(walk(['analytics', 'workouts', 'wlog', 'wsession'])).toEqual(['analytics', 'workouts']);
    expect(walk(['analytics', 'workouts', 'wlive', 'wfinish', 'wsession'])).toEqual(['analytics', 'workouts']);
    expect(walk(['analytics', 'workouts', 'wroutines', 'wroutine', 'wroutineEdit', 'wroutine'])).toEqual(['analytics', 'workouts', 'wroutines']);
    expect(walk(['analytics', 'workouts', 'wexercises', 'wexerciseEdit', 'wexercise'])).toEqual(['analytics', 'workouts', 'wexercises']);
  });
  it('leave no plan behind a plan just added', () => {
    expect(walk(['analytics', 'workouts', 'wplans', 'wplan', 'wroutines'])).toEqual(['analytics', 'workouts']);
  });
  it('come back to the one workout that’s going', () => {
    expect(walk(['analytics', 'workouts', 'wlive', 'wexercise', 'wlive'])).toEqual(['analytics', 'workouts']);
    expect(walk(['analytics', 'workouts', 'wlive', 'wpick', 'wexerciseEdit', 'wlive'])).toEqual(['analytics', 'workouts']);
  });
  it('open from a notification with Workouts behind them', () => {
    for (const p of GYM_PAGES) expect(deepStack(p).map((h) => h.s), p).toEqual([homeTab('workouts'), 'workouts']);
  });
});
