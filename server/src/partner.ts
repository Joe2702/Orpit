import express from 'express';
import { query, one, tx } from './db.js';
import { requireAuth } from './auth.js';
import { wrapper } from './wrap.js';
import { sleepWeek } from './sleep.js';
import { rateLimit } from './limits.js';
import { STEP_GOAL } from './seed.js';
import { dayIn, lastDays, runOf } from './friendRules.js';
import { areFriends, blocked, callerDay, disconnect, idOf, pair, todays } from './people.js';

// Accountability partners.
//
// The whole feature in one sentence: two friends agree to keep each other
// honest, and each decides — tracker by tracker, and changeable at any second —
// how much of their own tracking the other may see.
//
// A partner is someone already on the friends list (friends.ts), asked and
// accepted. The first version matched two strangers at random; that's still
// here for the apps that have it, switched off in them (web/src/lib/flags.ts),
// and is the one part that's for adults only.
//
// The design rule that everything below follows is that **the partner is never
// sent state, only a view**. There is no endpoint here that hands over a slice
// of somebody's data for the client to filter; every response is assembled from
// the share levels first and contains only what those levels permit. A client
// that filters is a client that can be modified.
//
// Three consequences worth stating, because they look like extra work until the
// first time they matter:
//
//   * Turning a tracker off takes effect on the next read, not on the next
//     sync. Nothing is cached on the partner's device.
//   * Matching with a stranger is refused to under-18 accounts here, not by the
//     UI that hides it. The gate is on a stored date of birth, so it opens by
//     itself on the user's birthday and cannot go stale.
//   * Ending a partnership keeps the pair from being matched at random again.
//     Two friends can still choose each other again.

export const partnerRouter = express.Router();

const wrap = wrapper('[partner]');

// ---------------------------------------------------------------------------
// Shared vocabulary. Mirrors web/src/lib/partner.ts, which is where the same
// rules are tested; the duplication is deliberate — the server may not trust
// anything the client computed.

const MIN_AGE = 18;
const MODULES = ['habits', 'workouts', 'steps', 'sleep', 'counters', 'finances'] as const;
/** What the apps from before steps could be shared know how to draw. */
const OLD_MODULES: readonly string[] = ['habits', 'workouts', 'sleep', 'counters', 'finances'];
type Module = (typeof MODULES)[number];
const isModule = (s: unknown): s is Module => typeof s === 'string' && (MODULES as readonly string[]).includes(s);

const SEE = 1;
const STATS = 2;
const COMMENT = 3;

const asLevel = (n: unknown): number => {
  const v = Math.round(Number(n));
  return v >= 0 && v <= 3 ? v : 0;
};

const NOTE_MAX = 500;
/** Notes per person per partnership per hour. A brake on abuse, not on use. */
const NOTE_RATE = 60;

const REPORT_REASONS = ['harassment', 'sexual', 'spam', 'personal', 'underage', 'other'];

// ---------------------------------------------------------------------------
// Eligibility

interface Me {
  id: number;
  name: string;
  avatar: string | null;
  dob: string | null;
  gender: string | null;
  adult: boolean;
}

/**
 * Load the caller and work out, in the database, whether they are old enough.
 *
 * The comparison is `dob <= today - 18 years` in SQL rather than in JavaScript
 * so it uses one clock. A server in one timezone and a phone in another must not
 * be able to disagree about whether somebody is eighteen.
 */
async function loadMe(uid: number): Promise<Me | null> {
  const r = await one<any>(
    `SELECT id, name, avatar, to_char(dob,'YYYY-MM-DD') AS dob, gender,
            (dob IS NOT NULL AND dob <= (CURRENT_DATE - INTERVAL '${MIN_AGE} years')) AS adult
     FROM users WHERE id = $1`,
    [uid]
  );
  return r ? { ...r, adult: !!r.adult } : null;
}

/** Being matched with a stranger is adults-only, and says so in the same words. */
const requireAdult = async (uid: number, res: express.Response): Promise<Me | null> => {
  const me = await loadMe(uid);
  if (!me) {
    res.status(404).json({ error: 'Not found' });
    return null;
  }
  if (!me.adult) {
    res.status(403).json({
      error: me.dob
        ? 'Accountability partners are for members aged 18 and over'
        : 'Add your date of birth first',
    });
    return null;
  }
  return me;
};

// ---------------------------------------------------------------------------
// The live partnership

interface Pship {
  id: string;
  other: number;
  startedAt: number;
}

/**
 * The live partnership, or the most recent one if it ended lately.
 *
 * Used only by reporting. The common shape of an unpleasant experience is that
 * the person gets out first and reports afterwards — sometimes days afterwards,
 * once they have decided it is worth the trouble. A report window that closes
 * the instant somebody protects themselves would punish exactly the reaction the
 * feature should encourage.
 */
async function reportablePship(uid: number): Promise<Pship | null> {
  const live = await livePship(uid);
  if (live) return live;
  const r = await one<any>(
    `SELECT id::text,
            CASE WHEN a_id = $1 THEN b_id ELSE a_id END AS other,
            (EXTRACT(EPOCH FROM started_at) * 1000)::float8 AS "startedAt"
     FROM partnerships
     WHERE (a_id = $1 OR b_id = $1) AND ended_at > now() - interval '30 days'
     ORDER BY ended_at DESC LIMIT 1`,
    [uid]
  );
  return r ? { id: r.id, other: Number(r.other), startedAt: r.startedAt } : null;
}

async function livePship(uid: number): Promise<Pship | null> {
  const r = await one<any>(
    `SELECT id::text,
            CASE WHEN a_id = $1 THEN b_id ELSE a_id END AS other,
            (EXTRACT(EPOCH FROM started_at) * 1000)::float8 AS "startedAt"
     FROM partnerships
     WHERE ended_at IS NULL AND (a_id = $1 OR b_id = $1)`,
    [uid]
  );
  return r ? { id: r.id, other: Number(r.other), startedAt: r.startedAt } : null;
}

const levelsFor = async (pshipId: string, userId: number): Promise<Record<string, number>> => {
  const rows = await query<{ module: string; level: number }>(
    'SELECT module, level FROM partner_shares WHERE pship_id = $1 AND user_id = $2',
    [pshipId, userId]
  );
  const out: Record<string, number> = {};
  for (const m of MODULES) out[m] = 0;
  for (const r of rows) if (isModule(r.module)) out[r.module] = asLevel(r.level);
  return out;
};

const sideOf = async (pshipId: string, userId: number) => {
  await query(
    'INSERT INTO partner_sides (pship_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    [pshipId, userId]
  );
  return (await one<{ chat_ok: boolean; seen_at: string }>(
    'SELECT chat_ok, seen_at FROM partner_sides WHERE pship_id = $1 AND user_id = $2',
    [pshipId, userId]
  ))!;
};

// ---------------------------------------------------------------------------
// Building what the partner is allowed to see
//
// One function per tracker, each answering the same two questions: was it
// tracked lately, and — only when the level allows — what are the numbers. The
// figures are computed here rather than derived from a state bundle so that
// nothing beyond them ever crosses the wire.

interface Card {
  module: Module;
  level: number;
  /** Tracked today. */
  today: boolean;
  /** Last 7 days, oldest first — the dotted week strip on the card. */
  week: boolean[];
  /** Consecutive days up to today. */
  streak: number;
  /** Only present at level >= 2: in English for older apps, which show it as it comes. */
  stats?: { label: string; value: string }[];
  /** The same figures, for an app to word in the person's own language. */
  nums?: Record<string, number | string>;
}

/** `today` is the day it is where that person is, so their late night isn't a missed day. */
async function cardFor(module: Module, userId: number, level: number, today: string): Promise<Card | null> {
  if (level < SEE) return null;
  const week = lastDays(today, 7);
  const since = week[0];
  let active = new Set<string>();
  let stats: { label: string; value: string }[] = [];
  let nums: Record<string, number | string> = {};

  if (module === 'habits') {
    const rows = await query<{ day: string }>(
      `SELECT DISTINCT to_char(day,'YYYY-MM-DD') AS day FROM habit_checkins
       WHERE user_id = $1 AND day >= (CURRENT_DATE - INTERVAL '400 days')`,
      [userId]
    );
    active = new Set(rows.map((r) => r.day));
    if (level >= STATS) {
      const t = await one<{ total: number; done: number }>(
        `SELECT (SELECT count(*) FROM habits WHERE user_id = $1 AND NOT archived AND NOT paused)::int AS total,
                (SELECT count(*) FROM habit_checkins WHERE user_id = $1 AND day = $2)::int AS done`,
        [userId, today]
      );
      const n = await countSince('habit_checkins', 'day', userId, since);
      nums = { done: t?.done ?? 0, total: t?.total ?? 0, week: n };
      stats = [
        { label: 'Done today', value: `${t?.done ?? 0} of ${t?.total ?? 0}` },
        { label: 'This week', value: `${n} check-ins` },
      ];
    }
  } else if (module === 'steps') {
    const rows = await query<{ day: string; count: number }>(
      `SELECT to_char(day,'YYYY-MM-DD') AS day, count FROM steps WHERE user_id = $1 AND day >= (CURRENT_DATE - INTERVAL '400 days') AND count > 0`,
      [userId]
    );
    const goal = Number((await one<{ goal: number | null }>(`SELECT goal FROM habits WHERE user_id = $1 AND auto = 'steps' LIMIT 1`, [userId]))?.goal) || STEP_GOAL;
    // A phone counts steps every day it's carried: what's worth noticing is the days that reached the goal.
    active = new Set(rows.filter((r) => r.count >= goal).map((r) => r.day));
    if (level >= STATS) {
      const by = new Map(rows.map((r) => [r.day, r.count]));
      const past = week.slice(0, 6).filter((d) => by.has(d));
      nums = { today: by.get(today) ?? 0, avg: past.length ? Math.round(past.reduce((a, d) => a + by.get(d)!, 0) / past.length) : 0, goal };
      stats = [
        { label: 'Today', value: Number(nums.today).toLocaleString('en-US') },
        { label: 'Average', value: Number(nums.avg).toLocaleString('en-US') },
      ];
    }
  } else if (module === 'workouts' || module === 'sleep' || module === 'counters') {
    active = await activeDays(module === 'workouts' ? 'workouts' : module === 'sleep' ? 'nights' : 'count_logs', userId);
    if (level >= STATS) {
      if (module === 'workouts') {
        const t = await one<{ n: number; mins: number }>(
          `SELECT count(*)::int AS n, COALESCE(sum(dur),0)::int AS mins FROM workouts
           WHERE user_id = $1 AND ts >= now() - interval '7 days'`,
          [userId]
        );
        nums = { sessions: t?.n ?? 0, mins: t?.mins ?? 0 };
        stats = [
          { label: 'This week', value: `${t?.n ?? 0} sessions` },
          { label: 'Time', value: `${Math.round((t?.mins ?? 0) / 60)}h ${(t?.mins ?? 0) % 60}m` },
        ];
      } else if (module === 'sleep') {
        const w = await sleepWeek(userId);
        const min = Math.round(w.avg * 60);
        nums = { avg: min, reached: w.reached, nights: w.nights };
        stats = [
          { label: 'Average', value: `${Math.floor(min / 60)}h ${min % 60}m` },
          { label: 'Reached the goal', value: `${w.reached} of ${w.nights} nights` },
        ];
      } else {
        const t = await one<{ n: number }>(
          `SELECT count(*)::int AS n FROM count_logs WHERE user_id = $1 AND ts >= now() - interval '7 days'`,
          [userId]
        );
        nums = { logs: t?.n ?? 0 };
        stats = [{ label: 'This week', value: `${t?.n ?? 0} logs` }];
      }
    }
  } else {
    // Finances. Deliberately narrower than the others even at full detail:
    // whether somebody kept up with logging, and what they spent over the week.
    // Balances, net worth and account names are never included at any level —
    // an accountability partner is there to notice a habit slipping, and no
    // level of this feature is a reason for them to learn what somebody is
    // worth.
    active = await activeDays('txns', userId);
    if (level >= STATS) {
      const t = await one<{ spent: number; n: number }>(
        `SELECT COALESCE(-sum(amount) FILTER (WHERE amount < 0 AND to_acc_id IS NULL AND NOT adjust), 0)::float8 AS spent,
                count(*)::int AS n
         FROM txns WHERE user_id = $1 AND ts >= now() - interval '7 days'`,
        [userId]
      );
      const cur = await one<{ currency: string }>('SELECT currency FROM users WHERE id = $1', [userId]);
      nums = { spent: Math.round(t?.spent ?? 0), currency: cur?.currency || '', entries: t?.n ?? 0 };
      stats = [
        { label: 'Spent this week', value: `${Math.round(t?.spent ?? 0).toLocaleString()} ${cur?.currency || ''}`.trim() },
        { label: 'Entries', value: String(t?.n ?? 0) },
      ];
    }
  }

  return {
    module,
    level,
    today: active.has(week[6]),
    week: week.map((d) => active.has(d)),
    streak: runOf(active, today),
    ...(level >= STATS ? { stats, nums } : {}),
  };
}

/** The days something was logged, by the clock where they are. */
async function activeDays(table: 'workouts' | 'nights' | 'count_logs' | 'txns', userId: number): Promise<Set<string>> {
  const tz = (await one<{ tz: string | null }>('SELECT reminder_tz AS tz FROM users WHERE id = $1', [userId]))?.tz;
  const rows = await query<{ ts: number }>(`SELECT (EXTRACT(EPOCH FROM ts) * 1000)::float8 AS ts FROM ${table} WHERE user_id = $1 AND ts >= now() - interval '400 days'`, [userId]);
  return new Set(rows.map((r) => dayIn(tz, r.ts) ?? new Date(r.ts).toISOString().slice(0, 10)));
}

async function countSince(table: string, col: string, userId: number, since: string): Promise<number> {
  const r = await one<{ n: number }>(
    `SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1 AND ${col} >= $2`,
    [userId, since]
  );
  return r?.n ?? 0;
}

// ---------------------------------------------------------------------------
// GET /api/partner — everything the section needs, in one call.

partnerRouter.get(
  '/api/partner',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const me = await loadMe(uid);
    if (!me) return res.status(404).json({ error: 'Not found' });

    const prefs =
      (await one<{ want: string; queued_at: string | null }>(
        'SELECT want, queued_at FROM partner_prefs WHERE user_id = $1',
        [uid]
      )) || { want: 'any', queued_at: null };

    // Requests between friends, either way.
    const asks = await query<{ id: string; name: string; avatar: string | null; mine: boolean }>(
      `SELECT u.id::text, u.name, u.avatar, (a.from_id = $1) AS mine FROM partner_asks a
       JOIN users u ON u.id = CASE WHEN a.from_id = $1 THEN a.to_id ELSE a.from_id END
       WHERE a.from_id = $1 OR a.to_id = $1 ORDER BY a.created_at DESC`,
      [uid]
    );
    const face = (a: (typeof asks)[number]) => ({ id: a.id, name: a.name, avatar: a.avatar });
    const p = await livePship(uid);

    const base = {
      // An app from before friends asks for a date of birth when this is
      // false, which somebody who already has a partner has no need to give.
      eligible: me.adult || !!p,
      asks: asks.filter((a) => !a.mine).map(face),
      asked: asks.filter((a) => a.mine).map(face),
      dob: me.dob,
      gender: me.gender,
      want: prefs.want,
      queued: !!prefs.queued_at,
    };

    if (!p) {
      // No live partner, but reporting stays open for a while after one ends —
      // so the screen needs to be able to offer it. Only the name travels.
      const past = await reportablePship(uid);
      const who = past ? await one<{ name: string }>('SELECT name FROM users WHERE id = $1', [past.other]) : null;
      return res.json({ ...base, partner: null, recent: who ? { id: String(past!.other), name: who.name } : null });
    }

    const them = await one<{ name: string; avatar: string | null }>(
      'SELECT name, avatar FROM users WHERE id = $1',
      [p.other]
    );
    // A partner whose account is gone leaves a dangling row until someone acts
    // on it; treat it as no partner rather than rendering a blank person.
    if (!them) return res.json({ ...base, partner: null });

    const theirLevels = await levelsFor(p.id, p.other);
    const myLevels = await levelsFor(p.id, uid);
    const mySide = await sideOf(p.id, uid);
    const theirSide = await sideOf(p.id, p.other);

    const theirDay = (await todays([p.other], callerDay(req))).get(p.other)!;
    const known = MODULES.filter((m) => req.query.v === '2' || OLD_MODULES.includes(m));
    const cards = (await Promise.all(known.map((m) => cardFor(m, p.other, theirLevels[m], theirDay)))).filter((c): c is Card => !!c);

    const open = mySide.chat_ok && theirSide.chat_ok;
    const notes = await query<any>(
      // `mine` rather than an author id the client has to match against
      // something: the viewer's own id is not otherwise part of this payload,
      // and a screen that has to infer who wrote a message will eventually
      // infer it wrongly.
      `SELECT id::text, module, body, (author_id = $2) AS mine,
              (EXTRACT(EPOCH FROM created_at) * 1000)::float8 AS ts
       FROM partner_notes WHERE pship_id = $1
       ORDER BY created_at DESC LIMIT 200`,
      [p.id, uid]
    );
    const unread = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM partner_notes
       WHERE pship_id = $1 AND author_id <> $2 AND created_at > $3 AND (module IS NOT NULL OR $4)`,
      [p.id, uid, mySide.seen_at, open]
    );

    res.json({
      ...base,
      partner: {
        pshipId: p.id,
        id: String(p.other),
        name: them.name,
        avatar: them.avatar,
        since: p.startedAt,
        cards,
        // What I show them, so the settings screen can render without a
        // second request.
        myLevels,
        chat: { mine: mySide.chat_ok, theirs: theirSide.chat_ok, open },
        // Chat messages are withheld entirely unless both sides still agree:
        // withdrawing consent has to close the window, not just the door.
        notes: notes.filter((n: any) => (n.module ? true : open)).reverse(),
        unread: unread?.n ?? 0,
      },
    });
  })
);

// ---------------------------------------------------------------------------
// Identity: date of birth and gender.

partnerRouter.patch(
  '/api/partner/me',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const fields: string[] = [];
    const vals: any[] = [];

    if (typeof req.body.dob === 'string' && req.body.dob) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.body.dob)) {
        return res.status(400).json({ error: 'Enter your date of birth' });
      }
      const cur = await one<{ dob: string | null }>('SELECT dob FROM users WHERE id = $1', [uid]);
      // Set once. Letting it be edited freely would turn the age gate into a
      // formality — anybody refused could simply try a different year. Changing
      // a genuine mistake is a support request, which is the right amount of
      // friction for the one field that decides eligibility.
      if (cur?.dob) return res.status(400).json({ error: 'Your date of birth is already set' });
      const ok = await one<{ ok: boolean }>(
        `SELECT ($1::date <= CURRENT_DATE AND $1::date >= CURRENT_DATE - INTERVAL '120 years') AS ok`,
        [req.body.dob]
      );
      if (!ok?.ok) return res.status(400).json({ error: 'That date does not look right' });
      fields.push(`dob = $${fields.length + 1}::date`);
      vals.push(req.body.dob);
    }

    if (['male', 'female', 'other'].includes(req.body.gender)) {
      fields.push(`gender = $${fields.length + 1}`);
      vals.push(req.body.gender);
    } else if (req.body.gender === null) {
      fields.push(`gender = NULL`);
    }

    if (fields.length) {
      await query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${vals.length + 1}`, [...vals, uid]);
    }
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Matching

partnerRouter.post(
  '/api/partner/find',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const me = await requireAdult(uid, res);
    if (!me) return;

    if (await livePship(uid)) {
      return res.status(400).json({ error: 'You already have a partner' });
    }

    const want = ['male', 'female', 'any'].includes(req.body?.want) ? req.body.want : 'any';
    await query(
      `INSERT INTO partner_prefs (user_id, want) VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET want = EXCLUDED.want`,
      [uid, want]
    );

    // The match itself runs in one transaction, and the candidate row is taken
    // with FOR UPDATE SKIP LOCKED. Two people searching at the same instant
    // would otherwise both read the same waiting person as available and both
    // try to pair with them; one would win the unique index and the other would
    // fail with a database error instead of simply looking again.
    const matched = await tx(async (c) => {
      const cand = await c.query(
        `SELECT p.user_id AS id
           FROM partner_prefs p
           JOIN users u ON u.id = p.user_id
          WHERE p.queued_at IS NOT NULL
            -- The searcher's own age, again. requireAdult already refused
            -- anyone under 18 before this runs, and this repeats it inside the
            -- one statement that creates a pairing. Two layers is the right
            -- number for the rule that decides whether a minor can be handed a
            -- stranger: a future caller that forgets the guard finds no rows
            -- rather than a partner.
            AND EXISTS (SELECT 1 FROM users me
                         WHERE me.id = $1 AND me.dob IS NOT NULL
                           AND me.dob <= CURRENT_DATE - INTERVAL '${MIN_AGE} years')
            AND p.user_id <> $1
            AND u.dob IS NOT NULL
            AND u.dob <= CURRENT_DATE - INTERVAL '${MIN_AGE} years'
            -- my preference about them
            AND ($2 = 'any' OR u.gender = $2)
            -- their preference about me
            AND (p.want = 'any' OR p.want = $3)
            -- never re-match a pair either of them walked away from
            AND NOT EXISTS (SELECT 1 FROM partner_blocks b
                             WHERE (b.user_id = $1 AND b.other_id = p.user_id)
                                OR (b.user_id = p.user_id AND b.other_id = $1))
            -- and never someone already partnered
            AND NOT EXISTS (SELECT 1 FROM partnerships s
                             WHERE s.ended_at IS NULL
                               AND (s.a_id = p.user_id OR s.b_id = p.user_id))
          ORDER BY p.queued_at
          LIMIT 1
          FOR UPDATE OF p SKIP LOCKED`,
        [uid, want, me.gender]
      );
      const other = Number(cand.rows[0]?.id) || null;
      if (!other) {
        await c.query('UPDATE partner_prefs SET queued_at = now() WHERE user_id = $1', [uid]);
        return null;
      }
      // As numbers: ids arrive as text, and "9" sorts after "10".
      const [a, b] = pair(Number(uid), other);
      const ins = await c.query(
        'INSERT INTO partnerships (a_id, b_id) VALUES ($1,$2) RETURNING id::text',
        [a, b]
      );
      await c.query('UPDATE partner_prefs SET queued_at = NULL WHERE user_id = ANY($1::bigint[])', [[uid, other]]);
      const pid = ins.rows[0].id;
      await c.query(
        'INSERT INTO partner_sides (pship_id, user_id) VALUES ($1,$2), ($1,$3) ON CONFLICT DO NOTHING',
        [pid, uid, other]
      );
      return pid;
    });

    res.json({ matched: !!matched, queued: !matched });
  })
);

partnerRouter.post(
  '/api/partner/cancel',
  requireAuth,
  wrap(async (req, res) => {
    await query('UPDATE partner_prefs SET queued_at = NULL WHERE user_id = $1', [req.userId!]);
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Choosing a friend

/** What someone offers to show, as {tracker: level}, with nothing it doesn't know. */
const cleanOffer = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === 'object') for (const m of MODULES) if (asLevel((v as Record<string, unknown>)[m])) out[m] = asLevel((v as Record<string, unknown>)[m]);
  return out;
};

/**
 * Make them partners, or say why not. Each side starts out showing what they
 * offered, and with messages open: asking and accepting is both of them saying
 * yes to that, and either can close it.
 */
async function pairUp(from: number, to: number, offers: Map<number, Record<string, number>>): Promise<string | null> {
  return tx(async (c) => {
    const two = pair(from, to);
    // One at a time for each of the two, so two answers at once can't leave someone with two partners.
    for (const id of two) await c.query('SELECT pg_advisory_xact_lock(7411, $1::int)', [id % 2_000_000_000]);
    const busy = (await c.query('SELECT a_id, b_id FROM partnerships WHERE ended_at IS NULL AND (a_id = ANY($1::bigint[]) OR b_id = ANY($1::bigint[]))', [two])).rows;
    if (busy.some((r) => [Number(r.a_id), Number(r.b_id)].includes(to))) return 'You already have a partner';
    if (busy.length) return 'They have a partner now';
    const id = (await c.query('INSERT INTO partnerships (a_id, b_id) VALUES ($1,$2) RETURNING id', two)).rows[0].id;
    for (const user of two) {
      await c.query('INSERT INTO partner_sides (pship_id, user_id, chat_ok) VALUES ($1,$2,TRUE)', [id, user]);
      for (const [m, level] of Object.entries(offers.get(user) ?? {}))
        await c.query('INSERT INTO partner_shares (pship_id, user_id, module, level) VALUES ($1,$2,$3,$4)', [id, user, m, level]);
    }
    // Whatever else either had asked, or been asked, no longer applies; nor does waiting for a stranger.
    await c.query('DELETE FROM partner_asks WHERE from_id = ANY($1::bigint[]) OR to_id = ANY($1::bigint[])', [two]);
    await c.query('UPDATE partner_prefs SET queued_at = NULL WHERE user_id = ANY($1::bigint[])', [two]);
    return null;
  });
}

partnerRouter.post(
  '/api/partner/ask',
  requireAuth,
  rateLimit('partner-ask', 30, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = Number(req.userId);
    const other = idOf(req.body?.id);
    if (!other || !(await areFriends(uid, other))) return res.status(404).json({ error: 'You’re not friends any more' });
    if (await livePship(uid)) return res.status(400).json({ error: 'You already have a partner' });
    const offer = cleanOffer(req.body?.shares);
    const theirs = await one<{ shares: unknown }>('SELECT shares FROM partner_asks WHERE from_id = $1 AND to_id = $2', [other, uid]);
    if (theirs) {
      const why = await pairUp(other, uid, new Map([[uid, offer], [other, cleanOffer(theirs.shares)]]));
      return why ? res.status(409).json({ error: why }) : res.json({ status: 'partners' });
    }
    // Whether they have a partner already is theirs to say: the request just waits.
    await query(
      `INSERT INTO partner_asks (from_id, to_id, shares) VALUES ($1,$2,$3)
       ON CONFLICT (from_id, to_id) DO UPDATE SET shares = EXCLUDED.shares`,
      [uid, other, JSON.stringify(offer)]
    );
    res.json({ status: 'asked' });
  })
);

partnerRouter.post(
  '/api/partner/answer',
  requireAuth,
  wrap(async (req, res) => {
    const uid = Number(req.userId);
    const other = idOf(req.body?.id);
    const ask = other && (await one<{ shares: unknown }>('SELECT shares FROM partner_asks WHERE from_id = $1 AND to_id = $2', [other, uid]));
    if (!other || !ask) return res.status(404).json({ error: 'That request isn’t there any more' });
    if (req.body?.yes !== true) {
      await query('DELETE FROM partner_asks WHERE from_id = $1 AND to_id = $2', [other, uid]);
      return res.json({ status: 'declined' });
    }
    if (!(await areFriends(uid, other))) return res.status(404).json({ error: 'You’re not friends any more' });
    const why = await pairUp(other, uid, new Map([[uid, cleanOffer(req.body?.shares)], [other, cleanOffer(ask.shares)]]));
    if (why) return res.status(409).json({ error: why });
    res.json({ status: 'partners' });
  })
);

/** Take back a request. */
partnerRouter.post(
  '/api/partner/unask',
  requireAuth,
  wrap(async (req, res) => {
    await query('DELETE FROM partner_asks WHERE from_id = $1 AND to_id = $2', [Number(req.userId), idOf(req.body?.id)]);
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Share settings. The one thing here that must be instant.

partnerRouter.patch(
  '/api/partner/share',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const p = await livePship(uid);
    if (!p) return res.status(404).json({ error: 'No partner' });

    const mod = req.body?.module;
    if (mod === 'chat') {
      await query(
        `INSERT INTO partner_sides (pship_id, user_id, chat_ok) VALUES ($1,$2,$3)
         ON CONFLICT (pship_id, user_id) DO UPDATE SET chat_ok = EXCLUDED.chat_ok`,
        [p.id, uid, !!req.body.on]
      );
      return res.json({ ok: true });
    }
    if (!isModule(mod)) return res.status(400).json({ error: 'Unknown tracker' });

    await query(
      `INSERT INTO partner_shares (pship_id, user_id, module, level) VALUES ($1,$2,$3,$4)
       ON CONFLICT (pship_id, user_id, module) DO UPDATE SET level = EXCLUDED.level`,
      [p.id, uid, mod, asLevel(req.body.level)]
    );
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Notes and chat

partnerRouter.post(
  '/api/partner/note',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const p = await livePship(uid);
    if (!p) return res.status(404).json({ error: 'No partner' });

    const body = String(req.body?.body || '').trim().slice(0, NOTE_MAX);
    if (!body) return res.status(400).json({ error: 'Write something first' });

    const mod = req.body?.module ?? null;
    if (mod !== null) {
      if (!isModule(mod)) return res.status(400).json({ error: 'Unknown tracker' });
      // Commenting on somebody's tracker requires *their* permission, not mine.
      // This is the check that makes level 3 mean anything.
      const theirs = await levelsFor(p.id, p.other);
      if (theirs[mod] < COMMENT) {
        return res.status(403).json({ error: 'Your partner has not opened that tracker for comments' });
      }
    } else {
      const mine = await sideOf(p.id, uid);
      const theirs = await sideOf(p.id, p.other);
      if (!mine.chat_ok || !theirs.chat_ok) {
        return res.status(403).json({ error: 'Chat is not open yet — you both need to turn it on' });
      }
    }

    const recent = await one<{ n: number }>(
      `SELECT count(*)::int AS n FROM partner_notes
       WHERE pship_id = $1 AND author_id = $2 AND created_at > now() - interval '1 hour'`,
      [p.id, uid]
    );
    if ((recent?.n ?? 0) >= NOTE_RATE) {
      return res.status(429).json({ error: 'That is a lot of messages at once. Try again shortly.' });
    }

    await query(
      'INSERT INTO partner_notes (pship_id, author_id, module, body) VALUES ($1,$2,$3,$4)',
      [p.id, uid, mod, body]
    );
    res.json({ ok: true });
  })
);

partnerRouter.post(
  '/api/partner/seen',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const p = await livePship(uid);
    if (!p) return res.json({ ok: true });
    await query(
      `INSERT INTO partner_sides (pship_id, user_id, seen_at) VALUES ($1,$2,now())
       ON CONFLICT (pship_id, user_id) DO UPDATE SET seen_at = now()`,
      [p.id, uid]
    );
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Ending it, and reporting

/** End the live partnership and make sure the pair is never matched again. */
async function endPship(p: Pship, uid: number): Promise<void> {
  await tx(async (c) => {
    await c.query('UPDATE partnerships SET ended_at = now(), ended_by = $2 WHERE id = $1 AND ended_at IS NULL', [p.id, uid]);
    // Both directions. The person who was left has not asked for anything, but
    // being handed back to someone who walked away from them is not a match.
    await c.query(
      `INSERT INTO partner_blocks (user_id, other_id) VALUES ($1,$2), ($2,$1)
       ON CONFLICT DO NOTHING`,
      [uid, p.other]
    );
  });
}

partnerRouter.post(
  '/api/partner/end',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const p = await livePship(uid);
    if (!p) return res.status(404).json({ error: 'No partner' });
    await endPship(p, uid);
    res.json({ ok: true });
  })
);

partnerRouter.post(
  '/api/partner/report',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const p = await reportablePship(uid);
    if (!p) return res.status(404).json({ error: 'No partner to report' });

    const reason = REPORT_REASONS.includes(String(req.body?.reason)) ? String(req.body.reason) : 'other';
    const detail = String(req.body?.detail || '').trim().slice(0, 2000) || null;

    // Take the conversation now. The account being reported can be deleted, and
    // a report with nothing to look at cannot be acted on.
    const notes = await query<{ authorId: string; module: string | null; body: string; ts: string }>(
      `SELECT author_id::text AS "authorId", module, body, to_char(created_at,'YYYY-MM-DD HH24:MI') AS ts
       FROM partner_notes WHERE pship_id = $1 ORDER BY created_at DESC LIMIT 200`,
      [p.id]
    );
    const transcript = notes
      .reverse()
      .map((n) => `[${n.ts}] ${n.authorId === String(uid) ? 'reporter' : 'accused'}${n.module ? ` (${n.module})` : ''}: ${n.body}`)
      .join('\n')
      .slice(0, 20000);

    await query(
      'INSERT INTO partner_reports (pship_id, reporter_id, accused_id, reason, detail, transcript) VALUES ($1,$2,$3,$4,$5,$6)',
      [p.id, uid, p.other, reason, detail, transcript]
    );
    // Reporting always ends the pairing. Being asked "do you also want to stop
    // being partners?" after saying somebody harassed you is a question with
    // one sensible answer, so it is not asked.
    await endPship(p, uid);
    // Nor are they friends any more, and they can't ask to be.
    if (!(await blocked(Number(uid), p.other)))
      await tx(async (c) => {
        await disconnect(c, Number(uid), p.other);
        await c.query('INSERT INTO friend_blocks (user_id, other_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, p.other]);
      });
    res.json({ ok: true });
  })
);

// ---------------------------------------------------------------------------
// Admin: the reports queue. Guarded by the same password as the feedback inbox,
// which is checked by the caller in index.ts before this is reached.

export async function listReports(): Promise<any[]> {
  return query(
    `SELECT r.id::text, r.reason, r.detail, r.transcript, r.handled,
            (EXTRACT(EPOCH FROM r.created_at) * 1000)::float8 AS ts,
            rep.email AS "reporterEmail", rep.name AS "reporterName",
            acc.id::text AS "accusedId", acc.email AS "accusedEmail", acc.name AS "accusedName"
     FROM partner_reports r
     LEFT JOIN users rep ON rep.id = r.reporter_id
     LEFT JOIN users acc ON acc.id = r.accused_id
     ORDER BY r.handled, r.created_at DESC LIMIT 200`
  );
}
