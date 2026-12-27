// The rules behind friends that need no database: codes, numbers, days, and
// how much of their own plan someone kept.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, cleanCode, cleanShows, dayIn, habitPart, lastDays, newCode, overall, phoneKey, phoneOk, runOf, sleepPart, stepPart, workoutPart } from '../src/friendRules';

const today = '2026-12-27'; // a Sunday

test('what can be shown is a fixed list, and money isn’t on it', () => {
  assert.deepEqual(cleanShows(['sleep', 'finances', 'habits', 'money', 'habits']), ['habits', 'sleep']);
  assert.deepEqual(cleanShows('habits'), []);
});

test('an invite code reads back however it’s typed', () => {
  const c = newCode();
  assert.equal(cleanCode(c), c);
  assert.equal(cleanCode(` ${c.slice(0, 4).toLowerCase()}-${c.slice(4)} `), c);
  for (const bad of ['', 'ABC', 'ABCDEFG0', null, 12345678]) assert.equal(cleanCode(bad), null);
  assert.notEqual(newCode(), c);
});

test('phone numbers: international form only, and a fingerprint that needs the server’s secret', () => {
  assert.ok(phoneOk('+201001234567'));
  for (const bad of ['01001234567', '+0100', '+20 100 123', '', null]) assert.ok(!phoneOk(bad));
  assert.equal(phoneKey('+201001234567', 'a'), phoneKey('+201001234567', 'a'));
  assert.notEqual(phoneKey('+201001234567', 'a'), phoneKey('+201001234567', 'b'));
  assert.ok(!phoneKey('+201001234567', 'a').includes('1001234567'));
});

test('days: where someone is, and in a row', () => {
  const at = Date.UTC(2026, 11, 26, 23, 30);
  assert.equal(dayIn('Africa/Cairo', at), '2026-12-27');
  assert.equal(dayIn('America/New_York', at), '2026-12-26');
  assert.equal(dayIn('Not/AZone', at), null);
  assert.equal(dayIn(null, at), null);
  assert.deepEqual(lastDays('2026-03-01', 3), ['2026-02-27', '2026-02-28', '2026-03-01']);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  // Not having done today yet doesn't end a run.
  assert.equal(runOf(new Set(['2026-12-26', '2026-12-25', '2026-12-23']), today), 2);
  assert.equal(runOf(new Set([today, '2026-12-26']), today), 2);
  assert.equal(runOf(new Set(['2026-12-25']), today), 0);
});

const h = (id: string, o = {}) => ({ id, days: '1111111', off: false, from: '2026-01-01', ...o });
const ticks = (o: Record<string, string[]>) => new Map(Object.entries(o).map(([d, ids]) => [d, new Set(ids)]));

test('habits: check-ins out of the ones planned, and today can only help', () => {
  const six = lastDays('2026-12-26', 6);
  const all = ticks(Object.fromEntries(six.map((d) => [d, ['a']])));
  assert.equal(habitPart([h('a')], all, today, 7)!.pct, 100);
  // Half of two habits.
  const p = habitPart([h('a'), h('b')], all, today, 7)!;
  assert.deepEqual([p.pct, p.n.done, p.n.planned], [50, 6, 12]);
  assert.deepEqual(p.week, [0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0]);
  // Only on Mondays (21 December), added on the 24th, or paused: nothing was missed.
  assert.deepEqual(habitPart([h('a', { days: '0100000' })], ticks({ '2026-12-21': ['a'] }), today, 7)!.n, { done: 1, planned: 1 });
  assert.equal(habitPart([h('a', { from: '2026-12-24' })], ticks({ '2026-12-24': ['a'], '2026-12-25': ['a'], '2026-12-26': ['a'] }), today, 7)!.pct, 100);
  assert.equal(habitPart([h('a', { off: true })], new Map(), today, 7), null);
});

test('workouts: against the weekly goal, fairly for someone who just began', () => {
  const at = (day: string) => ({ day, dur: 45 });
  const p = workoutPart([at('2026-12-22'), at('2026-12-24'), at('2026-12-01')], '2026-01-01', 4, today, 7)!;
  assert.deepEqual([p.pct, p.n.sessions, p.n.mins], [50, 2, 90]);
  assert.deepEqual(p.week, [0, 1, 0, 1, 0, 0, 0]);
  assert.equal(workoutPart([at('2026-12-26')], '2026-12-26', 4, today, 7)!.pct, 100);
  assert.equal(workoutPart([], null, 4, today, 7), null);
  // More than planned is still 100.
  assert.equal(workoutPart(lastDays(today, 7).map(at), '2026-01-01', 3, today, 7)!.pct, 100);
});

test('steps and sleep: day by day, from the first one ever', () => {
  const s = stepPart(new Map([['2026-12-25', 8000], ['2026-12-26', 4000], [today, 100]]), '2026-12-25', 8000, today, 7)!;
  assert.deepEqual([s.pct, s.n.avg, s.n.reached, s.n.days], [75, 6000, 1, 2]);
  assert.deepEqual(s.week.slice(0, 5), [null, null, null, null, 1]);
  assert.equal(stepPart(new Map([[today, 100]]), today, 8000, today, 7), null);
  assert.equal(stepPart(new Map([[today, 9000]]), today, 8000, today, 7)!.pct, 100);
  const z = sleepPart(new Map([['2026-12-25', 8], ['2026-12-26', 6]]), '2026-12-24', 8, today, 7)!;
  assert.deepEqual([z.pct, z.n.reached, z.n.days, z.n.avg], [33, 1, 3, 420]);
});

test('the board’s figure is the average of what there is', () => {
  const p = (pct: number) => ({ pct, week: [], n: {} });
  assert.equal(overall({ habits: p(80), workouts: p(50), steps: null }), 65);
  assert.equal(overall({ habits: null }), null);
  assert.equal(overall({}), null);
});
