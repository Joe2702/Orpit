// Sleep: naps beside nights, a watch's night over a typed one, the goal and
// the habit that ticks itself when it's reached.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';
import { cleanSleep, cleanStages, isNap, wakeDay } from '../src/sleepRules';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

const H = 3_600_000;
const D = 24 * H;
const MIN = 60_000;
/** Two mornings ago at 07:00 UTC, so nothing here is in the future. */
const MORNING = Math.floor(Date.now() / D) * D - 2 * D + 7 * H;

interface N {
  id: string; hours: number; quality: number; bedH: number | null; wakeH: number | null; note: string | null; source: string | null; ts: number;
  nap: boolean; asleep: boolean; rated: boolean; extId: string | null;
  stages: { deep: number; awake: number; segs?: unknown[] } | null;
}
type S = { nights: N[]; habits: { id: string; name: string; auto: string | null; goal: number | null }[]; checkins: { habitId: string; day: string }[]; profile: { sleep: unknown }; imported?: unknown };
const st = (c: Client) => c.state as unknown as S;
const nights = (c: Client) => st(c).nights;
const fresh = () => new Client(server.base).signup();
const log = (c: Client, over: Record<string, unknown> = {}) => c.call('/api/nights', 'POST', { hours: 7.5, quality: 0, bedH: 23.5, wakeH: 7, ts: MORNING, ...over });
const STAGES = { deep: 80, rem: 100, light: 260, awake: 20, wakes: 2, segs: [[0, 80, 'd'], [80, 100, 'r'], [180, 20, 'a'], [200, 260, 'l']] };
const watch = (extId: string, over: Record<string, unknown> = {}) => ({ extId, source: 'Apple Watch', hours: 7.33, quality: 8, bedH: 23.6, wakeH: 7.1, ts: MORNING + 6 * MIN, asleep: true, stages: STAGES, ...over });
const bring = (c: Client, ...list: unknown[]) => c.call<S>('/api/health/import', 'POST', { nights: list, workouts: [] });

test('the rules without a database', () => {
  assert.equal(isNap(1, 15), true);
  assert.equal(isNap(3.9, 19.9), true);
  assert.equal(isNap(4, 15), false);
  assert.equal(isNap(2, 3), false);
  assert.equal(isNap(2, null), false);
  assert.deepEqual(cleanSleep({ goal: 7.5, bed: 22.75, lead: 45, morning: true }), { goal: 7.5, bed: 22.75, lead: 45, morning: true });
  assert.deepEqual(cleanSleep({ goal: 99, bed: 'x', lead: 7 }), { goal: 8, bed: null, lead: 30, morning: false });
  assert.equal(cleanSleep('eight'), null);
  assert.equal(cleanStages({ awake: 30 }), null);
  // 7:00 in Cairo (UTC+2), New York (UTC-5), Auckland (UTC+13): each its own day.
  const at = (iso: string) => Date.parse(iso);
  assert.equal(wakeDay(at('2026-12-04T05:00:00Z'), 7), '2026-12-04');
  assert.equal(wakeDay(at('2026-12-04T12:00:00Z'), 7), '2026-12-04');
  assert.equal(wakeDay(at('2026-12-03T18:00:00Z'), 7), '2026-12-04');
  assert.equal(wakeDay(at('2026-12-03T22:30:00Z'), 0.5), '2026-12-04');
  assert.equal(wakeDay(at('2026-12-04T05:07:00Z'), 7), '2026-12-04');
});

test('a nap is its own entry, beside the night and beside another nap', async () => {
  const c = await fresh();
  await log(c);
  await log(c, { hours: 1, bedH: 9.5, wakeH: 10.5, ts: MORNING + 3.5 * H });
  assert.deepEqual(nights(c).map((n) => n.nap).sort(), [false, true], 'three hours after waking, and still not the night again');
  await log(c, { hours: 0.5, bedH: 14, wakeH: 14.5, ts: MORNING + 7.5 * H });
  assert.equal(nights(c).length, 3);
  // The same nap put right.
  await log(c, { hours: 0.75, bedH: 14, wakeH: 14.75, ts: MORNING + 7.75 * H });
  assert.equal(nights(c).length, 3);
  // Said outright, against the rule.
  await log(c, { hours: 3, bedH: 13, wakeH: 16, nap: false, ts: MORNING - D });
  assert.equal(nights(c).find((n) => n.hours === 3)!.nap, false);
});

test('what can’t be a night is refused', async () => {
  const c = await fresh();
  await assert.rejects(log(c, { ts: Date.now() + 3 * H }), /hasn’t ended/);
  await assert.rejects(log(c, { hours: 0 }), /400/);
  await assert.rejects(log(c, { hours: 30 }), /400/);
  await assert.rejects(log(c, { quality: 40 }), /400/);
  await log(c);
  await assert.rejects(c.call(`/api/nights/${nights(c)[0].id}`, 'PATCH', { hours: 7, quality: 6, ts: Date.now() + 3 * H }), /hasn’t ended/);
  assert.equal(nights(c).length, 1);
});

test('the watch’s night replaces a typed one, whichever order they come in', async () => {
  const c = await fresh();
  await log(c, { quality: 3, rated: true, note: 'Late coffee' });
  await bring(c, watch('w1'));
  await c.call('/api/state');
  let [n] = nights(c);
  assert.equal(nights(c).length, 1);
  assert.deepEqual([n.hours, n.bedH, n.source, n.asleep, n.quality, n.rated, n.note, n.stages?.deep, n.stages?.segs?.length], [7.33, 23.6, 'Apple Watch', true, 3, true, 'Late coffee', 80, 4]);

  // One nobody rated takes the watch's estimate, and it isn't called theirs.
  await log(c, { ts: MORNING - D });
  await bring(c, watch('w2', { ts: MORNING - D }));
  await c.call('/api/state');
  n = nights(c).find((x) => x.extId === 'w2')!;
  assert.deepEqual([n.quality, n.rated], [8, false]);

  // "Yes, my usual times" after the watch: its night stays.
  await log(c, { quick: true, quality: 9 });
  n = nights(c).find((x) => x.extId === 'w1')!;
  assert.deepEqual([n.hours, n.quality, n.source], [7.33, 9, 'Apple Watch']);
  // Typed in full: the person knows better.
  await log(c, { hours: 8, bedH: 23, quality: 6 });
  n = nights(c).find((x) => x.extId === 'w1')!;
  assert.deepEqual([n.hours, n.bedH, n.asleep, n.stages], [8, 23, false, null]);
  await bring(c, watch('w1', { hours: 9 }));
  await c.call('/api/state');
  assert.equal(nights(c).find((x) => x.extId === 'w1')!.hours, 8);
});

test('a guess from the phone never replaces a typed night, and gives way to a watch', async () => {
  const c = await fresh();
  const guess = (over = {}) => watch('ph:1', { source: 'This phone', asleep: false, stages: null, hours: 8.2, ...over });
  await log(c);
  await bring(c, guess());
  await c.call('/api/state');
  assert.deepEqual(nights(c).map((n) => [n.hours, n.source]), [[7.5, null]]);

  await bring(c, guess({ extId: 'ph:2', ts: MORNING - D }));
  await bring(c, watch('w3', { ts: MORNING - D }));
  await c.call('/api/state');
  assert.deepEqual(nights(c).filter((n) => n.ts < MORNING - 20 * H).map((n) => [n.hours, n.source, n.asleep]), [[7.33, 'Apple Watch', true]]);
});

test('a night still going grows, until its times are put right by hand', async () => {
  const c = await fresh();
  await bring(c, watch('g1', { hours: 5, wakeH: 5, ts: MORNING - 2 * H, stages: null }));
  await c.call('/api/state');
  // A face and a note leave it to the watch.
  const id = nights(c)[0].id;
  await c.call(`/api/nights/${id}`, 'PATCH', { hours: 5, quality: 9, rated: true, bedH: 23.6, wakeH: 5, note: 'Deep', ts: MORNING - 2 * H });
  await bring(c, watch('g1'));
  await c.call('/api/state');
  assert.deepEqual([nights(c).length, nights(c)[0].hours, nights(c)[0].quality, nights(c)[0].note, nights(c)[0].stages?.deep], [1, 7.33, 9, 'Deep', 80]);
  await c.call(`/api/nights/${id}`, 'PATCH', { hours: 7, quality: 9, bedH: 0, wakeH: 7, note: null, ts: MORNING });
  await bring(c, watch('g1', { hours: 7.6 }));
  await c.call('/api/state');
  assert.deepEqual([nights(c)[0].hours, nights(c)[0].note, nights(c)[0].rated], [7, null, true]);
});

test('an undone delete brings all of it back, and the next sync leaves it alone', async () => {
  const c = await fresh();
  await bring(c, watch('u1'));
  await c.call('/api/state');
  const { id, ...was } = nights(c)[0];
  await c.call(`/api/nights/${id}`, 'DELETE');
  assert.equal(nights(c).length, 0);
  await c.call('/api/nights', 'POST', was);
  const { id: _new, ...is } = nights(c)[0];
  assert.deepEqual(is, was);
  await bring(c, watch('u1'));
  await c.call('/api/state');
  assert.equal(nights(c).length, 1);
});

test('the Sleep habit ticks itself for a night that reached the goal', async () => {
  const c = await fresh();
  // Counted from two days ago by the apps' own day would need the clock moved,
  // so the nights here are this morning's: an hour ago, wherever that is.
  const ts = Date.now() - H;
  const wakeH = (ts % D) / H;
  const day = new Date(ts).toISOString().slice(0, 10);
  const today = new Date().toISOString().slice(0, 10);
  const last = (hours: number, over = {}) => c.call('/api/nights', 'POST', { hours, quality: 0, bedH: (((wakeH - hours) % 24) + 24) % 24, wakeH, nap: false, ts, ...over });
  const habit = () => st(c).habits.find((h) => h.auto === 'sleep')!;
  const ticks = () => st(c).checkins.filter((x) => x.habitId === habit()?.id).map((x) => x.day);

  await last(7);
  await c.call('/api/habits', 'POST', { auto: 'sleep' });
  await c.call('/api/habits', 'POST', { auto: 'sleep' });
  assert.equal(st(c).habits.filter((h) => h.auto === 'sleep').length, 1);
  assert.deepEqual([habit().name, habit().goal, ticks().length], ['Sleep', null, 0]);
  // Just after midnight UTC an hour ago is yesterday, before the habit began.
  if (day !== today) return;

  // A goal last night already met.
  await c.call('/api/me', 'PATCH', { sleep: { goal: 7, bed: 23, lead: 30, morning: false } });
  assert.deepEqual(st(c).profile.sleep, { goal: 7, bed: 23, lead: 30, morning: false });
  assert.deepEqual(ticks(), [day]);
  // Taken back, it stays back.
  await c.call(`/api/habits/${habit().id}/toggle`, 'POST', { day });
  const n = nights(c)[0];
  await c.call(`/api/nights/${n.id}`, 'PATCH', { ...n, note: 'Still tired' });
  assert.deepEqual(ticks(), []);
  // Put right to less than the goal, then to enough again.
  await c.call(`/api/nights/${n.id}`, 'PATCH', { ...n, hours: 6 });
  await c.call(`/api/nights/${n.id}`, 'PATCH', { ...n, hours: 7.5 });
  assert.deepEqual(ticks(), [day]);
  await c.call(`/api/nights/${n.id}`, 'PATCH', { ...n, hours: 5 });
  assert.deepEqual(ticks(), []);
  // A nap never earns it, and a deleted night takes its tick along.
  await last(8, { nap: true });
  assert.deepEqual(ticks(), []);
  await c.call(`/api/nights/${n.id}`, 'PATCH', { ...n, hours: 9 });
  assert.deepEqual(ticks(), [day]);
  await c.call(`/api/nights/${n.id}`, 'DELETE');
  assert.deepEqual(ticks(), []);
});

test('the background check gets a short answer', async () => {
  const c = await fresh();
  const r = await c.call<Record<string, unknown>>('/api/health/import?lean=1', 'POST', { nights: [watch('bg1')] });
  assert.deepEqual(r, { ok: true, imported: { nights: 1, workouts: 0, skipped: 0 } });
});
