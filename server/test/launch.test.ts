// Fixes from the launch audit that a person would notice: a bill's date, a
// renamed category, a habit made after midnight, the same night twice.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { startServer, Client, type Server } from './harness';
import { nextDue } from '../src/due';

let server: Server;
let db: pg.Pool;
before(async () => {
  server = await startServer();
  db = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
});
after(async () => {
  server?.stop();
  await db?.end();
});

const DAY = 86_400_000;
const user = (name?: string) => new Client(server.base).signup(name);
const iso = (d: Date | number | null) => new Date(d!).toISOString().slice(0, 10);

/** The dates a bill falls on, one after another. */
const run = (from: string, freq: string, dueDay: number | null, n: number) => {
  const out: string[] = [];
  let d = new Date(`${from}T10:00:00Z`);
  for (let i = 0; i < n; i++) out.push(iso((d = nextDue(d, freq, dueDay))));
  return out;
};

test('a bill due on the 31st falls on the last day of shorter months, and on the 31st again', () => {
  assert.deepEqual(run('2026-12-31', 'Monthly', 31, 5), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
  assert.deepEqual(run('2028-01-30', 'Monthly', 30, 2), ['2028-02-29', '2028-03-30']);
  // From before the day was kept: the date itself says it.
  assert.deepEqual(run('2026-11-15', 'Monthly', null, 2), ['2026-12-15', '2027-01-15']);
  assert.deepEqual(run('2028-02-29', 'Yearly', 29, 4), ['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(run('2026-12-28', 'Weekly', 28, 2), ['2027-01-04', '2027-01-11']);
  // The time of day stays.
  assert.equal(nextDue(new Date('2027-01-31T10:30:00Z'), 'Monthly', 31).toISOString(), '2027-02-28T10:30:00.000Z');
});

const bill = { name: 'Rent', cat: 'Housing', accId: null, amount: 4000, freq: 'Monthly', income: false };

test('a bill’s date can be picked, moved, and is left alone by any other edit', async () => {
  const c = await user();
  const first = Date.now() + 5 * DAY;
  await c.call('/api/recurring', 'POST', { ...bill, nextTs: first });
  const r = c.state.recurring[0];
  assert.equal(r.nextTs, first);
  assert.equal(r.dueDay, new Date(first).getUTCDate());

  await c.call(`/api/recurring/${r.id}`, 'PATCH', { ...bill, amount: 4500 });
  assert.equal(c.state.recurring[0].nextTs, first);
  assert.equal(c.state.recurring[0].dueDay, r.dueDay);
  assert.equal(c.state.recurring[0].amount, 4500);

  const moved = Date.now() + 9 * DAY;
  await c.call(`/api/recurring/${r.id}`, 'PATCH', { ...bill, nextTs: moved });
  assert.equal(c.state.recurring[0].nextTs, moved);
  assert.equal(c.state.recurring[0].dueDay, new Date(moved).getUTCDate());

  // Ten years ago would write years of rent into the ledger.
  await assert.rejects(c.call(`/api/recurring/${r.id}`, 'PATCH', { ...bill, nextTs: Date.now() - 3650 * DAY }), /400.*Pick a date/);
  await assert.rejects(c.call('/api/recurring', 'POST', { ...bill, nextTs: 'soon' }), /400.*Pick a date/);
  // One made without a date still gets one, as from older versions of the app.
  await c.call('/api/recurring', 'POST', { ...bill, name: 'Gym' });
  assert.ok(c.state.recurring.find((x) => x.name === 'Gym')!.nextTs! > Date.now());
});

test('a due bill is written once and moves on to the day it aims for', async () => {
  const c = await user();
  await c.call('/api/recurring', 'POST', { ...bill, nextTs: Date.now() + DAY });
  const id = c.state.recurring[0].id;
  // As if February had just been: standing on the 28th, aiming for the 31st.
  const now = new Date();
  const due = new Date(now.getTime() - 2 * DAY);
  await db.query('UPDATE recurring SET next_ts = $1, due_day = 31 WHERE id = $2', [due, id]);
  const other = await startServer(); // runs what's due as it starts
  try {
    for (let i = 0; i < 40 && c.state.txns.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 100));
      await c.call('/api/state');
    }
    assert.equal(c.state.txns.length, 1);
    assert.equal(c.state.txns[0].amount, -4000);
    const next = new Date(c.state.recurring[0].nextTs!);
    const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    assert.equal(next.getUTCDate(), Math.min(31, last), 'the 31st, or the last day there is');
    assert.equal(c.state.recurring[0].dueDay, 31);
  } finally {
    other.stop();
  }
});

test('renaming a category takes its entries, budget and bills along', async () => {
  const c = await user();
  const cash = c.account('Cash').id;
  await c.call('/api/accounts', 'POST', { name: 'Bank', type: 'Bank', color: 'blue', opening: 0 });
  await c.call('/api/txns', 'POST', { name: 'Lunch', cat: 'Food', amount: 120, accId: cash });
  await c.call('/api/txns', 'POST', { name: 'Bus', cat: 'Transport', amount: 10, accId: cash });
  await c.call('/api/txns', 'POST', { name: 'Move', cat: 'Food', amount: 50, accId: cash, toAccId: c.account('Bank').id });
  await c.call('/api/budgets', 'POST', { cat: 'Food', limit: 3000 });
  await c.call('/api/recurring', 'POST', { ...bill, name: 'Meal box', cat: 'Food' });
  const food = c.state.fcats.find((f) => f.name === 'Food')!;
  await c.call(`/api/fcats/${food.id}`, 'PATCH', { name: 'Eating', icon: food.icon, color: food.color, kind: 'expense' });
  const cat = (n: string) => c.state.txns.find((x) => x.name === n)!.cat;
  assert.equal(cat('Lunch'), 'Eating');
  assert.equal(cat('Bus'), 'Transport');
  assert.equal(cat('Move'), 'Transfer');
  assert.equal(c.state.budgets[0].cat, 'Eating');
  assert.equal(c.state.recurring[0].cat, 'Eating');

  // Two with one name would be one category in every total.
  await assert.rejects(c.call(`/api/fcats/${food.id}`, 'PATCH', { name: 'transport', icon: 'food', kind: 'expense' }), /400.*already have a category/);
  await assert.rejects(c.call('/api/fcats', 'POST', { name: 'Transport', kind: 'expense' }), /400.*already have a category/);
  // A new icon alone changes nothing else.
  await c.call(`/api/fcats/${food.id}`, 'PATCH', { name: 'Eating', icon: 'coffee', kind: 'expense' });
  assert.equal(c.state.fcats.find((f) => f.id === food.id)!.icon, 'coffee');
});

test('one name for spending and for income: only the renamed one’s entries follow', async () => {
  const c = await user();
  const cash = c.account('Cash').id;
  await c.call('/api/fcats', 'POST', { name: 'Other', kind: 'expense' });
  await c.call('/api/txns', 'POST', { name: 'Out', cat: 'Other', amount: 5, accId: cash });
  await c.call('/api/txns', 'POST', { name: 'In', cat: 'Other', amount: 7, income: true, accId: cash });
  await c.call('/api/budgets', 'POST', { cat: 'Other', limit: 100 });
  const income = c.state.fcats.find((f) => f.name === 'Other' && f.kind === 'income')!;
  await c.call(`/api/fcats/${income.id}`, 'PATCH', { name: 'Side money', kind: 'income' });
  assert.equal(c.state.txns.find((x) => x.name === 'In')!.cat, 'Side money');
  assert.equal(c.state.txns.find((x) => x.name === 'Out')!.cat, 'Other');
  assert.equal(c.state.budgets[0].cat, 'Other');
});

test('a habit starts on the day it is where the person is', async () => {
  const tomorrow = iso(Date.now() + DAY);
  const c = new Client(server.base);
  c.extra = { 'x-orpit-day': tomorrow }; // past midnight, east of the server
  await c.signup();
  assert.ok(c.state.habits.every((h) => h.since === tomorrow), 'the ones an account starts with');
  await c.call('/api/habits', 'POST', { name: 'Stretch' });
  assert.equal(c.state.habits.find((h) => h.name === 'Stretch')!.since, tomorrow);
  // A clock that's years out, or nothing at all: the server's own day.
  for (const day of ['2019-01-01', 'today', '']) {
    c.extra = { 'x-orpit-day': day };
    await c.call('/api/habits', 'POST', { name: `Day ${day}` });
    assert.equal(c.state.habits.find((h) => h.name === `Day ${day}`.trim())!.since, iso(Date.now()));
  }
});

test('logging the same night again puts it right instead of adding it twice', async () => {
  const c = await user();
  const wake = Date.parse(`${iso(Date.now() - DAY)}T07:00:00Z`);
  await c.call('/api/nights', 'POST', { hours: 7, quality: 6, bedH: 0, wakeH: 7, note: 'Woke twice', ts: wake });
  await c.call('/api/nights', 'POST', { hours: 8, quality: 8, bedH: 23, wakeH: 7.5, ts: wake + 30 * 60_000 });
  assert.equal(c.state.nights.length, 1);
  assert.equal(c.state.nights[0].hours, 8);
  assert.equal(c.state.nights[0].note, 'Woke twice', 'a note isn’t lost to a form left blank');
  assert.equal(c.state.nights[0].ts, wake + 30 * 60_000);
  // An afternoon nap, and the night before, are their own.
  await c.call('/api/nights', 'POST', { hours: 1, quality: 7, bedH: 15, wakeH: 16, ts: wake + 9 * 3_600_000 });
  await c.call('/api/nights', 'POST', { hours: 7, quality: 7, bedH: 0, wakeH: 7, ts: wake - DAY });
  assert.equal(c.state.nights.length, 3);
});

test('the support page works with no account, and its messages are kept', async () => {
  const page = await (await fetch(`${server.base}/support`)).text();
  assert.match(page, /action="\/support\/send"/);
  assert.match(await (await fetch(`${server.base}/support?lang=ar`)).text(), /dir="rtl"/);
  const send = (body: Record<string, string>) => fetch(`${server.base}/support/send`, { method: 'POST', body: new URLSearchParams(body) });
  const email = `s${Date.now()}@test.dev`;
  const sent = async () => (await db.query('SELECT message, kind, user_id FROM feedback WHERE email = $1', [email])).rows;
  assert.equal((await send({ email, message: 'I can’t sign in' })).status, 200);
  assert.deepEqual(await sent(), [{ message: 'I can’t sign in', kind: 'support', user_id: null }]);
  assert.equal((await send({ email, message: '  ' })).status, 400);
  assert.equal((await send({ email: 'nope', message: 'Hello' })).status, 400);
  // Filled in by a script, never by a person.
  await send({ email, message: 'Buy now', website: 'https://spam.example' });
  assert.equal((await sent()).length, 1);
});
