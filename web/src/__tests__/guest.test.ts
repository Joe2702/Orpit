import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// A minimal localStorage so the modules under test run unmodified in node.
const mem: Record<string, string> = {};
let full = false;
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => {
    if (full) throw new Error('QuotaExceededError');
    mem[k] = v;
  },
  removeItem: (k: string) => void delete mem[k],
};

import { api, clearToken, setToken } from '../api';
import {
  AccountNeededError,
  GuestError,
  endGuest,
  freshGuestState,
  guestMode,
  guestOwner,
  handleGuest,
  isGuest,
  parkGuest,
  readGuestState,
  startGuest,
} from '../lib/guest';
import { BACKUP_VERSION } from '../lib/guestImport';
import { dayKey } from '../lib/format';
import type { AppState } from '../types';

// Orpit before signing up (lib/guest.ts): the phone answers what the server
// would, keeps it, and turns away only what needs an account.

const fetchSpy = vi.fn(async () => new Response(JSON.stringify({ token: 't', state: freshGuestState() }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
globalThis.fetch = fetchSpy as any;

beforeEach(() => {
  endGuest();
  for (const k of Object.keys(mem)) delete mem[k];
  full = false;
  fetchSpy.mockClear();
});

const NOW = Date.UTC(2026, 11, 11, 10);

describe('starting without an account', () => {
  it('starts like a new account does on the server', () => {
    const s = startGuest(NOW);
    expect(isGuest()).toBe(true);
    expect(s.profile.introDone).toBe(false);
    expect(s.habits.find((h) => h.locked)?.name).toBe('Daily Check-In');
    expect(s.habits.find((h) => h.auto === 'steps')?.goal).toBe(8000);
    expect(s.accounts.map((a) => a.name)).toEqual(['Cash']);
    expect(s.txns).toEqual([]);
    // Every habit, workout type and money category the server seeds is here too.
    const seed = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../server/src/seed.ts'), 'utf8');
    for (const name of [...s.habits.map((h) => h.name), ...s.wCats.map((c) => c.name), ...s.fcats.map((f) => f.name)]) expect(seed).toContain(`'${name}'`);
  });

  it('picks up a copy left from before instead of starting over', () => {
    startGuest(NOW);
    handleGuest(readGuestState()!, 'GET', '/state', {}, NOW);
    const before = readGuestState()!;
    parkGuest('A@b.co');
    expect(guestMode()).toBe('pending');
    expect(guestOwner()).toBe('a@b.co');
    expect(startGuest(NOW).habits.length).toBe(before.habits.length);
    expect(guestMode()).toBe('on');
    // Back on the phone, it's no longer waiting for that account.
    expect(guestOwner()).toBe(null);
  });

  it('never hands out a deleted entry’s id again', async () => {
    startGuest(NOW);
    let s: AppState = await api.addCounter({ name: 'Water', unit: 'cups', color: 'blue', icon: 'drop', step: 1 } as any);
    const first = s.counters[0].id;
    s = await api.deleteCounter(first);
    s = await api.addCounter({ name: 'Coffee', unit: 'cups', color: 'coral', icon: 'cup', step: 1 } as any);
    expect(s.counters[0].id).not.toBe(first);
  });
});

describe('every core area works on the phone alone', () => {
  it('habits, workouts, sleep, money, to-do, counters and settings, with no request sent', async () => {
    startGuest(NOW);
    let s: AppState = await api.addHabit({ name: 'Stretch', color: 'teal', target: 'Daily', days: '1111111' } as any);
    const stretch = s.habits.find((h) => h.name === 'Stretch')!;
    s = await api.toggleHabit(stretch.id, '2026-12-11');
    expect(s.checkins).toContainEqual({ habitId: stretch.id, day: '2026-12-11' });
    // Set, not flipped (the iPhone's widgets and Siri): sending it again changes nothing.
    s = await api.setHabit(stretch.id, '2026-12-11', true);
    expect(s.checkins.filter((c) => c.habitId === stretch.id)).toEqual([{ habitId: stretch.id, day: '2026-12-11' }]);
    s = await api.setHabit(stretch.id, '2026-12-12', false);
    expect(s.checkins.filter((c) => c.habitId === stretch.id)).toHaveLength(1);

    s = await api.addWorkout({ catId: s.wCats[0].id, dur: 40, dist: null, kcal: null, intensity: 'Hard', note: null, sets: [{ ex: 'Bench', reps: 5, weight: 80 }] } as any);
    expect(s.workouts[0]).toMatchObject({ dur: 40, sets: [{ ex: 'Bench', reps: 5, weight: 80 }] });

    s = await api.addNight({ hours: 7.5, quality: 8, bedH: 23, wakeH: 6.5 });
    expect(s.nights[0]).toMatchObject({ hours: 7.5, quality: 8 });

    const cash = s.accounts[0].id;
    s = await api.addAccount({ name: 'Bank', type: 'Bank', color: 'blue', opening: 1000 });
    const bank = s.accounts.find((a) => a.name === 'Bank')!.id;
    s = await api.addTxn({ name: 'Lunch', cat: 'Food', amount: 120, accId: cash } as any);
    s = await api.addTxn({ name: 'ATM', amount: 300, accId: bank, toAccId: cash } as any);
    expect(s.txns.find((x) => x.name === 'Lunch')).toMatchObject({ amount: -120, income: false });
    expect(s.txns.find((x) => x.name === 'ATM')).toMatchObject({ cat: 'Transfer', toAccId: cash });

    s = await api.addTodoList({ name: 'Errands', color: 'teal', icon: 'check' });
    const list = s.todoLists[0].id;
    s = await api.addTodo({ listId: list, title: 'Post office', due: '2026-12-12' });
    s = await api.setTodoDone(s.todos[0].id, true);
    expect(s.todos[0].doneTs).not.toBeNull();

    s = await api.addCounter({ name: 'Coffee', unit: 'cups', color: 'coral', icon: 'tally', step: 1 });
    s = await api.logCounter(s.counters[0].id, 1, NOW);
    expect(s.countLogs).toHaveLength(1);
    s = await api.addMilestone({ name: 'No smoking', since: '2026-01-01', color: 'teal', icon: 'star' });
    expect(s.milestones).toHaveLength(1);

    // Look, haptics, reminders, text size and the intro's module picker.
    s = await api.updateMe({ theme: 'light', skin: 'paper', haptics: false, reminders: true, reminderTime: '07:30', textScale: 1.2, modules: ['habits', 'finances'], introDone: true });
    expect(s.profile).toMatchObject({ theme: 'light', skin: 'paper', haptics: false, reminderTime: '07:30', textScale: 1.2, modules: ['habits', 'finances'], introDone: true });

    // Health Connect's steps tick the Steps habit, as on the server.
    const today = dayKey(Date.now());
    s = await api.syncSteps([{ day: today, count: 9000 }]);
    const steps = s.habits.find((h) => h.auto === 'steps')!;
    expect(s.checkins).toContainEqual({ habitId: steps.id, day: today });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps everything across a restart', async () => {
    startGuest(NOW);
    await api.addNight({ hours: 6, quality: 6, bedH: null, wakeH: null });
    vi.resetModules();
    const again = await import('../lib/guest');
    expect(again.isGuest()).toBe(true);
    expect(again.bootGuest(NOW).nights).toHaveLength(1);
  });

  it('starts at the smallest text size', () => {
    expect(freshGuestState(NOW).profile.textScale).toBe(0.9);
  });

  it('a copy saved by an older Orpit still opens, with new lists empty', () => {
    const old = freshGuestState(NOW) as any;
    delete old.todos;
    delete old.profile.textScale;
    mem.orbit_guest = 'on';
    mem.orbit_guest_state = JSON.stringify(old);
    const s = readGuestState()!;
    expect(s.todos).toEqual([]);
    expect(s.profile.textScale).toBe(1);
    expect(s.habits.length).toBe(old.habits.length);
  });

  it('answers a bad request the way the server would, and changes nothing', async () => {
    startGuest(NOW);
    await expect(api.addHabit({ name: '  ', color: 'teal', target: 'Daily', days: '1111111' } as any)).rejects.toBeInstanceOf(GuestError);
    const locked = readGuestState()!.habits.find((h) => h.locked)!;
    await expect(api.deleteHabit(locked.id)).rejects.toThrow('permanent');
    expect(readGuestState()!.habits.some((h) => h.locked)).toBe(true);
  });

  it('says so when the phone is out of space, rather than pretending it saved', async () => {
    startGuest(NOW);
    full = true;
    await expect(api.addNight({ hours: 7, quality: 7, bedH: null, wakeH: null })).rejects.toBeInstanceOf(GuestError);
    full = false;
    expect(readGuestState()!.nights).toHaveLength(0);
  });

  it('posts bills that fell due while Orpit was closed', () => {
    const db = freshGuestState(NOW);
    handleGuest(db, 'POST', '/recurring', { name: 'Gym', cat: 'Health', accId: db.accounts[0].id, amount: 500, freq: 'Monthly', nextTs: NOW - 86_400_000 }, NOW);
    expect(db.txns).toHaveLength(1);
    expect(db.txns[0]).toMatchObject({ name: 'Gym', amount: -500, recurringId: db.recurring[0].id });
    expect(db.recurring[0].nextTs).toBeGreaterThan(NOW);
  });

  it('exports in the server’s backup format', async () => {
    startGuest(NOW);
    const file = (await api.exportAll()) as { version: number };
    expect(file.version).toBe(BACKUP_VERSION);
  });
});

describe('what needs an account', () => {
  it('offers one instead of failing: the partner, feedback, bank messages, receipts, web push', async () => {
    startGuest(NOW);
    for (const call of [
      () => api.partner(),
      () => api.sendFeedback('idea', 'hi'),
      () => api.importSms([]),
      () => api.txnPhoto('1'),
      () => api.pushTest(),
      () => api.changePassword('a', 'b'),
    ]) {
      await expect(call()).rejects.toBeInstanceOf(AccountNeededError);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('signing in still goes to the server', async () => {
    startGuest(NOW);
    await api.login('a@b.co', 'long-enough');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('once signed in, requests go to the server and the copy waits', async () => {
    startGuest(NOW);
    await api.addNight({ hours: 7, quality: 7, bedH: null, wakeH: null });
    parkGuest('a@b.co');
    expect(isGuest()).toBe(false);
    await api.getState();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(readGuestState()!.nights).toHaveLength(1);
    endGuest();
    expect(guestMode()).toBe(null);
    expect(guestOwner()).toBe(null);
    expect(readGuestState()).toBe(null);
  });

  it('a signed-in request goes to the server even if the mode was never switched', async () => {
    startGuest(NOW);
    setToken('t');
    try {
      await api.getState();
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      clearToken();
    }
  });
});
