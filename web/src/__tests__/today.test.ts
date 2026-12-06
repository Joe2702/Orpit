import { describe, it, expect } from 'vitest';
import { briefWaiting, habitsDueToday, lastNight, tasksForToday, todayTiles, topNudges } from '../lib/today';
import type { AppState, Night, Todo } from '../types';

// The Today tab: habits due today, then late and due tasks, then the Safe to
// spend and last-night tiles, with at most two nudges above.

// Thursday 3 December 2026, 9 a.m.
const NOW = new Date(2026, 11, 3, 9).getTime();
const todo = (id: string, due: string | null, extra: Partial<Todo> = {}): Todo => ({ id, listId: 'uni', title: id, note: null, due, doneTs: null, sort: 0, ts: 0, ...extra });
const night = (id: string, at: Date, hours = 7.5): Night => ({ id, hours, quality: 7, bedH: 23, wakeH: 7, note: null, ts: at.getTime() });
const state = (over: Partial<AppState> = {}) =>
  ({
    profile: { modules: null },
    todoLists: [{ id: 'uni', name: 'Uni', color: 'blue', icon: 'check' }],
    todos: [],
    nights: [],
    checkins: [],
    txns: [],
    workouts: [],
    assistantBrief: null,
    ...over,
  }) as unknown as AppState;

describe('habits due today', () => {
  it('keeps only habits planned for today’s weekday and not paused', () => {
    const habits = [
      { id: 'every', days: '1111111', paused: false },
      { id: 'weekends', days: '1000001', paused: false },
      { id: 'thursdays', days: '0000100', paused: false },
      { id: 'paused', days: '1111111', paused: true },
      { id: 'no-mask', days: '', paused: false },
    ];
    expect(habitsDueToday(habits, NOW).map((h) => h.id)).toEqual(['every', 'thursdays', 'no-mask']);
  });
});

describe('late and due tasks', () => {
  it('lists late tasks first, then today’s, cut to three, and counts the rest', () => {
    const s = state({
      todos: [
        todo('today-1', '2026-12-03'),
        todo('late', '2026-12-01'),
        todo('today-2', '2026-12-03'),
        todo('today-3', '2026-12-03'),
        todo('tomorrow', '2026-12-04'),
        todo('undated', null),
        todo('done', '2026-12-02', { doneTs: NOW - 1000 }),
      ],
    });
    const r = tasksForToday(s, NOW);
    expect(r.shown.map((x) => x.id)).toEqual(['late', 'today-1', 'today-2']);
    expect(r.more).toBe(1);
  });

  it('is empty, with nothing more, when nothing is due', () => {
    expect(tasksForToday(state({ todos: [todo('later', '2026-12-09')] }), NOW)).toEqual({ shown: [], more: 0 });
  });
});

describe('the tiles', () => {
  it('shows Safe to spend and Sleep while both areas are on, and only the ones that are', () => {
    expect(todayTiles(state())).toEqual(['safe', 'sleep']);
    expect(todayTiles(state({ profile: { modules: ['habits', 'sleep'] } } as never))).toEqual(['sleep']);
    expect(todayTiles(state({ profile: { modules: ['finances'] } } as never))).toEqual(['safe']);
    expect(todayTiles(state({ profile: { modules: ['habits', 'todos'] } } as never))).toEqual([]);
  });

  it('reads last night as the night that ended this morning', () => {
    const s = state({ nights: [night('before', new Date(2026, 11, 2, 7)), night('this-morning', new Date(2026, 11, 3, 6, 45))] });
    expect(lastNight(s, NOW)?.id).toBe('this-morning');
    expect(lastNight(state({ nights: [night('before', new Date(2026, 11, 2, 7))] }), NOW)).toBeNull();
  });

  it('keeps the night, not a long afternoon nap that ended later', () => {
    const s = state({ nights: [night('night', new Date(2026, 11, 3, 6, 45), 7), night('nap', new Date(2026, 11, 3, 16), 3)] });
    expect(lastNight(s, new Date(2026, 11, 3, 18).getTime())?.id).toBe('night');
    // Even a nap longer than a short night.
    const sick = state({ nights: [night('night', new Date(2026, 11, 3, 6, 30), 4), night('nap', new Date(2026, 11, 3, 16), 4.5)] });
    expect(lastNight(sick, new Date(2026, 11, 3, 18).getTime())?.id).toBe('night');
  });
});

describe('the brief in the header', () => {
  const off = { on: false, time: '08:00' };

  it('shows only while a brief that came in today is unread', () => {
    const today = { title: 'Brief', sections: [], ts: new Date(2026, 11, 3, 7).getTime() };
    const yesterday = { ...today, ts: new Date(2026, 11, 2, 7).getTime() };
    expect(briefWaiting(state({ assistantBrief: today }), off, NOW)).toBe(true);
    expect(briefWaiting(state({ assistantBrief: yesterday }), off, NOW)).toBe(false);
    expect(briefWaiting(state(), off, NOW)).toBe(false);
  });

  it('shows Orpit’s own brief in its morning window, once there’s something to say', () => {
    const on = { on: true, time: '08:00' };
    const logged = state({ checkins: [{ habitId: 'h', day: '2026-12-02' }] } as never);
    expect(briefWaiting(logged, on, NOW)).toBe(true);
    expect(briefWaiting(logged, on, new Date(2026, 11, 3, 16).getTime())).toBe(false);
    expect(briefWaiting(state(), on, NOW)).toBe(false);
  });
});

describe('nudges', () => {
  it('keeps the two most urgent that apply, in order', () => {
    expect(topNudges(['habit', null, 'review', 'reminder'])).toEqual(['habit', 'review']);
    expect(topNudges([false, undefined, 'reminder'])).toEqual(['reminder']);
    expect(topNudges([])).toEqual([]);
  });
});
