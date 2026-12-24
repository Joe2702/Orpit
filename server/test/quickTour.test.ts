// The quick tour is had once on the phone and once on the website: each is
// remembered on the account, apart from the other.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

test('a new account has had neither tour', async () => {
  const c = await new Client(server.base).signup();
  assert.equal(c.state.profile.tourPhone, false);
  assert.equal(c.state.profile.tourDesk, false);
});

test('having one leaves the other to come', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { tourPhone: true });
  assert.equal(c.state.profile.tourPhone, true);
  assert.equal(c.state.profile.tourDesk, false);
  await c.call('/api/me', 'PATCH', { tourDesk: true });
  await c.call('/api/state');
  assert.equal(c.state.profile.tourPhone, true);
  assert.equal(c.state.profile.tourDesk, true);
});

test('an app from before the tours changes neither', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { tourPhone: true });
  await c.call('/api/me', 'PATCH', { name: 'Someone' });
  assert.equal(c.state.profile.name, 'Someone');
  assert.equal(c.state.profile.tourPhone, true);
});
