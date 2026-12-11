// POST /api/auth/apple end to end: a real server and database, with Apple's
// key list served from this machine (APPLE_JWKS_URL) and tokens signed with a
// key made here. No network.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateKeyPairSync, sign } from 'node:crypto';
import { startServer, Client, type Server } from './harness';
import type { AppState } from '../../web/src/types';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
function appleToken(claims: Record<string, unknown>) {
  const head = `${b64({ alg: 'RS256', kid: 'test-key' })}.${b64({
    iss: 'https://appleid.apple.com',
    aud: 'com.orbit.app',
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 600,
    email_verified: 'true',
    ...claims,
  })}`;
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), privateKey).toString('base64url')}`;
}

let jwks: HttpServer;
let on: Server;
let off: Server;
before(async () => {
  jwks = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test-key', alg: 'RS256', use: 'sig' }] }));
  });
  await new Promise<void>((r) => jwks.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/auth/keys`;
  // The key list's address is only honoured under NODE_ENV=test.
  on = await startServer({ APPLE_CLIENT_IDS: 'com.orbit.app,app.orpit.web', APPLE_JWKS_URL: url, NODE_ENV: 'test' });
  // Deployed before the founder sets it up: starts, and says it's off.
  off = await startServer({ APPLE_CLIENT_IDS: '' });
});
after(() => {
  on?.stop();
  off?.stop();
  jwks?.close();
});

const unique = () => `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
async function apple(base: string, body: Record<string, unknown>) {
  const r = await fetch(`${base}/api/auth/apple`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as { token?: string; state?: AppState; error?: string } };
}
async function stateOf(base: string, token: string): Promise<AppState> {
  const r = await fetch(`${base}/api/state`, { headers: { authorization: `Bearer ${token}` } });
  return (await r.json()) as AppState;
}

test('answers 503 when Apple sign-in is not configured', async () => {
  const r = await apple(off.base, { identityToken: appleToken({ sub: unique(), email: `${unique()}@icloud.com` }) });
  assert.equal(r.status, 503);
  assert.equal(r.json.error, 'Apple sign-in is not configured');
});

test('the first sign-in makes a seeded account with the name Apple passed once', async () => {
  const sub = `apple.${unique()}`;
  const email = `${unique()}@privaterelay.appleid.com`;
  const first = await apple(on.base, { identityToken: appleToken({ sub, email, is_private_email: 'true' }), name: 'Youssef M' });
  assert.equal(first.status, 200);
  assert.ok(first.json.token);
  const s = first.json.state!;
  assert.equal(s.profile.email, email);
  assert.equal(s.profile.name, 'Youssef M');
  assert.equal(s.profile.emailVerified, true);
  assert.equal(s.profile.introDone, false);
  assert.ok(s.habits.some((h) => h.locked), 'seeded like any new account');
  assert.ok(s.accounts.some((a) => a.name === 'Cash'));

  // Later sign-ins carry no name: the same account, the name kept.
  const again = await apple(on.base, { identityToken: appleToken({ sub, email }) });
  assert.equal(again.status, 200);
  const s2 = await stateOf(on.base, again.json.token!);
  assert.equal(s2.profile.email, email);
  assert.equal(s2.profile.name, 'Youssef M');
  assert.equal(s2.habits.length, s.habits.length, 'not seeded twice');
});

const login = (email: string) =>
  fetch(`${on.base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'long-enough-password' }),
  });
/** Confirm the account's address the way the emailed link does. */
async function verify(c: Client) {
  await c.call('/api/verify/send', 'POST');
  const mail = on.outbox().filter((m) => m.to === c.email && m.tag === 'verify').pop()!;
  const token = /verify\?token=([0-9a-f]+)/.exec(mail.html)![1];
  await c.call('/api/verify/confirm', 'POST', { token });
}

test('signs in to the account that already has the address, when Apple vouches for it', async () => {
  const c = await new Client(on.base).signup('Has a password');
  await verify(c);
  await c.call('/api/habits', 'POST', { name: 'Stretch', color: 'teal', target: 'Daily', days: '1111111' });
  const r = await apple(on.base, { identityToken: appleToken({ sub: `apple.${unique()}`, email: c.email.toUpperCase() }) });
  assert.equal(r.status, 200);
  const s = await stateOf(on.base, r.json.token!);
  assert.equal(s.profile.email, c.email);
  assert.ok(s.habits.some((h) => h.name === 'Stretch'));
  assert.equal(s.profile.emailVerified, true);
  // A confirmed account's password and sessions still work too.
  assert.equal((await login(c.email)).status, 200);
  await c.call('/api/state');
});

test('an address nobody confirmed: Apple’s owner gets it, and whoever set that password is cut off', async () => {
  // Someone registers the owner's address first, with a password of their own.
  const c = await new Client(on.base).signup('Got there first');
  const r = await apple(on.base, { identityToken: appleToken({ sub: `apple.${unique()}`, email: c.email }) });
  assert.equal(r.status, 200);
  assert.equal((await stateOf(on.base, r.json.token!)).profile.email, c.email);
  assert.equal((await login(c.email)).status, 401);
  await assert.rejects(c.call('/api/state'), /401/);
});

test('never moves an account from one Apple ID to another', async () => {
  const email = `${unique()}@icloud.com`;
  const first = `apple.${unique()}`;
  assert.equal((await apple(on.base, { identityToken: appleToken({ sub: first, email }) })).status, 200);
  const other = await apple(on.base, { identityToken: appleToken({ sub: `apple.${unique()}`, email }) });
  assert.equal(other.status, 409);
  // The first one still finds its account.
  assert.equal((await apple(on.base, { identityToken: appleToken({ sub: first, email }) })).status, 200);
});

test('never takes over an account by an address Apple does not vouch for', async () => {
  const c = await new Client(on.base).signup('Someone');
  const r = await apple(on.base, { identityToken: appleToken({ sub: `apple.${unique()}`, email: c.email, email_verified: 'false' }) });
  assert.equal(r.status, 409);
});

test('refuses a token that is not good, and one meant for another app', async () => {
  assert.equal((await apple(on.base, { identityToken: 'nope' })).status, 401);
  assert.equal((await apple(on.base, { identityToken: appleToken({ sub: unique(), email: 'x@y.co', aud: 'com.other.app' }) })).status, 401);
  assert.equal((await apple(on.base, {})).status, 400);
});

test('without an email there is nothing to make an account with', async () => {
  const r = await apple(on.base, { identityToken: appleToken({ sub: `apple.${unique()}`, email_verified: undefined }) });
  assert.equal(r.status, 400);
  // Nor with one Apple doesn't vouch for: it would hold the address against its owner.
  const u = await apple(on.base, { identityToken: appleToken({ sub: `apple.${unique()}`, email: `${unique()}@x.co`, email_verified: 'false' }) });
  assert.equal(u.status, 400);
});
