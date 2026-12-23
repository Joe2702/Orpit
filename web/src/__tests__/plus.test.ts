import { describe, it, expect } from 'vitest';
import { chooserOrder, plusAction, TODAY_FIRST } from '../lib/plus';
import type { AppState } from '../types';

// Just what the + decision reads: the modules switched on and the to-do lists.
const state = (modules: string[] | null = null, lists = 1) =>
  ({ profile: { modules }, todoLists: Array.from({ length: lists }, (_, i) => ({ id: `l${i}` })) }) as unknown as AppState;

describe('the + in the tab bar', () => {
  it('opens the money composer straight away on Money and every screen under it', () => {
    for (const screen of ['finances', 'ftxns', 'fbudgets', 'faccounts', 'fgoals', 'frecurring', 'fcats', 'finsights', 'freview']) {
      expect(plusAction(state(), screen, 'finances').sheet).toBe('expense');
    }
    // Opened from Trends, a Money screen is still about money.
    expect(plusAction(state(), 'ftxns', 'analytics').sheet).toBe('expense');
  });

  it('offers the quick choices on Today, habits and to-dos first', () => {
    expect(plusAction(state(), 'home', 'home')).toEqual({ sheet: 'chooser', data: { first: TODAY_FIRST } });
    expect(TODAY_FIRST).toEqual(['habits', 'todos']);
  });

  it('opens the plain chooser on Trends and You', () => {
    expect(plusAction(state(), 'analytics', 'analytics')).toEqual({ sheet: 'chooser', data: null });
    expect(plusAction(state(), 'you', 'you')).toEqual({ sheet: 'chooser', data: null });
    expect(plusAction(state(), 'settings', 'you')).toEqual({ sheet: 'chooser', data: null });
    expect(plusAction(state(), 'insights', 'analytics')).toEqual({ sheet: 'chooser', data: null });
  });

  it('adds a task on To-do, into the list that is open', () => {
    expect(plusAction(state(), 'todos', 'home')).toEqual({ sheet: 'todo', data: null });
    expect(plusAction(state(), 'todolist', 'home', { id: 'l0' })).toEqual({ sheet: 'todo', data: { listId: 'l0' } });
  });

  it('makes the first list when there are none to put a task in', () => {
    expect(plusAction(state(null, 0), 'todos', 'home').sheet).toBe('todolistEdit');
  });

  it("opens a tracker's own log on its screen", () => {
    expect(plusAction(state(), 'sleep', 'analytics').sheet).toBe('sleep');
    expect(plusAction(state(), 'habits', 'home').sheet).toBe('habit');
    expect(plusAction(state(), 'counters', 'home').sheet).toBe('countpick');
  });

  it('opens a page on Workouts, by which of its pages it is', () => {
    expect(plusAction(state(), 'workouts', 'home')).toEqual({ screen: 'wlog', data: null });
    expect(plusAction(state(), 'whistory', 'analytics').screen).toBe('wlog');
    expect(plusAction(state(), 'wroutines', 'home').screen).toBe('wroutineEdit');
    expect(plusAction(state(), 'wexercises', 'home').screen).toBe('wexerciseEdit');
    expect(plusAction(state(), 'wbody', 'home').screen).toBe('wbodyLog');
  });

  it('falls back to the chooser where the tracker is switched off', () => {
    const noMoney = state(['habits', 'todos']);
    expect(plusAction(noMoney, 'finances', 'finances')).toEqual({ sheet: 'chooser', data: null });
    expect(plusAction(noMoney, 'workouts', 'home')).toEqual({ sheet: 'chooser', data: { first: TODAY_FIRST } });
    expect(plusAction(state(['finances']), 'todos', 'home').sheet).toBe('chooser');
  });
});

describe("the chooser's order", () => {
  const items = ['workouts', 'sleep', 'finances', 'todos', 'habits', 'counters'].map((mod) => ({ mod }));
  const mods = (xs: { mod: string }[]) => xs.map((x) => x.mod);

  it('puts the named rows first, in that order, and keeps the rest in place', () => {
    expect(mods(chooserOrder(items, TODAY_FIRST))).toEqual(['habits', 'todos', 'workouts', 'sleep', 'finances', 'counters']);
  });

  it('leaves the order alone with nothing named', () => {
    expect(mods(chooserOrder(items))).toEqual(mods(items));
  });

  it('skips a named row that is switched off', () => {
    const some = items.filter((x) => x.mod !== 'habits');
    expect(mods(chooserOrder(some, TODAY_FIRST))).toEqual(['todos', 'workouts', 'sleep', 'finances', 'counters']);
  });
});
