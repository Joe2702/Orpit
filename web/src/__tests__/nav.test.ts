import { describe, it, expect } from 'vitest';
import { navKind, nextHistory, owningTab, type NavEntry } from '../lib/nav';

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

describe('going back', () => {
  it('returns to Analytics after opening a tracker from it', () => {
    expect(walk(['home', 'analytics', 'finances'])).toEqual(['analytics']);
  });

  it('steps back rather than looping when a back arrow names the parent', () => {
    expect(walk(['analytics', 'finances', 'ftxns', 'finances'])).toEqual(['analytics']);
    expect(walk(['home', 'todos', 'todolist', 'todos'])).toEqual(['home']);
  });

  it('starts afresh at a tab', () => {
    expect(walk(['home', 'workouts', 'analytics'])).toEqual([]);
    expect(walk(['home', 'todos', 'todolist', 'settings', 'partner'])).toEqual(['settings']);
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
    expect(stack(['analytics', 'settings'])).toBe('settings');
  });

  it('is the tab a screen was opened from, however deep', () => {
    expect(stack(['home', 'finances'])).toBe('home');
    expect(stack(['home', 'analytics', 'finances', 'ftxns'])).toBe('analytics');
    expect(stack(['home', 'settings', 'counters'])).toBe('settings');
  });

  it('falls back to the usual parent when the stack has no tab', () => {
    expect(owningTab([{ s: 'welcome', data: null }], 'achievements')).toBe('settings');
    expect(owningTab([], 'insights')).toBe('analytics');
    expect(owningTab([], 'finances')).toBe('home');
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
    const a = step([], 'home', 'finances');
    expect(a.kind).toBe('push');
    expect(step(a.next, 'finances', 'ftxns').kind).toBe('push');
  });

  it('is a pop on Back, and on a back arrow naming the parent', () => {
    const a = step([], 'analytics', 'finances');
    const b = step(a.next, 'finances', 'ftxns');
    expect(pop(b.next, 'ftxns')).toBe('pop');
    expect(step(b.next, 'ftxns', 'finances').kind).toBe('pop');
    // Back to the tab it was opened from.
    expect(step(a.next, 'finances', 'analytics').kind).toBe('pop');
  });

  it('is a switch between tabs, or to another tab from deep in one', () => {
    expect(step([], 'home', 'analytics').kind).toBe('switch');
    const a = step([], 'home', 'finances');
    expect(step(a.next, 'finances', 'settings').kind).toBe('switch');
    const b = step(a.next, 'finances', 'ftxns');
    // Two levels up at once is a fresh start, not a pop.
    expect(step(b.next, 'ftxns', 'home').kind).toBe('switch');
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
    const h: NavEntry[] = [{ s: 'home', data: null }, { s: 'finances', data: null }];
    // Same names, different entries: not a pop of this stack.
    expect(navKind(h, 'ftxns', [{ s: 'home', data: null }], 'finances')).toBe('switch');
  });
});
