// Each page's own tips are had once: the account keeps which, for the phone
// and the website alike, and whether tips are wanted at all.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

const seen = (c: Client) => [...c.state.profile.tipsSeen].sort();

test('a new account has every page’s tips to come', async () => {
  const c = await new Client(server.base).signup();
  assert.deepEqual(c.state.profile.tipsSeen, []);
  assert.equal(c.state.profile.tipsOn, true);
});

test('pages add up, whichever app they were had on', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { tipsSeen: ['finances'] });
  await c.call('/api/me', 'PATCH', { tipsSeen: ['d:money'] });
  await c.call('/api/me', 'PATCH', { tipsSeen: ['finances', 'sleep'] });
  await c.call('/api/state');
  assert.deepEqual(seen(c), ['d:money', 'finances', 'sleep']);
});

test('two at once both count', async () => {
  const c = await new Client(server.base).signup();
  await Promise.all(['home', 'you', 'todos', 'notes'].map((p) => c.call('/api/me', 'PATCH', { tipsSeen: [p] })));
  await c.call('/api/state');
  assert.deepEqual(seen(c), ['home', 'notes', 'todos', 'you']);
});

test('only page names are kept', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { tipsSeen: ['home', 7, null, '', '<b>', 'x'.repeat(200), 'a b'] });
  assert.deepEqual(seen(c), ['home']);
  await c.call('/api/me', 'PATCH', { tipsSeen: 'home' });
  assert.deepEqual(seen(c), ['home']);
});

test('off keeps what was had; on again starts afresh', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { tipsSeen: ['home', 'you'] });
  await c.call('/api/me', 'PATCH', { tipsOn: false });
  assert.equal(c.state.profile.tipsOn, false);
  assert.deepEqual(seen(c), ['home', 'you']);
  await c.call('/api/me', 'PATCH', { tipsOn: true });
  assert.equal(c.state.profile.tipsOn, true);
  assert.deepEqual(seen(c), []);
});

test('an app from before the tips changes neither', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { tipsSeen: ['home'], tipsOn: false });
  await c.call('/api/me', 'PATCH', { name: 'Someone' });
  assert.deepEqual(seen(c), ['home']);
  assert.equal(c.state.profile.tipsOn, false);
});
