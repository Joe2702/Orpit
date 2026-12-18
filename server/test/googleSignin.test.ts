// POST /api/auth/google end to end: a real server and database, with Google's
// tokeninfo answers served from this machine (GOOGLE_TOKENINFO_URL, honoured
// only under NODE_ENV=test). A "credential" here is just the claims, encoded;
// the stub answers with them the way tokeninfo answers for a real ID token.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { startServer, Client, type Server } from './harness';
import type { AppState } from '../../web/src/types';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
function googleToken(claims: Record<string, unknown>) {
  return Buffer.from(
    JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID, email_verified: 'true', ...claims })
  ).toString('base64url');
}

let tokeninfo: HttpServer;
let on: Server;
let off: Server;
before(async () => {
  tokeninfo = createServer((req, res) => {
    const credential = new URL(req.url || '/', 'http://x').searchParams.get('id_token') || '';
    res.setHeader('content-type', 'application/json');
    try {
      res.end(JSON.stringify(JSON.parse(Buffer.from(credential, 'base64url').toString('utf8'))));
    } catch {
      // What tokeninfo says about a token it can't read.
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'invalid_token', error_description: 'Invalid Value' }));
    }
  });
  await new Promise<void>((r) => tokeninfo.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(tokeninfo.address() as AddressInfo).port}/tokeninfo`;
  on = await startServer({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_TOKENINFO_URL: url, NODE_ENV: 'test' });
  off = await startServer({ GOOGLE_CLIENT_ID: '' });
});
after(() => {
  on?.stop();
  off?.stop();
  tokeninfo?.close();
});

const unique = () => `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
async function google(base: string, body: Record<string, unknown>) {
  const r = await fetch(`${base}/api/auth/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: (await r.json()) as { token?: string; state?: AppState; error?: string } };
}
async function stateOf(token: string) {
  const r = await fetch(`${on.base}/api/state`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(r.status, 200);
  return (await r.json()) as AppState;
}
const login = (email: string, password = 'long-enough-password') =>
  fetch(`${on.base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
/** Confirm the account's address the way the emailed link does. */
async function verify(c: Client) {
  await c.call('/api/verify/send', 'POST');
  const mail = on.outbox().filter((m) => m.to === c.email && m.tag === 'verify').pop()!;
  const token = /verify\?token=([0-9a-f]+)/.exec(mail.html)![1];
  await c.call('/api/verify/confirm', 'POST', { token });
}

test('says so when Google sign-in is not configured', async () => {
  const r = await google(off.base, { credential: googleToken({ sub: unique(), email: `${unique()}@gmail.com` }) });
  assert.equal(r.status, 500);
  assert.equal(r.json.error, 'Google sign-in is not configured');
});

test('the first sign-in makes a seeded, verified account; the next finds it', async () => {
  const sub = unique();
  const email = `${unique()}@gmail.com`;
  const first = await google(on.base, { credential: googleToken({ sub, email, name: 'Sara A' }) });
  assert.equal(first.status, 200);
  const s = first.json.state!;
  assert.equal(s.profile.email, email);
  assert.equal(s.profile.emailVerified, true);
  assert.ok(s.habits.some((h) => h.locked), 'seeded like any new account');

  // Found by Google ID, even after the Google account's address changes.
  const again = await google(on.base, { credential: googleToken({ sub, email: `${unique()}@gmail.com` }) });
  assert.equal(again.status, 200);
  const s2 = await stateOf(again.json.token!);
  assert.equal(s2.profile.email, email);
  assert.equal(s2.habits.length, s.habits.length, 'not seeded twice');
});

test('links to an account whose address was confirmed, keeping its password and sessions', async () => {
  const c = await new Client(on.base).signup('Has a password');
  await verify(c);
  await c.call('/api/habits', 'POST', { name: 'Stretch', color: 'teal', target: 'Daily', days: '1111111' });
  const r = await google(on.base, { credential: googleToken({ sub: unique(), email: c.email.toUpperCase() }) });
  assert.equal(r.status, 200);
  const s = await stateOf(r.json.token!);
  assert.equal(s.profile.email, c.email);
  assert.ok(s.habits.some((h) => h.name === 'Stretch'));
  assert.equal((await login(c.email)).status, 200);
  await c.call('/api/state');
});

test('an address nobody confirmed: Google’s owner gets it, and whoever set that password is cut off', async () => {
  // Someone registers the owner's address first, with a password of their own,
  // and keeps the session it gave them.
  const squatter = await new Client(on.base).signup('Got there first');
  const sub = unique();
  const r = await google(on.base, { credential: googleToken({ sub, email: squatter.email }) });
  assert.equal(r.status, 200);
  assert.equal((await stateOf(r.json.token!)).profile.email, squatter.email);
  assert.equal((await login(squatter.email)).status, 401, 'their password no longer works');
  await assert.rejects(squatter.call('/api/state'), /401/, 'nor does their session');

  // The owner keeps signing in with Google, and can set a password in Settings.
  const again = await google(on.base, { credential: googleToken({ sub, email: squatter.email }) });
  assert.equal(again.status, 200);
  const owner = new Client(on.base);
  owner.token = again.json.token!;
  await owner.call('/api/me/password', 'POST', { next: 'the-owners-own-password' });
  assert.equal((await login(squatter.email, 'the-owners-own-password')).status, 200);
});

test('never takes over an account by an address Google does not vouch for', async () => {
  const c = await new Client(on.base).signup('Someone');
  for (const claim of ['false', undefined]) {
    const r = await google(on.base, { credential: googleToken({ sub: unique(), email: c.email, email_verified: claim }) });
    assert.equal(r.status, 409);
  }
  // Nothing changed: the password and the session still work.
  assert.equal((await login(c.email)).status, 200);
  await c.call('/api/state');

  // With no account there, it makes none: the address stays free for its owner.
  const email = `${unique()}@example.com`;
  const r = await google(on.base, { credential: googleToken({ sub: unique(), email, email_verified: 'false' }) });
  assert.equal(r.status, 401);
  const signup = await fetch(`${on.base}/api/auth/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'long-enough-password' }),
  });
  assert.equal(signup.status, 200);
});

test('never moves an account from one Google ID to another', async () => {
  const email = `${unique()}@gmail.com`;
  const first = unique();
  assert.equal((await google(on.base, { credential: googleToken({ sub: first, email }) })).status, 200);
  const other = await google(on.base, { credential: googleToken({ sub: unique(), email }) });
  assert.equal(other.status, 409);
  // The first one still finds its account.
  const back = await google(on.base, { credential: googleToken({ sub: first, email }) });
  assert.equal(back.status, 200);
  assert.equal((await stateOf(back.json.token!)).profile.email, email);
});

test('refuses a token that is not good, and one meant for another app', async () => {
  assert.equal((await google(on.base, {})).status, 400);
  assert.equal((await google(on.base, { credential: 'nope' })).status, 401);
  const email = `${unique()}@gmail.com`;
  assert.equal((await google(on.base, { credential: googleToken({ sub: unique(), email, aud: 'other.apps.googleusercontent.com' }) })).status, 401);
  assert.equal((await google(on.base, { credential: googleToken({ sub: unique(), email, iss: 'https://evil.example' }) })).status, 401);
});

test('two first sign-ins at once make one account', async () => {
  const sub = unique();
  const email = `${unique()}@gmail.com`;
  const both = await Promise.all([0, 1].map(() => google(on.base, { credential: googleToken({ sub, email }) })));
  for (const r of both) assert.ok(r.status === 200 || r.status === 409, `got ${r.status}`);
  const ok = both.filter((r) => r.status === 200);
  assert.ok(ok.length >= 1);
  for (const r of ok) assert.equal((await stateOf(r.json.token!)).profile.email, email);
});

test('the one-account-per-Google-ID index never stops the server starting', async () => {
  const db = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  const indexed = async () =>
    (await db.query(`SELECT 1 FROM pg_indexes WHERE indexname = 'users_google_id'`)).rowCount === 1;
  const shared = `shared-${unique()}`;
  try {
    assert.ok(await indexed(), 'made on a database without duplicates');
    // A database that already holds two accounts with one Google ID.
    await db.query('DROP INDEX users_google_id');
    for (const n of [1, 2])
      await db.query(`INSERT INTO users (email, password_hash, google_id) VALUES ($1, NULL, $2)`, [`dup${n}-${unique()}@test.dev`, shared]);
    const withDupes = await startServer();
    withDupes.stop();
    assert.ok(!(await indexed()), 'left out while duplicates exist');
    await db.query('DELETE FROM users WHERE google_id = $1', [shared]);
    const clean = await startServer();
    clean.stop();
    assert.ok(await indexed(), 'made once they are gone');
  } finally {
    await db.query('DELETE FROM users WHERE google_id = $1', [shared]);
    await db.query('CREATE UNIQUE INDEX IF NOT EXISTS users_google_id ON users(google_id) WHERE google_id IS NOT NULL');
    await db.end();
  }
});

test('confirms an account’s address with the Google account that has it, and only that one', async () => {
  const c = await new Client(on.base).signup();
  assert.equal(c.state.profile.emailVerified, false);
  const confirm = (claims: Record<string, unknown>) => c.call('/api/verify/google', 'POST', { credential: googleToken({ sub: unique(), ...claims }) });

  // Someone else's Google account, one Google won't vouch for, one made for another app: nothing changes.
  await assert.rejects(confirm({ email: `${unique()}@gmail.com` }), /400/);
  await assert.rejects(confirm({ email: c.email, email_verified: 'false' }), /400/);
  await assert.rejects(confirm({ email: c.email, aud: 'another-app' }), /401/);
  await c.call('/api/state');
  assert.equal(c.state.profile.emailVerified, false);

  await confirm({ email: c.email.toUpperCase() });
  assert.equal(c.state.profile.emailVerified, true);
  // The password still works: confirming isn't linking.
  assert.equal((await login(c.email)).status, 200);

  const anon = await fetch(`${on.base}/api/verify/google`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(anon.status, 401);
});
