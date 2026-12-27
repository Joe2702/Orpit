import express from 'express';
import { query, one, tx } from './db.js';
import { requireAuth, readNote, signNote, type AuthedRequest } from './auth.js';
import { rateLimit } from './limits.js';
import { wrapper } from './wrap.js';
import { cleanFitness } from './fitness.js';
import { STEP_GOAL } from './seed.js';
import { NAP_SQL, SLEEP_GOAL, cleanSleep, wakeDay } from './sleepRules.js';
import {
  addDays, cleanCode, cleanShows, dayIn, habitPart, newCode, overall, phoneKey, phoneOk, sleepPart, stepPart, workoutPart,
  type Area, type HabitRow, type Part,
} from './friendRules.js';
import { FRIEND_OF_ME, blocked, callerDay, disconnect, idOf, pair, todays } from './people.js';

// Friends: people who know each other, how they find each other, and the board
// that shows how much of their own plan each of them kept.
//
// Three rules everything here follows:
//
//   * Nobody is connected until both have said yes. A code, a link or a phone
//     number only gets someone as far as asking.
//   * A friend is sent figures, never entries, and only for the areas that
//     person chose to show. Money can't be chosen. It's worked out here, so
//     there is nothing for an app to filter, or to forget to.
//   * Being findable by a number or an address is off until someone turns it
//     on. The contacts another person's phone sends are looked up and dropped:
//     they're never stored, and never logged.

export const friendsRouter = express.Router();

const wrap = wrapper('[friends]');
const HOUR = 60 * 60 * 1000;
const MAX_FRIENDS = 200;
/** How many of someone's contacts are looked up at once: more than nearly anyone has. */
const MAX_PHONES = 4000;
const MAX_EMAILS = 2000;
/** The most of a report's detail that's kept. */
const DETAIL_MAX = 2000;
const REPORT_REASONS = ['harassment', 'sexual', 'spam', 'personal', 'underage', 'other'];

/** Ids are BIGINT, which the driver hands over as text; here they're compared, so they're numbers. */
const me = (req: AuthedRequest): number => Number(req.userId);
const MS = (col: string, as = 'ts') => `(EXTRACT(EPOCH FROM ${col}) * 1000)::float8 AS "${as}"`;

// ---- Who's who ----

interface Prefs { started: boolean; shows: Area[]; findEmail: boolean; phoneHint: string | null }

async function prefsOf(uid: number): Promise<Prefs> {
  const r = await one<{ started: boolean; shows: string[]; find_email: boolean; phone_hint: string | null }>(
    'SELECT started, shows, find_email, phone_hint FROM friend_prefs WHERE user_id = $1',
    [uid]
  );
  return { started: !!r?.started, shows: cleanShows(r?.shows), findEmail: !!r?.find_email, phoneHint: r?.phone_hint ?? null };
}

/** Their invite code, made the first time it's needed. */
async function codeOf(uid: number, fresh = false): Promise<string> {
  if (!fresh) {
    const had = await one<{ friend_code: string | null }>('SELECT friend_code FROM users WHERE id = $1', [uid]);
    if (had?.friend_code) return had.friend_code;
  }
  for (;;) {
    try {
      // Two devices asking at once: the first one's code stands.
      const r = await one<{ friend_code: string }>(
        `UPDATE users SET friend_code = ${fresh ? '$2' : 'COALESCE(friend_code, $2)'} WHERE id = $1 RETURNING friend_code`,
        [uid, newCode()]
      );
      return r!.friend_code;
    } catch (e) {
      if ((e as { code?: string }).code !== '23505') throw e; // someone else's code: try another
    }
  }
}

/** Everything the Friends page needs about people. The figures come from /board. */
async function friendsOf(uid: number) {
  const prefs = await prefsOf(uid);
  const code = await codeOf(uid);
  const u = await one<{ email_verified: boolean }>('SELECT email_verified FROM users WHERE id = $1', [uid]);
  const rows = await query<{ id: string; name: string; avatar: string | null; mine: boolean; since: number | null; ts: number; declined: boolean; partner: boolean }>(
    `SELECT u.id::text, u.name, u.avatar, (f.asked_by = $1) AS mine, ${MS('f.accepted_at', 'since')}, ${MS('f.created_at')},
            (f.declined_at IS NOT NULL) AS declined,
            EXISTS (SELECT 1 FROM partnerships p WHERE p.ended_at IS NULL AND p.a_id = f.a_id AND p.b_id = f.b_id) AS partner
     FROM friendships f JOIN users u ON u.id = CASE WHEN f.a_id = $1 THEN f.b_id ELSE f.a_id END
     WHERE f.a_id = $1 OR f.b_id = $1
     ORDER BY lower(u.name), u.id`,
    [uid]
  );
  const who = (r: (typeof rows)[number]) => ({ id: r.id, name: r.name, avatar: r.avatar });
  const waiting = rows.filter((r) => r.since == null).sort((a, b) => b.ts - a.ts);
  const cheers = await query(
    `SELECT u.id::text, u.name, ${MS('c.created_at')}, (c.created_at > COALESCE(p.seen_at, 'epoch')) AS fresh
     FROM friend_cheers c JOIN users u ON u.id = c.from_id LEFT JOIN friend_prefs p ON p.user_id = $1
     WHERE c.to_id = $1 AND c.created_at > now() - interval '7 days' ORDER BY c.created_at DESC LIMIT 50`,
    [uid]
  );
  return {
    ...prefs,
    code,
    emailOk: !!u?.email_verified,
    friends: rows.filter((r) => r.since != null).map((r) => ({ ...who(r), since: r.since, partner: r.partner })),
    // A request someone said no to is gone for them, and still "asked" for whoever sent it.
    asks: waiting.filter((r) => !r.mine && !r.declined).map((r) => ({ ...who(r), ts: r.ts })),
    asked: waiting.filter((r) => r.mine).map((r) => ({ ...who(r), ts: r.ts })),
    cheers,
  };
}

friendsRouter.get('/api/friends', requireAuth, wrap(async (req, res) => res.json(await friendsOf(me(req)))));

/** The numbers for the badge on You and the pages' own dots: cheap, and asked for often. */
friendsRouter.get(
  '/api/friends/news',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const r = await one(
      `SELECT
         (SELECT count(*) FROM friendships WHERE (a_id = $1 OR b_id = $1) AND accepted_at IS NOT NULL)::int AS friends,
         (SELECT count(*) FROM friendships WHERE (a_id = $1 OR b_id = $1) AND asked_by <> $1 AND accepted_at IS NULL AND declined_at IS NULL)::int AS asks,
         (SELECT count(*) FROM partner_asks WHERE to_id = $1)::int AS "partnerAsks",
         (SELECT count(*) FROM friend_cheers WHERE to_id = $1 AND created_at > COALESCE((SELECT seen_at FROM friend_prefs WHERE user_id = $1), 'epoch'))::int AS cheers,
         (SELECT count(*) FROM friendships WHERE asked_by = $1 AND (a_id = $1 OR b_id = $1)
            AND accepted_at > COALESCE((SELECT seen_at FROM friend_prefs WHERE user_id = $1), 'epoch'))::int AS joined,
         (SELECT count(*) FROM shared_note_people p JOIN shared_notes n ON n.id = p.note_id
           WHERE p.user_id = $1 AND (n.owner_id = $1 OR ${FRIEND_OF_ME('n.owner_id')})
             AND ((n.owner_id <> $1 AND n.updated_at > COALESCE(p.seen_at, 'epoch'))
               OR EXISTS (SELECT 1 FROM shared_note_replies r WHERE r.note_id = n.id AND r.author_id <> $1 AND r.created_at > COALESCE(p.seen_at, 'epoch'))))::int AS notes,
         (SELECT count(*) FROM partner_notes m JOIN partnerships s ON s.id = m.pship_id AND s.ended_at IS NULL AND (s.a_id = $1 OR s.b_id = $1)
            JOIN partner_sides d ON d.pship_id = s.id AND d.user_id = $1
           WHERE m.author_id <> $1 AND m.created_at > d.seen_at
             AND (m.module IS NOT NULL OR NOT EXISTS (SELECT 1 FROM partner_sides o WHERE o.pship_id = s.id AND NOT o.chat_ok)))::int AS messages`,
      [uid]
    );
    res.json(r);
  })
);

/** Cheers and accepted requests have been looked at. */
friendsRouter.post(
  '/api/friends/seen',
  requireAuth,
  wrap(async (req, res) => {
    await query('INSERT INTO friend_prefs (user_id, seen_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET seen_at = now()', [me(req)]);
    res.json({ ok: true });
  })
);

// What friends see, and who can find them.
friendsRouter.patch(
  '/api/friends/me',
  requireAuth,
  rateLimit('friend-me', 60, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const b = req.body || {};
    const sets: Record<string, unknown> = {};
    if (Array.isArray(b.shows)) {
      sets.shows = cleanShows(b.shows);
      sets.started = true;
    }
    if (typeof b.findEmail === 'boolean') sets.find_email = b.findEmail;
    if (b.phone === null) Object.assign(sets, { phone_key: null, phone_hint: null });
    else if (b.phone !== undefined) {
      if (!phoneOk(b.phone)) return res.status(400).json({ error: 'That phone number doesn’t look right' });
      Object.assign(sets, { phone_key: phoneKey(b.phone), phone_hint: b.phone.slice(-3) });
    }
    const keys = Object.keys(sets);
    if (keys.length)
      await query(
        `INSERT INTO friend_prefs (user_id, ${keys.join(', ')}) VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(', ')})
         ON CONFLICT (user_id) DO UPDATE SET ${keys.map((k) => `${k} = EXCLUDED.${k}`).join(', ')}`,
        [uid, ...keys.map((k) => sets[k])]
      );
    res.json(await friendsOf(uid));
  })
);

// ---- Finding each other ----

/** A new code: links sent before stop working. */
friendsRouter.post(
  '/api/friends/code',
  requireAuth,
  rateLimit('friend-code', 10, HOUR),
  wrap(async (req, res) => {
    await codeOf(me(req), true);
    res.json(await friendsOf(me(req)));
  })
);

/** Whose code this is, for "Connect with Sara?". Only someone holding the code gets this far. */
async function byCode(uid: number, v: unknown): Promise<{ id: string; name: string; avatar: string | null } | null> {
  const code = cleanCode(v);
  if (!code) return null;
  const u = await one<{ id: string; name: string; avatar: string | null }>('SELECT id::text, name, avatar FROM users WHERE friend_code = $1', [code]);
  return u && !(await blocked(uid, Number(u.id))) ? u : null;
}
const NO_INVITE = 'That invite doesn’t work any more. Ask them for a new one.';

friendsRouter.get(
  '/api/friends/code/:code',
  requireAuth,
  rateLimit('friend-look', 60, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const u = await byCode(uid, req.params.code);
    if (!u) return res.status(404).json({ error: NO_INVITE });
    const f = await one<{ accepted: boolean }>('SELECT (accepted_at IS NOT NULL) AS accepted FROM friendships WHERE a_id = $1 AND b_id = $2', pair(uid, Number(u.id)));
    res.json({ name: u.name, avatar: u.avatar, self: Number(u.id) === uid, friends: !!f?.accepted });
  })
);

/**
 * Which of someone's contacts are on Orpit and let themselves be found. The
 * list is used for this answer and nothing else. A number two accounts both
 * gave finds neither, since one of them isn't telling the truth.
 */
const lookUpFew = rateLimit('friend-look-up', 40, 24 * HOUR);
const lookUpMany = rateLimit('friend-match', 12, 24 * HOUR);
const askedFor = (b: any): number => (Array.isArray(b?.phones) ? b.phones.length : 0) + (Array.isArray(b?.emails) ? b.emails.length : 0);

friendsRouter.post(
  '/api/friends/match',
  requireAuth,
  // One number typed in, or a whole address book: counted apart, so trying a
  // few numbers doesn't use up the day's look through someone's contacts.
  (req, res, next) => (askedFor(req.body) <= 3 ? lookUpFew : lookUpMany)(req, res, next),
  wrap(async (req, res) => {
    const uid = me(req);
    const list = (v: unknown, max: number) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))].slice(0, max) : []);
    const phones = new Map(list(req.body?.phones, MAX_PHONES).filter(phoneOk).map((p) => [phoneKey(p), p]));
    const emails = list(req.body?.emails, MAX_EMAILS).map((e) => e.trim().toLowerCase()).filter((e) => e.length < 255 && e.includes('@'));
    const found = await query<{ id: string; via: string }>(
      `SELECT min(user_id)::text AS id, phone_key AS via FROM friend_prefs WHERE phone_key = ANY($1::text[]) GROUP BY phone_key HAVING count(*) = 1
       UNION ALL
       SELECT u.id::text, u.email FROM users u JOIN friend_prefs p ON p.user_id = u.id WHERE p.find_email AND u.email_verified AND u.email = ANY($2::text[])`,
      [[...phones.keys()], emails]
    );
    const ids = [...new Set(found.map((f) => Number(f.id)))].filter((id) => id !== uid);
    const people = await query<{ id: string; name: string; avatar: string | null; mine: boolean | null; accepted: boolean | null; declined: boolean | null }>(
      `SELECT u.id::text, u.name, u.avatar, (f.asked_by = $1) AS mine, (f.accepted_at IS NOT NULL) AS accepted, (f.declined_at IS NOT NULL) AS declined
       FROM users u LEFT JOIN friendships f ON f.a_id = LEAST($1::bigint, u.id) AND f.b_id = GREATEST($1::bigint, u.id)
       WHERE u.id = ANY($2::bigint[])
         AND NOT EXISTS (SELECT 1 FROM friend_blocks b WHERE (b.user_id = $1 AND b.other_id = u.id) OR (b.user_id = u.id AND b.other_id = $1))`,
      [uid, ids]
    );
    const by = new Map(people.map((p) => [p.id, p]));
    res.json({
      matches: found.flatMap((f) => {
        const p = by.get(f.id);
        if (!p) return [];
        const state = p.mine == null ? 'new' : p.accepted ? 'friend' : p.mine ? 'asked' : p.declined ? 'new' : 'asks';
        // A pass to ask this one person, good for an hour, rather than an id an app could count up from.
        return [{ via: phones.get(f.via) ?? f.via, name: p.name, avatar: p.avatar, state, pass: signNote({ to: f.id, by: uid }, 'friend-ask', '1h') }];
      }),
    });
  })
);

// ---- Asking and answering ----

friendsRouter.post(
  '/api/friends/ask',
  requireAuth,
  rateLimit('friend-ask', 40, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    let other: number | null = null;
    if (typeof req.body?.pass === 'string') {
      const note = readNote<{ to: string; by: number }>(req.body.pass, 'friend-ask');
      if (note && Number(note.by) === uid) other = idOf(note.to);
    } else other = idOf((await byCode(uid, req.body?.code))?.id);
    const them = other ? await one<{ name: string }>('SELECT name FROM users WHERE id = $1', [other]) : null;
    if (!other || !them || (await blocked(uid, other))) return res.status(404).json({ error: NO_INVITE });
    if (other === uid) return res.status(400).json({ error: 'That’s your own invite' });
    const many = await one<{ n: number }>('SELECT count(*)::int AS n FROM friendships WHERE (a_id = $1 OR b_id = $1) AND (accepted_at IS NOT NULL OR asked_by = $1)', [uid]);
    if ((many?.n ?? 0) >= MAX_FRIENDS) return res.status(400).json({ error: `You can have up to ${MAX_FRIENDS} friends` });
    const [a, b] = pair(uid, other);
    const status = await tx(async (c) => {
      const made = await c.query('INSERT INTO friendships (a_id, b_id, asked_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [a, b, uid]);
      if (made.rowCount) return 'asked';
      const f = (await c.query('SELECT asked_by, accepted_at FROM friendships WHERE a_id = $1 AND b_id = $2 FOR UPDATE', [a, b])).rows[0];
      if (f?.accepted_at) return 'friends';
      if (!f || Number(f.asked_by) === uid) return 'asked';
      // They'd asked first, so both have now said yes.
      await c.query('UPDATE friendships SET accepted_at = now(), declined_at = NULL WHERE a_id = $1 AND b_id = $2', [a, b]);
      return 'friends';
    });
    res.json({ status, name: them.name, ...(await friendsOf(uid)) });
  })
);

friendsRouter.post(
  '/api/friends/:id/accept',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const other = idOf(req.params.id);
    const done =
      other &&
      (await one(
        `UPDATE friendships SET accepted_at = COALESCE(accepted_at, now()) WHERE a_id = $1 AND b_id = $2 AND asked_by = $3 AND declined_at IS NULL RETURNING 1`,
        [...pair(uid, other), other]
      ));
    if (!done) return res.status(404).json({ error: 'That request isn’t there any more' });
    res.json(await friendsOf(uid));
  })
);

friendsRouter.post(
  '/api/friends/:id/decline',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const other = idOf(req.params.id);
    if (other) await query('UPDATE friendships SET declined_at = now() WHERE a_id = $1 AND b_id = $2 AND asked_by = $3 AND accepted_at IS NULL', [...pair(uid, other), other]);
    res.json(await friendsOf(uid));
  })
);

/** Stop being friends, or take back a request. */
friendsRouter.delete(
  '/api/friends/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const other = idOf(req.params.id);
    if (other) {
      const f = await one<{ asked_by: string; accepted: boolean }>(
        'SELECT asked_by, (accepted_at IS NOT NULL) AS accepted FROM friendships WHERE a_id = $1 AND b_id = $2',
        pair(uid, other)
      );
      // Someone else's request is declined, not deleted: deleting it would let them ask again.
      if (f && (f.accepted || Number(f.asked_by) === uid)) await tx((c) => disconnect(c, uid, other));
    }
    res.json(await friendsOf(uid));
  })
);

// ---- Blocking and reporting ----

async function block(uid: number, other: number): Promise<void> {
  await tx(async (c) => {
    await disconnect(c, uid, other);
    await c.query('INSERT INTO friend_blocks (user_id, other_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, other]);
  });
}

/** Whether the two have anything to do with each other: what blocking and reporting need, so an id alone tells nobody anything. */
const known = (uid: number, other: number) =>
  one(
    `SELECT 1 FROM friendships WHERE a_id = $1 AND b_id = $2
     UNION ALL SELECT 1 FROM partnerships WHERE a_id = $1 AND b_id = $2 AND (ended_at IS NULL OR ended_at > now() - interval '30 days') LIMIT 1`,
    pair(uid, other)
  );

friendsRouter.post(
  '/api/friends/:id/block',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const other = idOf(req.params.id);
    if (!other || !(await known(uid, other))) return res.status(404).json({ error: 'Not found' });
    await block(uid, other);
    res.json(await friendsOf(uid));
  })
);

friendsRouter.get(
  '/api/friends/blocked',
  requireAuth,
  wrap(async (req, res) => {
    const people = await query('SELECT u.id::text, u.name FROM friend_blocks b JOIN users u ON u.id = b.other_id WHERE b.user_id = $1 ORDER BY b.created_at DESC', [me(req)]);
    res.json({ people });
  })
);

friendsRouter.delete(
  '/api/friends/blocked/:id',
  requireAuth,
  wrap(async (req, res) => {
    await query('DELETE FROM friend_blocks WHERE user_id = $1 AND other_id = $2', [me(req), idOf(req.params.id)]);
    res.json({ ok: true });
  })
);

/** A report, kept with what the person wrote (their notes and replies to the reporter), then a block: nobody should have to do both. */
friendsRouter.post(
  '/api/friends/:id/report',
  requireAuth,
  rateLimit('friend-report', 20, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const other = idOf(req.params.id);
    if (!other || !(await known(uid, other))) return res.status(404).json({ error: 'Not found' });
    const reason = REPORT_REASONS.includes(String(req.body?.reason)) ? String(req.body.reason) : 'other';
    const detail = String(req.body?.detail || '').trim().slice(0, DETAIL_MAX) || null;
    const wrote = await query<{ at: string; what: string; body: string }>(
      `SELECT to_char(at, 'YYYY-MM-DD HH24:MI') AS at, what, body FROM (
         SELECT n.updated_at AS at, 'note' AS what, left(n.body, 2000) AS body FROM shared_notes n JOIN shared_note_people p ON p.note_id = n.id AND p.user_id = $1 WHERE n.owner_id = $2
         UNION ALL
         SELECT r.created_at, 'reply', r.body FROM shared_note_replies r JOIN shared_note_people p ON p.note_id = r.note_id AND p.user_id = $1 WHERE r.author_id = $2
         UNION ALL
         SELECT m.created_at, 'message', m.body FROM partner_notes m JOIN partnerships s ON s.id = m.pship_id WHERE m.author_id = $2 AND s.a_id = LEAST($1::bigint, $2::bigint) AND s.b_id = GREATEST($1::bigint, $2::bigint)
       ) x ORDER BY at DESC LIMIT 200`,
      [uid, other]
    );
    const transcript = wrote.reverse().map((w) => `[${w.at}] accused (${w.what}): ${w.body}`).join('\n').slice(0, 20_000);
    await query('INSERT INTO partner_reports (reporter_id, accused_id, reason, detail, transcript) VALUES ($1,$2,$3,$4,$5)', [uid, other, reason, detail, transcript]);
    await block(uid, other);
    res.json(await friendsOf(uid));
  })
);

// ---- The board ----

/** One cheer to each friend a day. */
friendsRouter.post(
  '/api/friends/:id/cheer',
  requireAuth,
  rateLimit('friend-cheer', 200, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const other = idOf(req.params.id);
    const ok =
      other &&
      (await one('SELECT 1 FROM friendships WHERE a_id = $1 AND b_id = $2 AND accepted_at IS NOT NULL', pair(uid, other)));
    if (!ok) return res.status(404).json({ error: 'You’re not friends any more' });
    await query('INSERT INTO friend_cheers (from_id, to_id, day) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [uid, other, callerDay(req)]);
    res.json({ ok: true });
  })
);

interface Row {
  id: string;
  me: boolean;
  score: number | null;
  /** Days in a row with a habit done; only for someone who shows habits. */
  streak: number;
  parts: Partial<Record<Area, Part | null>>;
  cheered: boolean;
}

/** Rows by whose they are, read through once however many people there are. */
function byOwner<T extends { uid: string }>(rows: T[]): (id: number) => T[] {
  const m = new Map<string, T[]>();
  for (const r of rows) (m.get(r.uid) ?? m.set(r.uid, []).get(r.uid)!).push(r);
  return (id) => m.get(String(id)) ?? [];
}

/**
 * How much of their own plan each of `ids` kept over the last `days`, from
 * only what each of them shows. An area someone doesn't show isn't in their
 * row at all; one they show but have never used is there as null.
 */
async function figures(shows: Map<number, Area[]>, days: number, fallbackDay: string): Promise<Map<number, Pick<Row, 'parts' | 'score' | 'streak'>>> {
  const ids = [...shows.keys()];
  const of = (a: Area) => ids.filter((id) => shows.get(id)!.includes(a));
  const today = await todays(ids, fallbackDay);
  // A day either side: "today" isn't the same day for everyone.
  const since = addDays(fallbackDay, -days - 1);
  const [people, habitRows, tickRows, runRows, workoutRows, wFirstRows, stepRows, sFirstRows, nightRows, nFirstRows] = await Promise.all([
    query<{ id: string; fitness: unknown; sleep: unknown; tz: string | null; goal: number | null }>(
      `SELECT u.id::text, u.fitness, u.sleep, u.reminder_tz AS tz, (SELECT h.goal FROM habits h WHERE h.user_id = u.id AND h.auto = 'steps' LIMIT 1) AS goal
       FROM users u WHERE u.id = ANY($1::bigint[])`,
      [ids]
    ),
    query<HabitRow & { uid: string }>(
      `SELECT user_id::text AS uid, id::text, days, (archived OR paused) AS off, to_char(COALESCE(since, created_at::date), 'YYYY-MM-DD') AS "from"
       FROM habits WHERE user_id = ANY($1::bigint[])`,
      [of('habits')]
    ),
    query<{ uid: string; id: string; day: string }>(
      `SELECT user_id::text AS uid, habit_id::text AS id, to_char(day, 'YYYY-MM-DD') AS day FROM habit_checkins WHERE user_id = ANY($1::bigint[]) AND day >= $2`,
      [of('habits'), since]
    ),
    // The latest run of days with a habit done, for each of them: days in a row
    // share one "day plus how many came after it".
    query<{ uid: string; last: string; n: number }>(
      `SELECT DISTINCT ON (uid) uid::text, to_char(max(day), 'YYYY-MM-DD') AS last, count(*)::int AS n FROM (
         SELECT user_id AS uid, day, day + (row_number() OVER (PARTITION BY user_id ORDER BY day DESC))::int AS run
         FROM (SELECT DISTINCT user_id, day FROM habit_checkins WHERE user_id = ANY($1::bigint[]) AND day <= $2::date + 1) d
       ) r GROUP BY uid, run ORDER BY uid, max(day) DESC`,
      [of('habits'), fallbackDay]
    ),
    query<{ uid: string; dur: number; ts: number }>(
      `SELECT user_id::text AS uid, dur, ${MS('ts')} FROM workouts WHERE user_id = ANY($1::bigint[]) AND ts >= $2::date`,
      [of('workouts'), since]
    ),
    query<{ uid: string; ts: number }>(`SELECT user_id::text AS uid, ${MS('min(ts)')} FROM workouts WHERE user_id = ANY($1::bigint[]) GROUP BY user_id`, [of('workouts')]),
    query<{ uid: string; day: string; count: number }>(
      `SELECT user_id::text AS uid, to_char(day, 'YYYY-MM-DD') AS day, count FROM steps WHERE user_id = ANY($1::bigint[]) AND day >= $2`,
      [of('steps'), since]
    ),
    query<{ uid: string; day: string }>(`SELECT user_id::text AS uid, to_char(min(day), 'YYYY-MM-DD') AS day FROM steps WHERE user_id = ANY($1::bigint[]) GROUP BY user_id`, [of('steps')]),
    query<{ uid: string; hours: number; wake: number | null; ts: number }>(
      `SELECT user_id::text AS uid, hours, wake_h AS wake, ${MS('ts')} FROM nights WHERE user_id = ANY($1::bigint[]) AND ts >= $2::date AND NOT ${NAP_SQL}`,
      [of('sleep'), since]
    ),
    query<{ uid: string; wake: number | null; ts: number }>(
      `SELECT DISTINCT ON (user_id) user_id::text AS uid, wake_h AS wake, ${MS('ts')} FROM nights WHERE user_id = ANY($1::bigint[]) AND NOT ${NAP_SQL} ORDER BY user_id, nights.ts`,
      [of('sleep')]
    ),
  ]);
  const habits = byOwner(habitRows);
  const ticks = byOwner(tickRows);
  const runs = byOwner(runRows);
  const workouts = byOwner(workoutRows);
  const wFirst = byOwner(wFirstRows);
  const steps = byOwner(stepRows);
  const sFirst = byOwner(sFirstRows);
  const nights = byOwner(nightRows);
  const nFirst = byOwner(nFirstRows);
  const out = new Map<number, Pick<Row, 'parts' | 'score' | 'streak'>>();
  for (const p of people) {
    const id = Number(p.id);
    const day = today.get(id) ?? fallbackDay;
    const at = (ts: number) => dayIn(p.tz, ts) ?? new Date(ts).toISOString().slice(0, 10);
    const parts: Row['parts'] = {};
    let streak = 0;
    for (const a of shows.get(id)!) {
      if (a === 'habits') {
        const by = new Map<string, Set<string>>();
        for (const c of ticks(id)) by.set(c.day, (by.get(c.day) ?? new Set()).add(c.id));
        parts.habits = habitPart(habits(id), by, day, days);
        const run = runs(id)[0];
        streak = run && run.last >= addDays(day, -1) ? run.n : 0;
      } else if (a === 'workouts') {
        const first = wFirst(id)[0];
        parts.workouts = workoutPart(workouts(id).map((w) => ({ day: at(w.ts), dur: Number(w.dur) })), first ? at(first.ts) : null, Number(cleanFitness(p.fitness)?.goal) || 3, day, days);
      } else if (a === 'steps') {
        parts.steps = stepPart(new Map(steps(id).map((s) => [s.day, Number(s.count)])), sFirst(id)[0]?.day ?? null, Number(p.goal) || STEP_GOAL, day, days);
      } else {
        const by = new Map<string, number>();
        for (const n of nights(id)) {
          const d = wakeDay(n.ts, n.wake);
          by.set(d, Math.max(by.get(d) ?? 0, Number(n.hours)));
        }
        const first = nFirst(id)[0];
        parts.sleep = sleepPart(by, first ? wakeDay(first.ts, first.wake) : null, cleanSleep(p.sleep)?.goal ?? SLEEP_GOAL, day, days);
      }
    }
    out.set(id, { parts, score: overall(parts), streak });
  }
  return out;
}

friendsRouter.get(
  '/api/friends/board',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const days = String(req.query.days) === '30' ? 30 : 7;
    const day = callerDay(req);
    const rows = await query<{ id: string; shows: string[] | null; cheered: boolean }>(
      `SELECT x.id::text, p.shows, EXISTS (SELECT 1 FROM friend_cheers c WHERE c.from_id = $1 AND c.to_id = x.id AND c.day = $2) AS cheered
       FROM (SELECT $1::bigint AS id UNION SELECT CASE WHEN a_id = $1 THEN b_id ELSE a_id END FROM friendships WHERE (a_id = $1 OR b_id = $1) AND accepted_at IS NOT NULL) x
       LEFT JOIN friend_prefs p ON p.user_id = x.id AND p.started`,
      [uid, day]
    );
    const got = await figures(new Map(rows.map((r) => [Number(r.id), cleanShows(r.shows)])), days, day);
    const list: Row[] = rows.map((r) => ({
      id: r.id,
      me: Number(r.id) === uid,
      cheered: r.cheered,
      ...(got.get(Number(r.id)) ?? { parts: {}, score: null, streak: 0 }),
    }));
    // Best kept first, the longer run on a tie, and those with nothing to show last.
    list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.streak - a.streak || Number(b.me) - Number(a.me) || Number(a.id) - Number(b.id));
    res.json({ days, rows: list });
  })
);
