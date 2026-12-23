// Workouts with their sets, routines, the person's own exercises, body
// measurements and what comes in from another app's file (server/src/fitness.ts).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { startServer, Client, type Server } from './harness';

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
const HOUR = 3_600_000;
const person = (name = 'Lifter') => new Client(server.base).signup(name);
const refused = (p: Promise<unknown>, why: RegExp) => assert.rejects(p, why);

test('a workout keeps every set as it was done', async () => {
  const c = await person();
  const sets = [
    { ex: 'Bench press (barbell)', reps: 10, weight: 40, id: 'bench', b: 0, k: 'w' },
    { ex: 'Bench press (barbell)', reps: 8, weight: 82.5, id: 'bench', b: 0, rpe: 8.5, note: 'Paused' },
    { ex: 'Plank', reps: 0, weight: null, id: 'plank', b: 1, ss: 1, s: 75 },
    { ex: 'Run', reps: 0, weight: null, id: 'run', b: 2, ss: 1, s: 900, m: 2500 },
  ];
  const ts = Date.now() - 3 * HOUR;
  await c.call('/api/workouts', 'POST', { name: 'Push day', catId: null, dur: 62, kcal: 410, intensity: 'Hard', note: 'Good one', dist: '2.5 km', sets, ts });
  const w = c.state.workouts[0];
  assert.equal(c.state.workouts.length, 1);
  assert.deepEqual({ ...w, id: 0 }, { ...w, id: 0, name: 'Push day', catId: null, dur: 62, kcal: 410, intensity: 'Hard', note: 'Good one', dist: '2.5 km', ts });
  const sorted = (x: object) => Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)));
  assert.deepEqual(w.sets!.map(sorted), sets.map(sorted));
});

test('an edit changes only what it sends', async () => {
  const c = await person();
  const catId = c.state.wCats[0].id;
  await c.call('/api/workouts', 'POST', { name: 'Legs', catId, dur: 50, note: 'Kept', sets: [{ ex: 'Squat', reps: 5, weight: 100 }] });
  const id = c.state.workouts[0].id;
  const ts = Date.now() - 2 * DAY;
  await c.call(`/api/workouts/${id}`, 'PATCH', { dur: 55, ts, intensity: 'Easy' });
  let w = c.state.workouts[0];
  assert.deepEqual([w.name, w.catId, w.dur, w.note, w.intensity, w.ts, w.sets?.length], ['Legs', catId, 55, 'Kept', 'Easy', ts, 1]);
  await c.call(`/api/workouts/${id}`, 'PATCH', { catId: '999999' });
  assert.equal(c.state.workouts[0].catId, catId, 'a type that isn’t theirs changes nothing');
  await c.call(`/api/workouts/${id}`, 'PATCH', { catId: null, note: null, sets: null });
  w = c.state.workouts[0];
  assert.deepEqual([w.catId, w.note, w.sets], [null, null, null]);
});

test('nothing at all isn’t a workout, and nobody can touch another person’s', async () => {
  const a = await person('A');
  const b = await person('B');
  await refused(a.call('/api/workouts', 'POST', { catId: null, dur: 0 }), /400.*how many minutes/);
  await a.call('/api/workouts', 'POST', { name: 'Mine', catId: null, dur: 30 });
  await a.call('/api/wtemplates', 'POST', { name: 'Mine', catId: null, dur: 30, items: [{ ex: 'Squat', sets: [{ reps: 5, weight: 60 }] }] });
  const [w, r] = [a.state.workouts[0].id, a.state.wTemplates[0].id];
  await b.call(`/api/workouts/${w}`, 'PATCH', { name: 'Theirs' });
  await b.call(`/api/workouts/${w}`, 'DELETE');
  await b.call(`/api/wtemplates/${r}`, 'PATCH', { name: 'Theirs' });
  await b.call(`/api/wtemplates/${r}`, 'DELETE');
  await b.call('/api/workouts', 'POST', { catId: a.state.wCats[0].id, routineId: r, dur: 20 });
  assert.deepEqual([b.state.workouts[0].catId, b.state.workouts[0].routineId], [null, null]);
  await a.call('/api/state');
  assert.deepEqual([a.state.workouts[0].name, a.state.wTemplates[0].name], ['Mine', 'Mine']);
});

test('a session the watch brought in and the same one logged by hand are one workout', async () => {
  const c = await person();
  const [{ id: uid }] = (await db.query('SELECT id FROM users WHERE email = $1', [c.email])).rows;
  const start = Date.now() - 5 * HOUR;
  await db.query(`INSERT INTO workouts (user_id, name, dur, kcal, dist, source, ext_id, ts) VALUES ($1,'Run',47,390,'7.1 km','Fitbit','run-1',$2)`, [uid, new Date(start)]);
  await c.call('/api/workouts', 'POST', { name: 'Morning run', catId: null, dur: 45, intensity: 'Hard', ts: start + 4 * 60_000 });
  assert.equal(c.state.workouts.length, 1);
  const w = c.state.workouts[0];
  assert.deepEqual([w.name, w.dur, w.kcal, w.dist, w.intensity, w.source], ['Morning run', 45, 390, '7.1 km', 'Hard', 'Fitbit']);
  // A different time of day is a different workout.
  await c.call('/api/workouts', 'POST', { name: 'Evening', catId: null, dur: 45, ts: start - 20 * HOUR });
  assert.equal(c.state.workouts.length, 2);
});

test('routines: a plan added in one go, put in order, changed and removed', async () => {
  const c = await person();
  const item = (ex: string) => ({ ex, id: 'squat', rest: 120, note: 'Slow', sets: [{ reps: 5, weight: 62.5, k: 'w' }, { reps: 5, weight: null }] });
  await c.call('/api/wtemplates', 'POST', {
    routines: [
      { name: 'Day A', catId: null, dur: 50, plan: 'Mine', days: '0100100', items: [item('Squat')] },
      { name: 'Day B', catId: null, dur: 40, plan: 'Mine', days: '0000000', items: [item('Bench'), item('Row')] },
      { name: '   ' },
    ],
  });
  assert.deepEqual(c.state.wTemplates.map((r) => [r.name, r.plan, r.days, r.items!.length]), [['Day A', 'Mine', '0100100', 1], ['Day B', 'Mine', null, 2]]);
  assert.deepEqual(c.state.wTemplates[0].items![0], { ...c.state.wTemplates[0].items![0], ex: 'Squat', id: 'squat', rest: 120, note: 'Slow', sets: [{ reps: 5, weight: 62.5, k: 'w' }, { reps: 5, weight: null }] });
  const [a, b] = c.state.wTemplates.map((r) => r.id);
  await c.call('/api/wtemplates/order', 'PATCH', { ids: [b, a] });
  assert.deepEqual(c.state.wTemplates.map((r) => r.name), ['Day B', 'Day A']);
  await c.call(`/api/wtemplates/${a}`, 'PATCH', { days: '1000001' });
  const day = c.state.wTemplates.find((r) => r.id === a)!;
  assert.deepEqual([day.name, day.days, day.items!.length], ['Day A', '1000001', 1]);
  await refused(c.call(`/api/wtemplates/${a}`, 'PATCH', { name: ' ' }), /400/);

  // The workout stays when its routine goes.
  await c.call('/api/workouts', 'POST', { name: 'Day A', catId: null, dur: 48, routineId: a });
  assert.equal(c.state.workouts[0].routineId, a);
  await c.call(`/api/wtemplates/${a}`, 'DELETE');
  assert.deepEqual([c.state.wTemplates.length, c.state.workouts.length, c.state.workouts[0].routineId], [1, 1, null]);
});

test('own exercises are saved by the id the phone gave them, so sending one twice is one', async () => {
  const c = await person();
  const e = { id: 'x-1', name: 'Tyre flip', muscle: 'glutes', equip: 'other', kind: 'weight' };
  await c.call('/api/exercises/x-1', 'PUT', e);
  await c.call('/api/exercises/x-1', 'PUT', { ...e, name: 'Big tyre flip' });
  assert.deepEqual(c.state.exercises!.map((x) => [x.id, x.name, x.kind]), [['x-1', 'Big tyre flip', 'weight']]);
  await refused(c.call('/api/exercises/x-2', 'PUT', { ...e, name: '' }), /400/);
  await refused(c.call('/api/exercises/no%20spaces', 'PUT', e), /400/);
  await c.call('/api/exercises/x-1', 'DELETE');
  assert.deepEqual(c.state.exercises, []);
});

test('a day’s measurements are one entry, and an empty one is none', async () => {
  const c = await person();
  await c.call('/api/body/2026-12-01', 'PUT', { m: { weight: 80.25, waist: 86, nonsense: 5, chest: -4 } });
  await c.call('/api/body/2026-12-01', 'PUT', { m: { weight: 80.1 } });
  await c.call('/api/body/2026-12-08', 'PUT', { m: { weight: 79.6 } });
  assert.deepEqual([...c.state.body!].sort((a, b) => (a.day < b.day ? -1 : 1)).map((x) => [x.day, x.m]), [['2026-12-01', { weight: 80.1 }], ['2026-12-08', { weight: 79.6 }]]);
  await c.call('/api/body/2026-12-01', 'PUT', { m: {} });
  await c.call('/api/body/2026-12-08', 'DELETE');
  assert.deepEqual(c.state.body, []);
  await refused(c.call('/api/body/yesterday', 'PUT', { m: { weight: 80 } }), /400/);
});

test('another app’s history comes in once, however often it’s sent, and old workouts are there to ask for', async () => {
  const c = await person();
  const recent = Date.now() - 10 * DAY;
  const old = Date.now() - 700 * DAY;
  const row = (ts: number, name: string) => ({ name, catId: null, dur: 60, ts, sets: [{ ex: 'Zottman curl', id: 'x-z', reps: 12, weight: 12, b: 0 }] });
  const body = { workouts: [row(recent, 'New'), row(old, 'Old'), row(Date.now() + 30 * DAY, 'Not yet')], exercises: [{ id: 'x-z', name: 'Zottman curl', muscle: 'biceps', equip: 'dumbbell', kind: 'weight' }] };
  const first = await c.call<{ added: number; skipped: number; state: Client['state'] }>('/api/workouts/import', 'POST', body);
  assert.deepEqual([first.added, first.skipped], [2, 1]);
  assert.deepEqual(first.state.exercises!.map((e) => e.name), ['Zottman curl']);
  assert.deepEqual(first.state.workouts.map((w) => w.name), ['New'], 'the everyday state holds the recent ones');
  const again = await c.call<{ added: number; skipped: number }>('/api/workouts/import', 'POST', body);
  assert.deepEqual([again.added, again.skipped], [0, 3]);
  const past = await c.call<{ workouts: { name: string; sets: unknown[] }[] }>('/api/workouts/archive');
  assert.deepEqual(past.workouts.map((w) => [w.name, w.sets.length]), [['Old', 1]]);
});

test('how someone trains is kept with their account', async () => {
  const c = await person();
  await c.call('/api/me', 'PATCH', { fitness: { unit: 'lb', dist: 'mi', goal: 4, rest: 120, junk: 'x' } });
  const f = c.state.profile.fitness as Record<string, unknown>;
  assert.deepEqual([f.unit, f.dist, f.goal, f.rest, 'junk' in f], ['lb', 'mi', 4, 120, false]);
  await c.call('/api/me', 'PATCH', { fitness: { unit: 'stone', goal: 400 } });
  assert.notEqual((c.state.profile.fitness as Record<string, unknown>)?.unit, 'stone');
});
