// New accounts start at the smallest text size; anyone already here keeps
// theirs. The app's own copy of this number is TEXT_DEFAULT in
// web/src/lib/textScale.ts, held to it by the app's tests. It isn't imported
// here: that file needs Capacitor, which the server doesn't install.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

const SMALLEST = 0.9;

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

test('a new account starts at the smallest size', async () => {
  const c = await new Client(server.base).signup();
  assert.equal(c.state.profile.textScale, SMALLEST);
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
