// What someone logged before signing up, sent the way the phone sends it
// (web/src/lib/guestImport.ts toBackup) to the server's own import: every
// entry lands, nothing twice, and nothing already in the account changes.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';
import { toBackup } from '../../web/src/lib/guestImport';
import type { AppState, Habit } from '../../web/src/types';

let srv: Server;
before(async () => {
  srv = await startServer();
});
after(() => srv?.stop());

const NOW = Date.UTC(2026, 11, 10, 9);
const DAY = 86_400_000;
const habit = (id: string, name: string, extra: Partial<Habit> = {}): Habit => ({
  id, name, color: 'teal', target: 'Daily', locked: false, days: '1111111', paused: false, archived: false, why: null, cue: null,
  reminderTime: null, auto: null, goal: null, since: '2026-12-01', slot: null, ...extra,
});

/** A phone's copy (lib/guest.ts ids and shapes) with something in every list. */
function phone(): AppState {
  return {
    profile: {
      name: 'Guest', email: '', theme: 'dark', reminders: true, haptics: true, onboarded: true, currency: 'EGP', avatar: null, layout: null,
      reminderTime: null, reminderTz: null, claimedBadges: [], accent: 'indigo', skin: 'classic', sections: null, sectionLock: false,
      modules: null, textScale: 1, windDown: false, shareUsage: true, emailVerified: false, introDone: true, createdAt: NOW - 10 * DAY,
    },
    habits: [
      habit('1', 'Daily Check-In', { locked: true, color: 'indigo' }),
      habit('2', 'Steps', { auto: 'steps', goal: 6000, color: 'emerald' }),
      habit('3', 'Drink water'),
      habit('21', 'Stretch', { why: 'Back', reminderTime: '07:00' }),
    ],
    checkins: [
      { habitId: '1', day: '2026-12-09' },
      { habitId: '21', day: '2026-12-09' },
      { habitId: '21', day: '2026-12-10' },
    ],
    wCats: [{ id: '7', name: 'Push', color: 'coral' }, { id: '22', name: 'Climb', color: 'blue' }],
    workouts: [
      { id: '30', name: 'Bouldering', catId: '22', dur: 90, dist: null, kcal: 400, intensity: 'Hard', note: 'V4', sets: null, source: null, ts: NOW - DAY },
      { id: '31', name: 'Push', catId: '7', dur: 45, dist: null, kcal: null, intensity: null, note: null, sets: [{ ex: 'Bench', reps: 5, weight: 80 }], source: null, ts: NOW },
    ],
    nights: [{ id: '32', hours: 7.25, quality: 8, bedH: 23.5, wakeH: 6.75, note: null, source: null, ts: NOW - 3600_000 }],
    accounts: [
      { id: '11', name: 'Cash', type: 'Cash', color: 'emerald', opening: 250, smsLinks: [] },
      { id: '23', name: 'Wallet', type: 'Bank', color: 'blue', opening: 1000, smsLinks: [] },
    ],
    txns: [
      { id: '40', name: 'Lunch', cat: 'Food', amount: -120, income: false, accId: '11', toAccId: null, adjust: false, note: null, photo: false, review: false, auto: false, ts: NOW - 2 * DAY },
      { id: '41', name: 'Salary', cat: 'Salary', amount: 9000, income: true, accId: '23', toAccId: null, adjust: false, note: 'Dec', photo: false, review: false, auto: false, ts: NOW - DAY },
      { id: '42', name: 'Transfer', cat: 'Transfer', amount: -300, income: false, accId: '23', toAccId: '11', adjust: false, note: null, photo: false, review: false, auto: false, ts: NOW },
      { id: '43', name: 'Gym', cat: 'Health', amount: -500, income: false, accId: '23', toAccId: null, adjust: false, note: 'Recurring', photo: false, review: false, auto: false, recurringId: '44', ts: NOW - 5 * DAY },
    ],
    fcats: [
      { id: '12', name: 'Food', icon: 'food', color: 'coral', kind: 'expense' },
      { id: '24', name: 'Books', icon: 'book', color: 'teal', kind: 'expense' },
    ],
    budgets: [{ id: '25', cat: 'Food', limit: 3000, rollover: false }],
    goals: [{ id: '26', name: 'Bike', target: 15000, current: 2000, color: 'teal', dueTs: NOW + 90 * DAY, accId: '23' }],
    recurring: [{ id: '44', name: 'Gym', cat: 'Health', accId: '23', amount: 500, freq: 'Monthly', income: false, nextTs: NOW + 25 * DAY }],
    counters: [{ id: '27', name: 'Coffee', unit: 'cups', color: 'coral', icon: 'tally', step: 1 }],
    countLogs: [{ id: '28', counterId: '27', amount: 2, ts: NOW }],
    milestones: [],
    todoLists: [{ id: '29', name: 'Errands', color: 'indigo', icon: 'check' }],
    todos: [
      { id: '33', listId: '29', title: 'Post office', note: null, due: '2026-12-12', doneTs: null, sort: 0, ts: NOW - DAY },
      { id: '34', listId: '29', title: 'Call bank', note: 'Card', due: null, doneTs: NOW, sort: 1, ts: NOW - DAY },
    ],
    wTemplates: [{ id: '35', name: 'Quick push', catId: '7', dur: 30, intensity: null }],
    steps: [{ day: '2026-12-09', count: 7000, source: null }],
    assistantBrief: null,
    archive: { workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0, txnSum: 0, activeDays: 0, earliestTs: null, accSums: {}, windowDays: 400 },
  } as AppState;
}

type Report = { added: number; skipped: number; failed: number; state: AppState };

test('a new account takes every entry from the phone, and reads every one', async () => {
  const c = await new Client(srv.base).signup('New');
  const r = await c.call<Report>('/api/import', 'POST', { data: toBackup(phone(), NOW) });
  assert.equal(r.failed, 0, 'nothing in the file the import could not read');
  const s = r.state;
  const stretch = s.habits.find((h) => h.name === 'Stretch')!;
  assert.ok(stretch);
  assert.equal(stretch.why, 'Back');
  assert.equal(s.habits.filter((h) => h.locked).length, 1, 'the check-in habit is matched, not doubled');
  assert.equal(s.habits.find((h) => h.auto === 'steps')!.goal, 6000, 'the phone’s step goal comes along');
  assert.equal(s.checkins.filter((x) => x.habitId === stretch.id).length, 2);
  assert.equal(s.workouts.length, 2);
  assert.deepEqual(s.workouts.find((w) => w.name === 'Push')!.sets, [{ ex: 'Bench', reps: 5, weight: 80 }]);
  assert.equal(s.nights.length, 1);
  assert.equal(s.txns.length, 4);
  const wallet = s.accounts.find((a) => a.name === 'Wallet')!;
  const cash = s.accounts.find((a) => a.name === 'Cash')!;
  assert.equal(Number(cash.opening), 250, 'the empty starting Cash takes the phone’s opening balance');
  assert.equal(s.txns.find((x) => x.name === 'Transfer')!.toAccId, cash.id);
  assert.equal(s.txns.find((x) => x.name === 'Salary')!.accId, wallet.id);
  assert.equal(s.txns.find((x) => x.name === 'Gym')!.recurringId, s.recurring.find((x) => x.name === 'Gym')!.id);
  assert.equal(s.budgets.length, 1);
  assert.equal(s.goals.find((g) => g.name === 'Bike')!.accId, wallet.id);
  assert.equal(s.countLogs.length, 1);
  assert.equal(s.todos.length, 2);
  assert.ok(s.todos.find((x) => x.title === 'Call bank')!.doneTs);
  assert.equal(s.wTemplates.length, 1);
  assert.ok(s.fcats.some((f) => f.name === 'Books'));
  assert.ok((s.steps || []).some((d) => d.day === '2026-12-09' && d.count === 7000));
});

test('sending it again (a retry after a failed upload) adds nothing twice', async () => {
  const c = await new Client(srv.base).signup('Retry');
  await c.call<Report>('/api/import', 'POST', { data: toBackup(phone(), NOW) });
  const again = await c.call<Report>('/api/import', 'POST', { data: toBackup(phone(), NOW) });
  assert.equal(again.added, 0);
  assert.equal(again.failed, 0);
  assert.equal(again.state.txns.length, 4);
  assert.equal(again.state.checkins.length, 3);
});

test('an account with its own entries keeps them and gains the phone’s', async () => {
  const c = await new Client(srv.base).signup('Has data');
  const cashId = c.account('Cash').id;
  await c.call('/api/txns', 'POST', { name: 'Coffee beans', cat: 'Food', amount: 80, accId: cashId });
  await c.call('/api/accounts/' + cashId, 'PATCH', { name: 'Cash', type: 'Cash', color: 'emerald', opening: 40 });
  const r = await c.call<Report>('/api/import', 'POST', { data: toBackup(phone(), NOW) });
  assert.equal(r.failed, 0);
  assert.ok(r.state.txns.some((x) => x.name === 'Coffee beans'));
  assert.equal(r.state.txns.length, 5);
  assert.equal(Number(r.state.accounts.find((a) => a.name === 'Cash')!.opening), 40, 'a used account keeps its own opening balance');
});
