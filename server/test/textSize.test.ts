// New accounts start at the smallest text size; anyone already here keeps
// theirs. The phone's own default is web/src/lib/textScale.ts TEXT_DEFAULT.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';
import { TEXT_DEFAULT } from '../../web/src/lib/textScale';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

test('a new account starts at the smallest size, the same one the app uses', async () => {
  const c = await new Client(server.base).signup();
  assert.equal(c.state.profile.textScale, TEXT_DEFAULT);
});

test('a size someone has stays theirs when the server starts again', async () => {
  const c = await new Client(server.base).signup();
  await c.call('/api/me', 'PATCH', { textScale: 1 });
  const again = await startServer();
  try {
    const later = new Client(again.base);
    later.token = c.token;
    await later.call('/api/state');
    assert.equal(later.state.profile.textScale, 1);
  } finally {
    again.stop();
  }
});
