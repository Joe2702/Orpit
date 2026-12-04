import { describe, it, expect } from 'vitest';
import { nextHistory, owningTab, type NavEntry } from '../lib/nav';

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
