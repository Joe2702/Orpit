import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { foundItems, quickItems } from '../lib/phone';
import { enabled, onFocus, setFocus } from '../lib/modules';
import { sectionOf } from '../lib/nav';
import { parseTarget } from '../lib/shortcuts';
import { useEntryActions } from '../lib/entryActions';
import { api } from '../api';
import type { AppState, Night, Txn, Workout } from '../types';

// Orpit on the iPhone around the app: holding its icon, the phone's search,
// Focus, the links they all open it with, and Undo after a held item's Delete.

const calls = vi.hoisted(() => ({ toast: [] as [string, (() => void) | undefined][], next: null as unknown }));
vi.mock('../store', () => ({
  useStore: () => ({
    haptic: () => {},
    showToast: (text: string, undo?: () => void) => calls.toast.push([text, undo]),
    mutate: async (fn: () => Promise<unknown>) => fn(),
    mutateOpt: async (change: (s: unknown) => unknown, fn: () => Promise<unknown>) => {
      calls.next = change;
      return fn();
    },
  }),
}));

const NOW = new Date(2026, 11, 24, 9).getTime();
const txn = (id: string, more: Partial<Txn> = {}): Txn => ({ id, name: `Shop ${id}`, cat: 'Groceries', amount: -50, income: false, accId: 'cash', toAccId: null, adjust: false, note: null, ts: NOW, ...more }) as Txn;
const state = (over: Partial<AppState> = {}) =>
  ({
    profile: { modules: null, currency: 'EGP' },
    habits: [
      { id: 'h1', name: 'Stretch', days: '1111111', why: 'My back', archived: false },
      { id: 'h2', name: 'Old one', days: '1111111', archived: true },
    ],
    todoLists: [{ id: 'uni', name: 'Uni', color: 'blue', icon: 'check' }],
    todos: [
      { id: 't1', listId: 'uni', title: 'Lab report', note: 'Section 3', due: '2026-12-24', doneTs: null, sort: 0, ts: 0 },
      { id: 't2', listId: 'uni', title: 'Handed in', note: null, due: null, doneTs: NOW, sort: 0, ts: 0 },
    ],
    pages: [
      { day: '2026-12-19', preview: 'A long walk by the Nile', ts: NOW },
      { day: '2026-12-20', preview: '', ts: NOW },
    ],
    txns: [txn('old', { ts: NOW - 1000 }), txn('new', { ts: NOW, note: 'two bags' })],
    ...over,
  }) as unknown as AppState;
const only = (...modules: string[]) => state({ profile: { modules, currency: 'EGP' } as unknown as AppState['profile'] });

afterEach(() => setFocus([]));

describe('holding the icon', () => {
  it('offers four things, of what they track', () => {
    expect(quickItems(state()).map((q) => q.link)).toEqual(['orbit://log/expense', 'orbit://start/workout', 'orbit://log/sleep', 'orbit://log/todo']);
    expect(quickItems(only('sleep')).map((q) => q.link)).toEqual(['orbit://log/sleep', 'orbit://log/note']);
  });
  it('only offers links the app follows', () => {
    for (const q of [...quickItems(state()), ...quickItems(only())]) expect(parseTarget(q.link), q.link).not.toBeNull();
  });
});

describe('the phone’s search', () => {
  it('finds habits, open tasks, written pages and payments, newest first', () => {
    const f = foundItems(state());
    expect(f.habit.map((x) => x.title)).toEqual(['Stretch']);
    expect(f.habit[0].words).toEqual(['My back']);
    expect(f.todo.map((x) => x.title)).toEqual(['Lab report']);
    expect(f.todo[0].text).toMatch(/^Uni · .*24.* · Section 3$/);
    expect(f.note.map((x) => x.text)).toEqual(['A long walk by the Nile']);
    expect(f.txn.map((x) => x.title)).toEqual(['Shop new', 'Shop old']);
  });
  it('leads back to the very thing found, whatever its id', () => {
    const f = foundItems(state({ txns: [txn('a/b ?#é')] }));
    expect(parseTarget(f.txn[0].link)).toEqual({ kind: 'item', what: 'txn', id: 'a/b ?#é' });
    expect(parseTarget(f.note[0].link)).toEqual({ kind: 'item', what: 'note', id: '2026-12-19' });
  });
  it('finds nothing of a section that’s off, or hidden by a Focus', () => {
    expect(foundItems(only('habits')).txn).toEqual([]);
    setFocus(['finances', 'habits']);
    const f = foundItems(state());
    expect([f.txn, f.habit, f.todo.length]).toEqual([[], [], 1]);
    expect(quickItems(state()).map((q) => q.link)).not.toContain('orbit://log/expense');
  });
});

describe('links', () => {
  it.each([
    ['orbit://start/workout', { kind: 'start' }],
    ['orbit://open/live', { kind: 'screen', screen: 'wlive' }],
    ['orbit://log/todo', { kind: 'log', action: 'todo' }],
    ['orbit://log/note', { kind: 'log', action: 'note' }],
    ['orbit://item/habit/h1', { kind: 'item', what: 'habit', id: 'h1' }],
  ])('%s', (url, target) => expect(parseTarget(url)).toEqual(target));
  it.each(['orbit://item/habit/', 'orbit://item/secret/1', 'orbit://item/txn/%E0%A4%A', 'https://log/todo', 'orbit://start/nothing'])('goes nowhere with %s', (url) => expect(parseTarget(url)).toBeNull());
});

describe('Focus', () => {
  it('hides a section while it’s on, and says so once', () => {
    let told = 0;
    const stop = onFocus(() => told++);
    setFocus(['finances']);
    setFocus(['finances']);
    expect([enabled(state(), 'finances'), enabled(state(), 'habits'), told]).toEqual([false, true, 1]);
    setFocus([]);
    expect([enabled(state(), 'finances'), told]).toEqual([true, 2]);
    stop();
  });
  it('knows which section a page belongs to, and leaves alone what’s being filled in', () => {
    expect(['finances', 'ftxns', 'workouts', 'whistory', 'sleep', 'todolist'].map(sectionOf)).toEqual(['finances', 'finances', 'workouts', 'workouts', 'sleep', 'todos']);
    expect(['home', 'you', 'analytics', 'wlive', 'wlog', 'faddtx'].map(sectionOf)).toEqual([null, null, null, null, null, null]);
  });
});

describe('Delete, and Undo', () => {
  beforeEach(() => {
    calls.toast = [];
    vi.restoreAllMocks();
  });
  it('puts a payment back as it was', async () => {
    const x = txn('p1', { note: 'two bags', photo: false } as Partial<Txn>);
    vi.spyOn(api, 'deleteTxn').mockResolvedValue({} as never);
    const add = vi.spyOn(api, 'addTxn').mockResolvedValue({} as never);
    useEntryActions().remove('txn', x);
    await vi.waitFor(() => expect(calls.toast).toHaveLength(1));
    expect((calls.next as (s: AppState) => AppState)(state({ txns: [x, txn('p2')] })).txns.map((y) => y.id)).toEqual(['p2']);
    calls.toast[0][1]!();
    await vi.waitFor(() => expect(add).toHaveBeenCalledOnce());
    expect(add.mock.calls[0][0]).toMatchObject({ name: 'Shop p1', cat: 'Groceries', amount: 50, income: false, accId: 'cash', toAccId: null, note: 'two bags', ts: NOW });
  });
  it('puts a workout and a night back whole, and a copy of a workout is dated now', async () => {
    const w = { id: 'w1', name: 'Push', catId: 'c', dur: 40, dist: null, kcal: null, intensity: null, note: 'good', sets: [{ ex: 'Bench', weight: 60, reps: 8 }], routineId: 'r1', ts: NOW - 5e8 } as unknown as Workout;
    const n = { id: 'n1', hours: 7, quality: 8, bedH: 23, wakeH: 6, note: null, ts: NOW - 5e8, source: 'Apple Watch', extId: 'hk:1', asleep: true, rated: false, stages: { deep: 60, rem: 90, light: 270, awake: 12, wakes: 1 } } as Night;
    const addW = vi.spyOn(api, 'addWorkout').mockResolvedValue({} as never);
    const addN = vi.spyOn(api, 'addNight').mockResolvedValue({} as never);
    const { id: _w, ...wRest } = w;
    const { id: _n, ...nRest } = n;
    useEntryActions().restore('workout', w);
    useEntryActions().restore('sleep', n);
    expect(addW).toHaveBeenCalledWith(wRest);
    expect(addN).toHaveBeenCalledWith(nRest);
    useEntryActions().duplicate('workout', w);
    expect((addW.mock.calls[1][0] as Workout).ts).toBeGreaterThan(Date.now() - 5000);
  });
});

// The iPhone's side of it, which no test here can run: what must stay true in it.
describe('the iPhone project', () => {
  const read = (p: string) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  it('never lets a sheet’s window answer to Capacitor, which drops every listener when one loads', () => {
    const swift = read('../../ios/App/App/Plugins/OrbitSheet.swift');
    expect(swift).toMatch(/navigationDelegate = links\b/);
    expect(swift.match(/navigationDelegate = /g)).toHaveLength(1);
    expect(read('../../ios/App/App/OrpitViewController.swift')).not.toMatch(/navigationDelegate/);
  });
  it('is built with the watch app in it, by the script that makes the project', () => {
    const project = read('../../ios/App/App.xcodeproj/project.pbxproj');
    for (const name of ['OrpitWatchApp.swift', 'WatchPages.swift', 'WatchLink.swift', 'WorkoutActivity.swift', 'OrpitControls.swift', 'FocusFilter.swift', 'OrbitMenu.swift', 'OrbitPhone.swift', 'OrbitLive.swift'])
      expect(project, name).toContain(`/* ${name} in Sources */`);
    expect(project).toContain('Embed Watch Content');
    expect(read('../../ios/scripts/setup-ios.mjs')).toContain('OrpitWatch');
  });
});
