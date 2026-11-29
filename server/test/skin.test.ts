// The look (theme) is saved on the account, so the phone and the website agree.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

test('a new account starts on Classic', async () => {
  const c = await new Client(server.base).signup();
  assert.equal(c.state.profile.skin, 'classic');
});

test('each of the six themes is saved, and anything else is ignored', async () => {
  const c = await new Client(server.base).signup();
  for (const skin of ['terminal', 'kawaii', 'notebook', 'calm', 'chalk', 'classic']) {
    await c.call('/api/me', 'PATCH', { skin });
    assert.equal(c.state.profile.skin, skin);
  }
  await c.call('/api/me', 'PATCH', { skin: 'calm' });
  for (const bad of ['orbit', 'CALM', '', 7, null, 'x'.repeat(40)]) {
    await c.call('/api/me', 'PATCH', { skin: bad });
    assert.equal(c.state.profile.skin, 'calm');
  }
});
