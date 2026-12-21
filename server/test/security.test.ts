// Signing in and staying signed in: who a password change signs out, how many
// guesses anyone gets, and what happens to an entry sent twice or sent while
// the database is out of reach.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import { startServer, Client, type Server } from './harness';

const PW = 'long-enough-password';
const NEW_PW = 'another-long-password';
let server: Server;
let db: pg.Pool;
before(async () => {
  // RENDER makes the server read the visitor's address from the header the host
  // sets, which lets each test here come from an address of its own.
  server = await startServer({ RENDER: 'true' });
  db = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
});
after(async () => {
  server?.stop();
  await db?.end();
});

let nextIp = 1;
const ip = () => `198.51.100.${nextIp++}`;
interface Answer {
  status: number;
  body: any;
  headers: Headers;
}
async function send(path: string, o: { method?: string; body?: unknown; token?: string; from?: string; headers?: Record<string, string>; base?: string } = {}): Promise<Answer> {
  const r = await fetch((o.base || server.base) + path, {
    method: o.method || (o.body === undefined ? 'GET' : 'POST'),
    headers: {
      'content-type': 'application/json',
      ...(o.from ? { 'cf-connecting-ip': o.from } : {}),
      ...(o.token ? { authorization: `Bearer ${o.token}` } : {}),
      ...o.headers,
    },
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
}
/** Each account signs up from its own address, so sign-ups never count against each other. */
async function account(): Promise<{ email: string; token: string; state: any }> {
  const email = `s${Date.now()}${Math.random().toString(36).slice(2, 8)}@test.dev`;
  const r = await send('/api/auth/signup', { body: { email, password: PW, name: 'Sam' }, from: ip() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { email, token: r.body.token, state: r.body.state };
}
const login = (email: string, password: string, from = ip()) => send('/api/auth/login', { body: { email, password }, from });
const works = async (token: string) => (await send('/api/state', { token })).status === 200;
const resetToken = (to: string) => {
  const mail = server.outbox().filter((m) => m.to === to && m.tag === 'reset').at(-1);
  assert.ok(mail, 'a reset email was sent');
  return /reset\?token=([0-9a-f]{64})/.exec(mail!.html)![1];
};

test('changing the password signs every other device out, and this one stays', async () => {
  const a = await account();
  const other = (await login(a.email, PW)).body.token;
  assert.equal((await send('/api/me/password', { token: a.token, body: { current: 'wrong-password', next: NEW_PW } })).status, 401);
  assert.ok(await works(other), 'a wrong guess changes nothing');

  const r = await send('/api/me/password', { token: a.token, body: { current: PW, next: NEW_PW } });
  assert.equal(r.status, 200);
  assert.ok(!(await works(other)), 'the other device is signed out');
  assert.ok(!(await works(a.token)), 'so is the old sign-in here');
  assert.ok(await works(r.body.token), 'and the new one works');
  assert.equal((await login(a.email, PW)).status, 401);
  assert.equal((await login(a.email, NEW_PW)).status, 200);
});

test('a reset signs the other devices out, and keeps you in even after "Sign out other devices"', async () => {
  const a = await account();
  const out = await send('/api/me/signout-others', { token: a.token, body: {} });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  await send('/api/auth/request-reset', { body: { email: a.email }, from: ip() });
  const r = await send('/api/auth/reset-password', { body: { token: resetToken(a.email), password: NEW_PW }, from: ip() });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(await works(r.body.token), 'the sign-in the reset gives works');
  assert.ok(!(await works(out.body.token)), 'the one from before is over');
  assert.equal((await send('/api/state', { token: r.body.token })).body.profile.emailVerified, true, 'the link proved the inbox is theirs');
});

test('a password change cancels a reset link already sent', async () => {
  const a = await account();
  await send('/api/auth/request-reset', { body: { email: a.email }, from: ip() });
  const link = resetToken(a.email);
  await send('/api/me/password', { token: a.token, body: { current: PW, next: NEW_PW } });
  assert.equal((await send('/api/auth/reset-password', { body: { token: link, password: 'a-third-password' }, from: ip() })).status, 400);
});

test('the email can’t go blank, and saving a name doesn’t un-confirm it', async () => {
  const a = await account();
  await db.query('UPDATE users SET email_verified = TRUE WHERE email = $1', [a.email]);
  const patch = (body: unknown) => send('/api/me', { method: 'PATCH', token: a.token, body });
  for (const email of ['', '   ', 'not-an-address']) assert.equal((await patch({ email })).status, 400, `"${email}" is refused`);

  const named = await patch({ name: 'Samira', email: ` ${a.email.toUpperCase()} ` });
  assert.equal(named.body.profile.name, 'Samira');
  assert.equal(named.body.profile.emailVerified, true, 'the same address is still confirmed');

  const moved = await patch({ email: `new-${a.email}` });
  assert.equal(moved.body.profile.email, `new-${a.email}`);
  assert.equal(moved.body.profile.emailVerified, false, 'a new one has to be confirmed');
});

test('someone with no password can delete the account and set one, without being asked for it', async () => {
  const a = await account();
  assert.equal(a.state.profile.hasPassword, true);
  assert.equal((await send('/api/me', { method: 'DELETE', token: a.token, body: { password: '' } })).status, 400, 'an account with a password does ask');

  // As a Google or Apple sign-up leaves it.
  await db.query('UPDATE users SET password_hash = NULL WHERE email = $1', [a.email]);
  assert.equal((await send('/api/state', { token: a.token })).body.profile.hasPassword, false);
  const set = await send('/api/me/password', { token: a.token, body: { current: '', next: NEW_PW } });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal((await login(a.email, NEW_PW)).status, 200);

  const b = await account();
  await db.query('UPDATE users SET password_hash = NULL WHERE email = $1', [b.email]);
  assert.equal((await send('/api/me', { method: 'DELETE', token: b.token, body: { password: '' } })).status, 200);
  assert.ok(!(await works(b.token)));
});

test('ten wrong passwords from one place are all anyone gets, and the owner elsewhere isn’t locked out', async () => {
  const a = await account();
  const guesser = ip();
  const tries = await Promise.all(Array.from({ length: 14 }, () => login(a.email, 'guess-guess', guesser)));
  assert.equal(tries.filter((r) => r.status === 401).length, 10, 'a burst sent at once can’t slip past the limit');
  assert.equal(tries.filter((r) => r.status === 429).length, 4);
  assert.equal((await login(a.email, PW, guesser)).status, 429);
  assert.equal((await login(a.email, PW)).status, 200, 'the owner, from their own phone');
});

test('people sharing one address don’t use up each other’s tries', async () => {
  const campus = ip();
  const [a, b] = [await account(), await account()];
  for (let i = 0; i < 10; i++) await login(a.email, 'guess-guess', campus);
  assert.equal((await login(a.email, PW, campus)).status, 429);
  assert.equal((await login(b.email, PW, campus)).status, 200);
});

test('signing in correctly clears the count', async () => {
  const a = await account();
  const home = ip();
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 8; i++) assert.equal((await login(a.email, 'guess-guess', home)).status, 401);
    assert.equal((await login(a.email, PW, home)).status, 200);
  }
});

test('an address the visitor makes up is not believed', async () => {
  const a = await account();
  const real = ip();
  let last = 0;
  for (let i = 0; i < 12; i++)
    last = (await send('/api/auth/login', { body: { email: a.email, password: 'guess-guess' }, from: real, headers: { 'x-forwarded-for': `203.0.113.${i}` } })).status;
  assert.equal(last, 429);
});

test('crash reports and reset emails are limited', async () => {
  const from = ip();
  const seen = new Set<number>();
  for (let i = 0; i < 65; i++) seen.add((await send('/api/client-error', { body: { message: `boom ${i}` }, from })).status);
  assert.ok(seen.has(429), 'one address can’t fill the database with reports');

  const a = await account();
  let status = 0;
  for (let i = 0; i < 6; i++) status = (await send('/api/auth/request-reset', { body: { email: a.email }, from: ip() })).status;
  assert.equal(status, 429, 'nor one inbox with links, from however many addresses');
  assert.equal(server.outbox().filter((m) => m.to === a.email && m.tag === 'reset').length, 5);
});

test('emails are written in the app’s language', async () => {
  for (const header of ['x-orpit-lang', 'x-orbit-lang']) {
    const a = await account();
    await send('/api/auth/request-reset', { body: { email: a.email }, from: ip(), headers: { [header]: 'ar' } });
    assert.match(server.outbox().filter((m) => m.to === a.email).at(-1)!.subject, /كلمة مرور/);
  }
  const b = await account();
  await send('/api/auth/request-reset', { body: { email: b.email }, from: ip(), headers: { 'x-orpit-lang': 'en' } });
  assert.match(server.outbox().filter((m) => m.to === b.email).at(-1)!.subject, /Reset your Orpit password/);
});

test('a sign-in in use is renewed before it runs out', async () => {
  const a = await account();
  assert.equal((await send('/api/state', { token: a.token })).headers.get('x-orpit-token'), null, 'a new one is left alone');
  const { uid, ver } = jwt.decode(a.token) as { uid: number; ver: number };
  const day = 86400;
  const now = Math.floor(Date.now() / 1000);
  const old = jwt.sign({ uid, ver, iat: now - 60 * day, exp: now + 30 * day }, 'test-secret');
  const renewed = (await send('/api/state', { token: old, headers: { origin: 'capacitor://localhost' } })).headers;
  const fresh = renewed.get('x-orpit-token');
  assert.ok(fresh, 'one two months old comes back with a new one');
  assert.match(renewed.get('access-control-expose-headers') || '', /x-orpit-token/i, 'which the phone app is allowed to read');
  assert.ok((jwt.decode(fresh!) as { exp: number }).exp > now + 80 * day);
  assert.ok(await works(fresh!));
  const over = jwt.sign({ uid, ver, iat: now - 100 * day, exp: now - day }, 'test-secret');
  assert.equal((await send('/api/state', { token: over })).status, 401);
});

test('an entry sent twice is saved once, and one still being saved isn’t called saved', async () => {
  const a = await account();
  const uid = (jwt.decode(a.token) as { uid: number }).uid;
  const catId = a.state.wCats[0].id;
  const log = (op: string) => send('/api/workouts', { token: a.token, body: { catId, dur: 30 }, headers: { 'x-orbit-op-id': op } });
  assert.equal((await log('op-1')).body.workouts.length, 1);
  assert.equal((await log('op-1')).body.workouts.length, 1, 'the same one again changes nothing');

  // The first try is still running: the app is told to come back.
  await db.query('INSERT INTO client_ops (op_id, user_id, done) VALUES ($1,$2,FALSE)', ['op-2', uid]);
  const early = await log('op-2');
  assert.equal(early.status, 503);
  assert.match(early.body.error, /^Starting up/, 'in the words the apps read as "keep it and try again"');
  // That try died with the server, long ago: this one takes over.
  await db.query(`UPDATE client_ops SET created_at = now() - interval '10 minutes' WHERE op_id = $1`, ['op-2']);
  assert.equal((await log('op-2')).body.workouts.length, 2);
  assert.equal((await log('op-2')).body.workouts.length, 2);

  // One the server refused can be put right and sent again.
  assert.equal((await send('/api/workouts', { token: a.token, body: { catId: '0', dur: 5 }, headers: { 'x-orbit-op-id': 'op-3' } })).status, 400);
  assert.equal((await log('op-3')).body.workouts.length, 3);
});

test('a database that stops answering is a "try again", not a sign-out or a hang', async () => {
  // A stand-in for the database that can be frozen: the connection stays open
  // and nothing comes back, which is what an overloaded one looks like.
  const target = new URL(process.env.TEST_DATABASE_URL!);
  let frozen = false;
  const pipes = new Set<net.Socket>();
  const proxy = net.createServer((inn) => {
    const out = net.connect(Number(target.port) || 5432, target.hostname);
    for (const [from, to] of [[inn, out], [out, inn]] as const) {
      pipes.add(from);
      from.on('data', (b) => void (frozen || to.write(b)));
      from.on('error', () => to.destroy());
      from.on('close', () => to.destroy());
    }
  });
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r));
  const through = new URL(target);
  through.hostname = '127.0.0.1';
  through.port = String((proxy.address() as net.AddressInfo).port);
  const slow = await startServer({ DATABASE_URL: through.toString(), DB_CONNECT_TIMEOUT_MS: '700', DB_QUERY_TIMEOUT_MS: '700' });
  try {
    const c = await new Client(slow.base).signup();
    const catId = c.state.wCats[0].id;
    frozen = true;
    const at = Date.now();
    const log = () => send('/api/workouts', { base: slow.base, token: c.token, body: { catId, dur: 30 }, headers: { 'x-orbit-op-id': 'frozen-1' } });
    const r = await log();
    assert.equal(r.status, 503);
    assert.match(r.body.error, /^Starting up/);
    assert.ok(Date.now() - at < 10_000, 'it answers rather than hanging');
    frozen = false;
    // Awake again: the same entry goes in, once.
    let ok = await log();
    for (let i = 0; i < 20 && ok.status === 503; i++) {
      await new Promise((d) => setTimeout(d, 300));
      ok = await log();
    }
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.workouts.length, 1);
  } finally {
    slow.stop();
    pipes.forEach((p) => p.destroy());
    proxy.close();
  }
});
