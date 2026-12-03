// Times of day for habits: the person's sections, which one each habit is in,
// and the switch that locks a habit once its time has passed.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

const SECTIONS = [
  { id: 'evening', name: 'Evening', start: '17:00' },
  { id: 'wake', name: 'Wake up', start: '05:00' },
  { id: 'morning', name: 'Morning', start: '08:00' },
];

test('a new account has no sections yet and nothing locked', async () => {
  const c = await new Client(server.base).signup();
  assert.equal(c.state.profile.sections, null);
  assert.equal(c.state.profile.sectionLock, false);
});

test('sections are saved earliest first, and a bad list changes nothing', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { sections: SECTIONS, sectionLock: true });
  assert.deepEqual(c.state.profile.sections!.map((s) => s.id), ['wake', 'morning', 'evening']);
  assert.equal(c.state.profile.sectionLock, true);
  const bad = [
    [{ id: 'x', name: 'X', start: '25:00' }],
    [{ id: 'Bad Id', name: 'X', start: '05:00' }],
    [{ id: 'a', name: '', start: '05:00' }],
    [{ id: 'a', name: 'A', start: '05:00' }, { id: 'a', name: 'B', start: '06:00' }],
    [{ id: 'a', name: 'A', start: '05:00' }, { id: 'b', name: 'B', start: '05:00' }],
    Array.from({ length: 9 }, (_, i) => ({ id: 's' + i, name: 'S', start: `0${i}:00` })),
    'wake',
  ];
  for (const sections of bad) {
    await c.call('/api/me', 'PATCH', { sections });
    assert.equal(c.state.profile.sections!.length, 3);
  }
  await c.call('/api/me', 'PATCH', { sections: null, sectionLock: false });
  assert.equal(c.state.profile.sections, null);
  assert.equal(c.state.profile.sectionLock, false);
});

test('a habit keeps its time of day, and an edit that doesn’t mention it leaves it alone', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { sections: SECTIONS });
  await c.call('/api/habits', 'POST', { name: 'Make the bed', color: 'teal', target: 'Daily', days: '1111111', slot: 'wake' });
  const h = c.state.habits.find((x) => x.name === 'Make the bed')!;
  assert.equal(h.slot, 'wake');
  // An older app's edit, with no slot in it.
  await c.call(`/api/habits/${h.id}`, 'PATCH', { name: 'Make my bed', color: 'teal', target: 'Daily', days: '1111111' });
  assert.equal(c.state.habits.find((x) => x.id === h.id)!.slot, 'wake');
  await c.call(`/api/habits/${h.id}`, 'PATCH', { name: 'Make my bed', color: 'teal', target: 'Daily', days: '1111111', slot: 'morning' });
  assert.equal(c.state.habits.find((x) => x.id === h.id)!.slot, 'morning');
  await c.call(`/api/habits/${h.id}`, 'PATCH', { name: 'Make my bed', color: 'teal', target: 'Daily', days: '1111111', slot: null });
  assert.equal(c.state.habits.find((x) => x.id === h.id)!.slot, null);
  await c.call('/api/habits', 'POST', { name: 'Odd', color: 'teal', target: 'Daily', days: '1111111', slot: 'DROP TABLE' });
  assert.equal(c.state.habits.find((x) => x.name === 'Odd')!.slot, null);
});

test('an export carries the sections and each habit’s time, and brings them back', async () => {
  const a = await new Client(server.base).signup();
  await a.call('/api/me', 'PATCH', { sections: SECTIONS, sectionLock: true });
  await a.call('/api/habits', 'POST', { name: 'Cold shower', color: 'teal', target: 'Daily', days: '1111111', slot: 'wake' });
  const file = await a.call<Record<string, any>>('/api/export');
  const b = await new Client(server.base).signup();
  await b.call('/api/import', 'POST', { data: file });
  await b.call('/api/state');
  assert.deepEqual(b.state.profile.sections!.map((s) => s.start), ['05:00', '08:00', '17:00']);
  assert.equal(b.state.profile.sectionLock, true);
  assert.equal(b.state.habits.find((x) => x.name === 'Cold shower')!.slot, 'wake');
});
