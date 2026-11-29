// Which trackers are shown ("What you track"): a list, or null for all of them.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

test('a tracker switched off can be switched back on from the website', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { modules: ['sleep', 'workouts', 'finances', 'counters', 'todos'] });
  assert.deepEqual(c.state.profile.modules, ['sleep', 'workouts', 'finances', 'counters', 'todos']);
  // The website sends null once every tracker is on again.
  await c.call('/api/me', 'PATCH', { modules: null });
  assert.equal(c.state.profile.modules, null);
});

test('the phone’s full list is kept as it is, and a missing field changes nothing', async () => {
  const c = await new Client(server.base).signup();
  const all = ['habits', 'workouts', 'sleep', 'finances', 'counters', 'todos'];
  await c.call('/api/me', 'PATCH', { modules: all });
  assert.deepEqual(c.state.profile.modules, all);
  await c.call('/api/me', 'PATCH', { theme: 'light' });
  assert.deepEqual(c.state.profile.modules, all);
});
