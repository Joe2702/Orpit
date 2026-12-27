// Friends, the board, accountability partners and shared notes: who can reach
// whom, and that nobody is ever sent more than someone chose to show.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { startServer, Client, ADMIN, type Server } from './harness';

let server: Server;
let db: pg.Pool;
before(async () => {
  server = await startServer();
  db = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL });
});
after(async () => {
  server?.stop();
  await db?.end();
});

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const day = (n = 0) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const person = (name: string) => new Client(server.base).signup(name);
const friends = (c: Client) => c.call<Any>('/api/friends');
const idOf = async (c: Client) => String((await db.query('SELECT id FROM users WHERE email = $1', [c.email])).rows[0].id);
const refused = (p: Promise<unknown>, status: number, what?: string) => assert.rejects(p, what ? new RegExp(`→ ${status} .*${what}`) : new RegExp(`→ ${status} `));

/** Two people who are friends, and each one's id. */
async function twoFriends(a = 'Nour', b = 'Omar') {
  const x = await person(a);
  const y = await person(b);
  await y.call('/api/friends/ask', 'POST', { code: (await friends(x)).code });
  const [xi, yi] = [await idOf(x), await idOf(y)];
  await x.call(`/api/friends/${yi}/accept`, 'POST');
  return { x, y, xi, yi };
}

test('a code only lets someone ask: friends once the other says yes', async () => {
  const a = await person('Nour');
  const b = await person('Omar');
  const code = (await friends(a)).code as string;
  assert.match(code, /^[2-9A-HJ-NP-Z]{8}$/);
  assert.equal((await friends(a)).code, code, 'the same one each time');

  assert.deepEqual(await b.call(`/api/friends/code/${code.toLowerCase()}`), { name: 'Nour', avatar: null, self: false, friends: false });
  const r = await b.call<Any>('/api/friends/ask', 'POST', { code: `${code.slice(0, 4)}-${code.slice(4)}` });
  assert.equal(r.status, 'asked');
  assert.deepEqual(r.asked.map((x: Any) => x.name), ['Nour']);
  assert.deepEqual(r.friends, []);
  assert.equal((await a.call<Any>('/api/friends/news')).asks, 1);
  assert.equal((await a.call<Any>('/api/friends/board')).rows.length, 1, 'only themselves until then');

  const bi = await idOf(b);
  const yes = await a.call<Any>(`/api/friends/${bi}/accept`, 'POST');
  assert.deepEqual(yes.friends.map((x: Any) => x.name), ['Omar']);
  assert.ok(!JSON.stringify(yes).includes(b.email), 'an email address is never sent');
  assert.equal((await b.call<Any>('/api/friends/news')).joined, 1);
  await b.call('/api/friends/seen', 'POST');
  assert.equal((await b.call<Any>('/api/friends/news')).joined, 0);

  await refused(a.call('/api/friends/ask', 'POST', { code }), 400, 'your own');
  await refused(a.call('/api/friends/ask', 'POST', { code: 'ZZZZZZZZ' }), 404);
  await refused(a.call('/api/friends/ask', 'POST', { pass: 'made-up' }), 404);
  // A new code ends the old one.
  assert.notEqual((await a.call<Any>('/api/friends/code', 'POST')).code, code);
  const c = await person('Mona');
  await refused(c.call('/api/friends/ask', 'POST', { code }), 404);
});

test('asking each other is a yes from both; a no stays a no', async () => {
  const a = await person('A');
  const b = await person('B');
  const [ac, bc] = [(await friends(a)).code, (await friends(b)).code];
  await a.call('/api/friends/ask', 'POST', { code: bc });
  assert.equal((await b.call<Any>('/api/friends/ask', 'POST', { code: ac })).status, 'friends');

  const c = await person('C');
  await c.call('/api/friends/ask', 'POST', { code: ac });
  const ci = await idOf(c);
  assert.deepEqual((await a.call<Any>(`/api/friends/${ci}/decline`, 'POST')).asks, []);
  // Asking again doesn't bring it back, and they aren't told.
  assert.equal((await c.call<Any>('/api/friends/ask', 'POST', { code: ac })).status, 'asked');
  assert.deepEqual((await friends(a)).asks, []);
  await refused(a.call(`/api/friends/${ci}/accept`, 'POST'), 404);
  // Nor can someone accept their own request.
  await refused(c.call(`/api/friends/${await idOf(a)}/accept`, 'POST'), 404);
});

test('the board has only what each person shows, and never money', async () => {
  const { x, y, xi, yi } = await twoFriends();
  for (const c of [x, y]) {
    const id = await idOf(c);
    await db.query('UPDATE habits SET since = $2::date WHERE user_id = $1', [id, day(-10)]);
    await db.query(`INSERT INTO habit_checkins (habit_id, user_id, day) SELECT h.id, h.user_id, d::date FROM habits h, generate_series($2::date, $3::date, '1 day') d WHERE h.user_id = $1`, [id, day(-3), day(-1)]);
    await db.query(`INSERT INTO workouts (user_id, name, dur, ts) VALUES ($1,'Run',30, now() - interval '1 day')`, [id]);
    await db.query('INSERT INTO steps (user_id, day, count) VALUES ($1,$2,8000),($1,$3,4000)', [id, day(-2), day(-1)]);
    await db.query(`INSERT INTO nights (user_id, hours, quality, bed_h, wake_h, ts) VALUES ($1,8.5,4,23,7,now() - interval '1 day')`, [id]);
  }
  const row = async (c: Client, id: string, q = '') => (await c.call<Any>(`/api/friends/board${q}`)).rows.find((r: Any) => r.id === id);

  // Nobody has chosen anything yet, so there's nothing.
  assert.deepEqual((await row(x, yi)).parts, {});
  assert.equal((await row(x, yi)).score, null);

  await y.call('/api/friends/me', 'PATCH', { shows: ['habits', 'finances', 'steps'] });
  const r = await row(x, yi);
  assert.deepEqual(Object.keys(r.parts), ['habits', 'steps']);
  assert.equal(r.parts.steps.pct, 75);
  assert.equal(r.parts.habits.pct, 50, 'three of the last six days');
  assert.equal(r.streak, 3);
  assert.equal(r.score, 63);
  assert.equal(r.parts.habits.week.length, 7);
  assert.equal((await row(x, yi, '?days=30')).parts.habits.pct, 30, 'ten days since they began');

  // Taken back, it's gone on the next look.
  await y.call('/api/friends/me', 'PATCH', { shows: ['workouts', 'sleep'] });
  const w = await row(x, yi);
  assert.deepEqual(Object.keys(w.parts), ['workouts', 'sleep']);
  assert.equal(w.streak, 0, 'the run is of habits, which they no longer show');
  assert.equal(w.parts.sleep.pct, 100);

  // First is whoever kept more of their plan; someone else's friend sees none of it.
  await x.call('/api/friends/me', 'PATCH', { shows: ['steps'] });
  assert.deepEqual((await x.call<Any>('/api/friends/board')).rows.map((q: Any) => q.score != null), [true, true]);
  const z = await person('Stranger');
  assert.deepEqual((await z.call<Any>('/api/friends/board')).rows.map((q: Any) => q.me), [true]);
  await refused(z.call(`/api/friends/${xi}/cheer`, 'POST'), 404);

  // One cheer a day, however often it's tapped.
  await x.call(`/api/friends/${yi}/cheer`, 'POST');
  await x.call(`/api/friends/${yi}/cheer`, 'POST');
  assert.equal((await row(x, yi)).cheered, true);
  assert.equal((await y.call<Any>('/api/friends/news')).cheers, 1);
  assert.deepEqual((await friends(y)).cheers.map((q: Any) => [q.name, q.fresh]), [['Nour', true]]);
});

test('contacts: only people who let themselves be found, and the list is not kept', async () => {
  const a = await person('Finder');
  const b = await person('ByNumber');
  const c = await person('ByEmail');
  const d = await person('Hidden');
  const n = () => `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const [pb, pd] = [n(), n()];
  assert.equal((await b.call<Any>('/api/friends/me', 'PATCH', { phone: pb })).phoneHint, pb.slice(-3));
  await c.call('/api/friends/me', 'PATCH', { findEmail: true });
  const look = () => a.call<Any>('/api/friends/match', 'POST', { phones: [pb, pd, 'nonsense'], emails: [c.email.toUpperCase(), d.email] });

  // An address nobody has confirmed proves nothing, so it finds no one.
  assert.deepEqual((await look()).matches.map((m: Any) => m.name), ['ByNumber']);
  await db.query('UPDATE users SET email_verified = TRUE WHERE email = ANY($1::text[])', [[c.email, d.email]]);
  const got = (await look()).matches;
  assert.deepEqual(got.map((m: Any) => [m.name, m.via, m.state]).sort(), [['ByEmail', c.email, 'new'], ['ByNumber', pb, 'new']]);
  assert.ok(got.every((m: Any) => !('id' in m)), 'no id to count up from');

  // The number isn't in the database, whole.
  const kept = JSON.stringify((await db.query('SELECT * FROM friend_prefs')).rows);
  assert.ok(!kept.includes(pb.slice(1)) && !kept.includes(pd.slice(1)));

  // The pass asks that one person, and only for whoever was given it.
  const pass = got.find((m: Any) => m.name === 'ByNumber').pass;
  await refused(d.call('/api/friends/ask', 'POST', { pass }), 404);
  assert.equal((await a.call<Any>('/api/friends/ask', 'POST', { pass })).status, 'asked');
  assert.equal((await look()).matches.find((m: Any) => m.name === 'ByNumber').state, 'asked');

  // A number two people gave finds neither, and one taken back finds nobody.
  await d.call('/api/friends/me', 'PATCH', { phone: pb });
  assert.deepEqual((await look()).matches.map((m: Any) => m.name), ['ByEmail']);
  await d.call('/api/friends/me', 'PATCH', { phone: null });
  await b.call('/api/friends/me', 'PATCH', { phone: null });
  assert.deepEqual((await look()).matches.map((m: Any) => m.name), ['ByEmail']);
  await refused(b.call('/api/friends/me', 'PATCH', { phone: '0100123' }), 400);
});

test('partners: a friend asked and accepted, one at a time', async () => {
  const { x, y, xi, yi } = await twoFriends();
  const z = await person('Zein');
  await refused(x.call('/api/partner/ask', 'POST', { id: await idOf(z) }), 404);
  await refused(x.call('/api/partner/answer', 'POST', { id: yi, yes: true }), 404);

  await x.call('/api/partner/ask', 'POST', { id: yi, shares: { habits: 3, finances: 9, made_up: 2 } });
  assert.equal((await y.call<Any>('/api/friends/news')).partnerAsks, 1);
  const wait = await y.call<Any>('/api/partner?v=2');
  assert.deepEqual(wait.asks.map((q: Any) => q.name), ['Nour']);
  assert.equal(wait.partner, null, 'nothing is shown before a yes');
  await y.call('/api/partner/answer', 'POST', { id: xi, yes: true, shares: { workouts: 1, steps: 2 } });

  // No date of birth is asked of friends.
  const px = (await x.call<Any>('/api/partner?v=2')).partner;
  const py = (await y.call<Any>('/api/partner?v=2')).partner;
  assert.equal(px.name, 'Omar');
  assert.deepEqual(px.cards.map((c: Any) => [c.module, c.level, 'nums' in c]), [['workouts', 1, false], ['steps', 2, true]]);
  assert.deepEqual(py.cards.map((c: Any) => c.module), ['habits'], 'a level that isn’t one shares nothing');
  assert.equal(px.chat.open, true);
  // An app from before steps isn't sent a card it can't draw.
  const old = await x.call<Any>('/api/partner');
  assert.equal(old.eligible, true);
  assert.deepEqual(old.partner.cards.map((c: Any) => c.module), ['workouts']);

  // Comments need the other's leave; messages are open until either closes them.
  await refused(x.call('/api/partner/note', 'POST', { module: 'workouts', body: 'Go!' }), 403);
  await y.call('/api/partner/note', 'POST', { module: 'habits', body: 'Nice week' });
  await y.call('/api/partner/note', 'POST', { body: 'Gym at 7?' });
  assert.equal((await x.call<Any>('/api/friends/news')).messages, 2);
  await x.call('/api/partner/share', 'PATCH', { module: 'chat', on: false });
  assert.equal((await x.call<Any>('/api/friends/news')).messages, 1);
  await refused(y.call('/api/partner/note', 'POST', { body: 'Hello?' }), 403);

  // One at a time.
  await z.call('/api/friends/ask', 'POST', { code: (await friends(x)).code });
  await x.call(`/api/friends/${await idOf(z)}/accept`, 'POST');
  await refused(x.call('/api/partner/ask', 'POST', { id: await idOf(z) }), 400, 'already have');
  await z.call('/api/partner/ask', 'POST', { id: xi });
  await refused(x.call('/api/partner/answer', 'POST', { id: await idOf(z), yes: true }), 409);

  // Ending it leaves them friends, who can choose each other again.
  await x.call('/api/partner/end', 'POST');
  assert.equal((await y.call<Any>('/api/partner?v=2')).partner, null);
  assert.equal((await friends(y)).friends.length, 1);
  await y.call('/api/partner/ask', 'POST', { id: xi });
  assert.equal((await x.call<Any>('/api/partner/ask', 'POST', { id: yi })).status, 'partners');
});

test('a partner’s run isn’t broken by today not being done yet', async () => {
  const { x, y, yi } = await twoFriends();
  await db.query(`INSERT INTO habit_checkins (habit_id, user_id, day) SELECT (SELECT id FROM habits WHERE user_id = $1 ORDER BY id LIMIT 1), $1, d::date FROM generate_series($2::date, $3::date, '1 day') d`, [yi, day(-4), day(-1)]);
  await y.call('/api/partner/ask', 'POST', { id: await idOf(x), shares: { habits: 2 } });
  await x.call('/api/partner/answer', 'POST', { id: yi, yes: true });
  const card = (await x.call<Any>('/api/partner?v=2')).partner.cards[0];
  assert.deepEqual([card.streak, card.today, card.nums.week], [4, false, 4]);
});

test('two strangers old enough can still be matched by the apps that have it, whatever their ids', async () => {
  const people = await Promise.all(Array.from({ length: 2 }, (_, i) => person(`S${i}`)));
  for (const p of people) await p.call('/api/partner/me', 'PATCH', { dob: '1990-01-01' });
  await refused((await person('Young')).call('/api/partner/find', 'POST', { want: 'any' }), 403);
  await people[0].call('/api/partner/find', 'POST', { want: 'any' });
  assert.equal((await people[1].call<Any>('/api/partner/find', 'POST', { want: 'any' })).matched, true);
});

test('shared notes: the people chosen can read and reply, and only the owner can change it', async () => {
  const { x, y, yi } = await twoFriends();
  const z = await person('Zein');
  const zi = await idOf(z);
  const page = { body: 'Plan for the week\nRun on Monday', typeface: 'hand', paper: 'teal', strokes: [{ t: 'pen', c: 'coral', w: 6, p: [10, 10, 50, 60] }] };
  // Zein isn't a friend, so isn't put on the list.
  const made = await x.call<Any>('/api/shared-notes', 'POST', { ...page, day: day(), people: [yi, zi] });
  assert.deepEqual(made.notes[0].people.map((p: Any) => p.name), ['Omar']);
  await refused(z.call(`/api/shared-notes/${made.id}`), 404);
  assert.deepEqual((await z.call<Any>('/api/shared-notes')).notes, []);

  assert.equal((await y.call<Any>('/api/friends/news')).notes, 1);
  const seen = (await y.call<Any>('/api/shared-notes')).notes[0];
  assert.deepEqual([seen.mine, seen.ownerName, seen.fresh, seen.marks, seen.people], [false, 'Nour', true, 1, null]);
  const open = await y.call<Any>(`/api/shared-notes/${made.id}`);
  assert.deepEqual([open.body, open.typeface, open.paper, open.strokes.length], [page.body, 'hand', 'teal', 1]);
  assert.equal((await y.call<Any>('/api/friends/news')).notes, 0);
  assert.equal((await x.call<Any>('/api/shared-notes')).notes[0].people[0].seen, true);

  await y.call(`/api/shared-notes/${made.id}/replies`, 'POST', { body: 'I’m in for Monday' });
  assert.equal((await x.call<Any>('/api/friends/news')).notes, 1);
  await refused(y.call(`/api/shared-notes/${made.id}`, 'PUT', { body: 'Mine now' }), 404);
  await refused(z.call(`/api/shared-notes/${made.id}/replies`, 'POST', { body: 'Hi' }), 404);

  // It's a copy: the journal's own page changing doesn't change it. Sharing the page again does, in place.
  await x.call(`/api/pages/${day()}`, 'PUT', { body: 'Plan for the week\nPrivate thoughts' });
  assert.ok(!(await y.call<Any>(`/api/shared-notes/${made.id}`)).body.includes('Private'));
  const again = await x.call<Any>('/api/shared-notes', 'POST', { body: 'New plan', day: day(), people: [yi] });
  assert.equal(again.id, made.id);
  assert.equal(again.notes.length, 1);
  assert.equal((await y.call<Any>('/api/friends/news')).notes, 1);

  // Off the list, it's gone for them; removing the friend does the same for every note.
  await x.call(`/api/shared-notes/${made.id}`, 'PUT', { people: [] });
  await refused(y.call(`/api/shared-notes/${made.id}`), 404);
  await x.call(`/api/shared-notes/${made.id}`, 'PUT', { people: [yi] });
  const own = await x.call<Any>('/api/shared-notes', 'POST', { title: 'Shopping', body: 'Oats', people: [yi] });
  assert.equal((await y.call<Any>('/api/shared-notes')).notes.length, 2);
  assert.deepEqual((await y.call<Any>(`/api/shared-notes/${own.id}`, 'DELETE')).notes.map((n: Any) => n.id), [made.id]);
  assert.equal((await x.call<Any>('/api/shared-notes')).notes.length, 2, 'leaving one doesn’t delete it');
  await y.call(`/api/friends/${await idOf(x)}`, 'DELETE');
  assert.deepEqual((await y.call<Any>('/api/shared-notes')).notes, []);
  await refused(y.call(`/api/shared-notes/${made.id}`), 404);
  await refused(x.call('/api/shared-notes', 'POST', { body: '   ', people: [yi] }), 400);
  assert.equal((await x.call<Any>('/api/export')).sharedNotes.length, 2);
});

test('blocking and reporting end everything, and neither can find the other again', async () => {
  const { x, y, xi, yi } = await twoFriends();
  const code = (await friends(x)).code;
  await x.call('/api/partner/ask', 'POST', { id: yi });
  await y.call('/api/partner/answer', 'POST', { id: xi, yes: true });
  await y.call('/api/partner/note', 'POST', { body: 'something unkind' });
  // Only about someone they know.
  await refused((await person('Nobody')).call(`/api/friends/${yi}/report`, 'POST', { reason: 'spam' }), 404);

  const after = await x.call<Any>(`/api/friends/${yi}/report`, 'POST', { reason: 'harassment', detail: 'Rude' });
  assert.deepEqual(after.friends, []);
  assert.equal((await y.call<Any>('/api/partner?v=2')).partner, null);
  await refused(y.call('/api/friends/ask', 'POST', { code }), 404);
  await refused(y.call(`/api/friends/code/${code}`), 404);
  const r = await fetch(`${server.base}/api/admin/partner-reports`, { headers: { authorization: `Bearer ${x.token}`, 'x-admin-password': ADMIN } });
  const mine = ((await r.json()) as Any).reports.find((q: Any) => q.reporterEmail === x.email);
  assert.deepEqual([mine.reason, mine.detail, mine.accusedName], ['harassment', 'Rude', 'Omar']);
  assert.match(mine.transcript, /something unkind/);

  // Unblocked, they can start again.
  assert.deepEqual((await x.call<Any>('/api/friends/blocked')).people.map((p: Any) => p.name), ['Omar']);
  await x.call(`/api/friends/blocked/${yi}`, 'DELETE');
  assert.equal((await y.call<Any>('/api/friends/ask', 'POST', { code })).status, 'asked');
});

test('deleting an account takes its friends, notes and requests with it', async () => {
  const { x, y, yi } = await twoFriends();
  await x.call('/api/shared-notes', 'POST', { body: 'Hello', people: [yi] });
  await x.call('/api/me', 'DELETE', { password: 'long-enough-password' });
  assert.deepEqual((await friends(y)).friends, []);
  assert.deepEqual((await y.call<Any>('/api/shared-notes')).notes, []);
});
