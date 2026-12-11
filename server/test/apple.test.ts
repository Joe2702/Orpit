// Checking a Sign in with Apple identity token (src/apple.ts), with a key made
// here and a stand-in for Apple's key list: no network, no database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { AppleKeys, AppleTokenError, appleClientIds, appleName, verifyAppleToken, type AppleJwk } from '../src/apple';

const pair = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const apple = pair();
const stranger = pair();
const jwk = (k: KeyObject, kid: string): AppleJwk => ({ ...(k.export({ format: 'jwk' }) as { kty: string; n: string; e: string }), kid, alg: 'RS256', use: 'sig' });

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
/** A token as Apple would make it, signed with `key`. */
function token(claims: Record<string, unknown>, { key = apple.privateKey, kid = 'k1', alg = 'RS256' } = {}) {
  const head = `${b64({ alg, kid })}.${b64(claims)}`;
  return `${head}.${sign('RSA-SHA256', Buffer.from(head), key).toString('base64url')}`;
}
const NOW = Date.UTC(2026, 11, 11, 12);
const good = (extra: Record<string, unknown> = {}) => ({
  iss: 'https://appleid.apple.com',
  aud: 'com.orbit.app',
  sub: '001234.abcdef.1234',
  iat: NOW / 1000 - 10,
  exp: NOW / 1000 + 600,
  email: 'Someone@privaterelay.appleid.com',
  email_verified: 'true',
  is_private_email: 'true',
  ...extra,
});
const ids = ['com.orbit.app', 'app.orpit.web'];
const keysFor = (list: AppleJwk[]) => {
  let calls = 0;
  const keys = new AppleKeys(async () => {
    calls++;
    return list;
  });
  return { keys, calls: () => calls };
};
const check = (t: string, keys: AppleKeys) => verifyAppleToken(t, { clientIds: ids, keys, now: NOW });

test('a good token gives the person, with the relay address marked', async () => {
  const { keys } = keysFor([jwk(apple.publicKey, 'k1')]);
  const who = await check(token(good()), keys);
  assert.deepEqual(who, { sub: '001234.abcdef.1234', email: 'someone@privaterelay.appleid.com', emailVerified: true, privateEmail: true });
});

test('booleans and an audience list are read the same as strings', async () => {
  const { keys } = keysFor([jwk(apple.publicKey, 'k1')]);
  const who = await check(token(good({ aud: ['other', 'app.orpit.web'], email_verified: true, is_private_email: false, email: 'a@b.co' })), keys);
  assert.equal(who.emailVerified, true);
  assert.equal(who.privateEmail, false);
});

test('an unverified or missing email is reported as such', async () => {
  const { keys } = keysFor([jwk(apple.publicKey, 'k1')]);
  assert.equal((await check(token(good({ email_verified: 'false' })), keys)).emailVerified, false);
  const none = await check(token(good({ email: undefined, email_verified: undefined })), keys);
  assert.equal(none.email, null);
  assert.equal(none.emailVerified, false);
});

test('refuses tokens that are not Apple’s, not ours, or not current', async () => {
  const { keys } = keysFor([jwk(apple.publicKey, 'k1')]);
  const refused = async (t: string) => assert.rejects(check(t, keys), AppleTokenError);
  await refused(token(good({ aud: 'com.someone.else' })));
  await refused(token(good({ iss: 'https://accounts.google.com' })));
  await refused(token(good({ exp: NOW / 1000 - 120 })));
  await refused(token(good({ iat: NOW / 1000 + 3600 })));
  await refused(token(good({ sub: '' })));
  // Signed by another key under Apple's key id.
  await refused(token(good(), { key: stranger.privateKey }));
  // Picking its own algorithm.
  await refused(token(good(), { alg: 'HS256' }));
  await refused(`${b64({ alg: 'none', kid: 'k1' })}.${b64(good())}.`);
  // A payload changed after signing.
  const [h, , s] = token(good()).split('.');
  await refused(`${h}.${b64(good({ sub: 'someone-else' }))}.${s}`);
  await refused('not-a-token');
});

test('a minute of clock skew is allowed', async () => {
  const { keys } = keysFor([jwk(apple.publicKey, 'k1')]);
  await check(token(good({ exp: NOW / 1000 - 30 })), keys);
});

test('keys are fetched once, and an unknown key id refetches at most once a minute', async () => {
  const { keys, calls } = keysFor([jwk(apple.publicKey, 'k1')]);
  await check(token(good()), keys);
  await check(token(good()), keys);
  assert.equal(calls(), 1);
  await assert.rejects(check(token(good(), { kid: 'rotated' }), keys), AppleTokenError);
  await assert.rejects(check(token(good(), { kid: 'rotated' }), keys), AppleTokenError);
  assert.equal(calls(), 1, 'a forged key id must not make us ask Apple every time');
});

test('a key Apple has rotated in is found by refetching', async () => {
  let list = [jwk(apple.publicKey, 'k1')];
  const keys = new AppleKeys(async () => list, 12 * 3600_000, 0);
  await check(token(good()), keys);
  const next = pair();
  list = [jwk(apple.publicKey, 'k1'), jwk(next.publicKey, 'k2')];
  await check(token(good(), { key: next.privateKey, kid: 'k2' }), keys);
});

test('failing to reach Apple is not mistaken for a bad token', async () => {
  const keys = new AppleKeys(async () => {
    throw new Error('offline');
  });
  await assert.rejects(check(token(good()), keys), (e) => !(e instanceof AppleTokenError));
});

test('client ids come from a comma list, and none means off', () => {
  assert.deepEqual(appleClientIds({ APPLE_CLIENT_IDS: ' com.orbit.app , app.orpit.web ,' }), ['com.orbit.app', 'app.orpit.web']);
  assert.deepEqual(appleClientIds({}), []);
});

test('the first sign-in’s name, from either shape the apps send', () => {
  assert.equal(appleName({ name: '  Youssef  ' }), 'Youssef');
  assert.equal(appleName({ givenName: 'Youssef', familyName: 'M' }), 'Youssef M');
  assert.equal(appleName({}), '');
  assert.equal(appleName({ name: 'x'.repeat(200) }).length, 80);
});

test('when Apple’s key list fails to come, the keys in hand keep working, retried a minute later', async () => {
  let calls = 0;
  // A TTL already passed on every check, so each one wants a refetch.
  const keys = new AppleKeys(async () => {
    if (calls++ === 0) return [jwk(apple.publicKey, 'k1')];
    throw new Error('Apple is down');
  }, -1);
  for (let i = 0; i < 3; i++) assert.equal((await check(token(good()), keys)).sub, '001234.abcdef.1234');
  assert.equal(calls, 2, 'one failed refetch, then none until the minute is up');
});

test('one malformed key in the list doesn’t lose the others', async () => {
  const { keys } = keysFor([{ kty: 'RSA', kid: 'bad', n: '!!', e: '??' }, jwk(apple.publicKey, 'k1')]);
  assert.equal((await check(token(good()), keys)).sub, '001234.abcdef.1234');
});
