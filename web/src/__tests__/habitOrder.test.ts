import { describe, it, expect } from 'vitest';
import { isPinned, pinnedFirst } from '../lib/habitOrder';
import { byTime, groupByTime } from '../lib/sections';
import { freshGuestState, handleGuest } from '../lib/guest';
import { deriveHabits } from '../lib/derive';
import type { AppState, Habit } from '../types';

// Daily Check-In, then Steps, hold the top of every list of habits.

const h = (id: string, over: Partial<Habit> = {}) => ({ id, name: id, locked: false, auto: null, slot: null, days: '1111111', ...over }) as Habit;
const list = [h('read'), h('steps', { auto: 'steps' }), h('sleep', { auto: 'sleep' }), h('daily', { locked: true }), h('run')];
const ids = (x: { id: string }[]) => x.map((y) => y.id);

describe('Habits with places of their own', () => {
  it('come first, and the rest stay as arranged', () => {
    expect(ids(pinnedFirst(list))).toEqual(['daily', 'steps', 'read', 'sleep', 'run']);
    expect(list.filter(isPinned).length).toBe(2);
    expect(ids(list)[0]).toBe('read');
  });
  it('stay together with times of day in use', () => {
    const timed = [h('walk', { slot: 'wake' }), ...list.map((x) => (x.id === 'steps' ? { ...x, slot: 'evening' } : x))];
    expect(ids(byTime(timed, null))).toEqual(['daily', 'steps', 'walk', 'read', 'sleep', 'run']);
    const all = groupByTime(pinnedFirst(timed), null).find((g) => !g.section)!;
    expect(ids(all.items).slice(0, 2)).toEqual(['daily', 'steps']);
  });
  it('can’t be moved, whatever order is asked for', () => {
    const db = freshGuestState() as Parameters<typeof handleGuest>[0];
    const before = ids(db.habits);
    const after = handleGuest(db, 'PATCH', '/habits/order', { ids: [...before].reverse() }) as AppState;
    const [daily, steps, ...rest] = after.habits;
    expect([daily.locked, steps.auto]).toEqual([true, 'steps']);
    expect(ids(rest)).toEqual(before.slice(2).reverse());
  });
  it('and Steps goes back there when it’s added again', () => {
    const db = freshGuestState() as Parameters<typeof handleGuest>[0];
    const id = db.habits.find((x) => x.auto === 'steps')!.id;
    handleGuest(db, 'DELETE', `/habits/${id}`, {});
    const s = handleGuest(db, 'POST', '/habits', { auto: 'steps' }) as AppState;
    expect(s.habits[1].auto).toBe('steps');
    expect(deriveHabits({ ...s, habits: [...s.habits].reverse() } as AppState, 'Week').habits[1].auto).toBe('steps');
  });
});
