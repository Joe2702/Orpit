// Sleep: nights and naps, logged by hand or measured by a watch, the goal
// they're held against, and the habit that ticks itself when it's reached.
//
// Decided here: which two entries are one night, and which of a hand-logged
// and a measured one is kept. The rules without a database are in sleepRules.ts.

import express, { type RequestHandler } from 'express';
import type { PoolClient } from 'pg';
import { requireAuth } from './auth.js';
import { one, query, tx } from './db.js';
import { buildState } from './state.js';
import { ASLEEP_SQL, NAP_SQL, RATED_SQL, SLEEP_GOAL, cleanSleep, cleanStages, isNap, wakeDay } from './sleepRules.js';
import { wrapper } from './wrap.js';

const clock = (v: unknown): number | null => {
  const h = v == null || v === '' ? NaN : Number(v);
  return !Number.isFinite(h) ? null : h >= 0 && h < 24 ? h : ((h % 24) + 24) % 24;
};
const flag = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const extOk = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const noteOf = (v: unknown): string | null => (v ? String(v).slice(0, 500) : null);
const sourceOf = (v: unknown): string | null => (v ? String(v).slice(0, 40) : null);

/**
 * Two entries are one sleep when they end close together: a night within four
 * hours, a nap within one, and never a nap with a night. `$1` is the person
 * and `$2` when it ended.
 */
const sameSleep = (nap: boolean) =>
  `user_id = $1 AND ${NAP_SQL} = ${nap ? 'TRUE' : 'FALSE'} AND ts BETWEEN $2::timestamptz - interval '${nap ? 1 : 4} hours' AND $2::timestamptz + interval '${nap ? 1 : 4} hours'`;
const NEAREST = 'ORDER BY abs(extract(epoch FROM ts - $2::timestamptz)), id LIMIT 1';

// ---- The habit ----

type Ticking = { id: string; hours: number; ts: number; wake_h: number | null; nap: boolean; ticked: boolean };
const TICKING = `id::text, hours, (EXTRACT(EPOCH FROM ts) * 1000)::float8 AS ts, wake_h, ${NAP_SQL} AS nap, ticked`;

const goalOf = async (c: PoolClient, uid: number): Promise<number> =>
  cleanSleep((await c.query<{ sleep: unknown }>('SELECT sleep FROM users WHERE id = $1', [uid])).rows[0]?.sleep)?.goal ?? SLEEP_GOAL;
const reached = (hours: number, goal: number) => Math.round(hours * 60) >= Math.round(goal * 60);

/**
 * Tick the Sleep habit for nights that reached the goal, each once, so a tick
 * the person takes back stays taken back. Only the nights given, or (for a
 * new goal or a new habit) the ones that ended in the last day and a half:
 * changing the goal mustn't rewrite weeks that were already scored. A night
 * put right that no longer reaches it gives its tick back.
 */
export async function autoTickSleep(c: PoolClient, uid: number, which: string[] | 'recent'): Promise<void> {
  if (which !== 'recent' && !which.length) return;
  const h = (
    await c.query<{ id: string; days: string; paused: boolean; archived: boolean; since: string }>(
      `SELECT id::text, days, paused, archived, to_char(COALESCE(since, created_at::date), 'YYYY-MM-DD') AS since
       FROM habits WHERE user_id = $1 AND auto = 'sleep' ORDER BY id LIMIT 1`,
      [uid]
    )
  ).rows[0];
  if (!h || h.paused || h.archived) return;
  const goal = await goalOf(c, uid);
  const nights = (
    which === 'recent'
      ? await c.query<Ticking>(`SELECT ${TICKING} FROM nights WHERE user_id = $1 AND ts > now() - interval '36 hours'`, [uid])
      : await c.query<Ticking>(`SELECT ${TICKING} FROM nights WHERE user_id = $1 AND id = ANY($2::bigint[])`, [uid, which])
  ).rows;
  for (const n of nights) {
    const made = !n.nap && reached(n.hours, goal);
    const day = wakeDay(n.ts, n.wake_h);
    if (made && !n.ticked) {
      if (day >= h.since && h.days[new Date(`${day}T12:00:00Z`).getUTCDay()] === '1')
        await c.query('INSERT INTO habit_checkins (habit_id, user_id, day) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [h.id, uid, day]);
      await c.query('UPDATE nights SET ticked = TRUE WHERE id = $1', [n.id]);
    } else if (!made && n.ticked && which !== 'recent') {
      await c.query('DELETE FROM habit_checkins WHERE habit_id = $1 AND day = $2', [h.id, day]);
      await c.query('UPDATE nights SET ticked = FALSE WHERE id = $1', [n.id]);
    }
  }
}

/** Add the Sleep habit, if it isn't there. There's only ever one, and it counts from today. */
export async function addSleepHabit(c: PoolClient, uid: number, h: { name: string; color: string; target: string; days: string; why: string | null; cue: string | null; reminderTime: string | null; since: string | null }): Promise<void> {
  if ((await c.query(`SELECT 1 FROM habits WHERE user_id = $1 AND auto = 'sleep'`, [uid])).rowCount) return;
  await c.query(
    `INSERT INTO habits (user_id, name, color, target, days, sort, why, reminder_time, cue, auto, since)
     VALUES ($1,$2,$3,$4,$5,(SELECT COALESCE(MAX(sort), -1) + 1 FROM habits WHERE user_id = $1),$6,$7,$8,'sleep',$9)`,
    [uid, h.name, h.color, h.target, h.days, h.why, h.reminderTime, h.cue, h.since]
  );
  await c.query(`UPDATE nights SET ticked = FALSE WHERE user_id = $1 AND ts > now() - interval '36 hours'`, [uid]);
  await autoTickSleep(c, uid, 'recent');
}

// ---- Nights from a watch, a ring or a health app ----

interface Row {
  id: string;
  hours: number;
  ts: number;
  source: string | null;
  asleep: boolean;
  edited: boolean | null;
  hasStages: boolean;
}
const ROW = `id::text, hours, (EXTRACT(EPOCH FROM ts) * 1000)::float8 AS ts, source, ${ASLEEP_SQL} AS asleep, edited, stages IS NOT NULL AS "hasStages"`;

/**
 * Save imported nights, each once.
 *
 * A night a device measured takes the place of one typed in, or guessed from
 * the phone lying still, for the same sleep: it's the better record, and what
 * only the person can say (how it felt, a note) stays on it. A guess never
 * replaces what someone typed. The same night sent again follows the device
 * while it's still growing (someone fell back asleep), until the person puts
 * it right themselves.
 */
export async function importNights(uid: number, nights: any[], ignored: Set<string>): Promise<{ added: number; skipped: number }> {
  const out = { added: 0, skipped: 0 };
  await tx(async (c) => {
    // One import at a time for one person: the phone's background check and
    // the app opening can both bring this morning's night in.
    await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
    const touched: string[] = [];
    for (const n of nights) {
      const ts = Number(n?.ts);
      const hours = Math.round(Number(n?.hours) * 100) / 100;
      const quality = n?.quality == null ? 0 : Math.round(Number(n.quality));
      if (!extOk(n?.extId) || ignored.has(n.extId) || !Number.isFinite(ts) || ts > Date.now() + 10 * 60_000 || !(hours > 0 && hours < 24) || !(quality >= (n.quality == null ? 0 : 1) && quality <= 10)) {
        out.skipped++;
        continue;
      }
      const when = new Date(ts);
      const bedH = clock(n.bedH);
      const wakeH = clock(n.wakeH);
      const nap = flag(n.nap) ?? isNap(hours, bedH);
      const asleep = flag(n.asleep);
      const measured = asleep !== false;
      const stages = cleanStages(n.stages);
      const stagesJson = stages ? JSON.stringify(stages) : null;

      const own = (await c.query<Row>(`SELECT ${ROW} FROM nights WHERE user_id = $1 AND ext_id = $2`, [uid, n.extId])).rows[0];
      if (own) {
        const grown = hours > own.hours + 0.05 || ts > own.ts + 60_000;
        if (own.edited === false && (grown || (stages && !own.hasStages))) {
          await c.query(
            `UPDATE nights SET hours = $2, bed_h = $3, wake_h = $4, ts = $5, nap = $6, asleep = COALESCE($7, asleep), stages = COALESCE($8, stages),
                    quality = CASE WHEN ${RATED_SQL} THEN quality ELSE $9 END
             WHERE id = $1`,
            [own.id, hours, bedH, wakeH, when, nap, asleep, stagesJson, quality]
          );
          touched.push(own.id);
        } else if (stages && !own.hasStages && Math.abs(stages.deep + stages.rem + stages.light - own.hours * 60) <= 20) {
          // From before stages were kept: they're added, and nothing else is touched.
          await c.query('UPDATE nights SET stages = $2, asleep = COALESCE(asleep, $3) WHERE id = $1', [own.id, stagesJson, asleep]);
        }
        continue;
      }

      const same = (await c.query<Row>(`SELECT ${ROW} FROM nights WHERE ${sameSleep(nap)} ${NEAREST}`, [uid, when])).rows[0];
      if (same) {
        if (measured && (!same.source || !same.asleep)) {
          await c.query(
            `UPDATE nights SET hours = $2, bed_h = $3, wake_h = $4, ts = $5, nap = $6, asleep = $7, stages = $8, source = $9, ext_id = $10, edited = FALSE,
                    quality = CASE WHEN ${RATED_SQL} THEN quality ELSE $11 END, rated = ${RATED_SQL}
             WHERE id = $1`,
            [same.id, hours, bedH, wakeH, when, nap, asleep, stagesJson, sourceOf(n.source) ?? 'Health Connect', n.extId, quality]
          );
          touched.push(same.id);
          out.added++;
        } else out.skipped++;
        continue;
      }
      const row = await c.query<{ id: string }>(
        `INSERT INTO nights (user_id, hours, quality, bed_h, wake_h, ts, source, ext_id, nap, asleep, rated, stages, edited)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE,$11,FALSE) RETURNING id::text`,
        [uid, hours, quality, bedH, wakeH, when, sourceOf(n.source) ?? 'Health Connect', n.extId, nap, asleep, stagesJson]
      );
      touched.push(row.rows[0].id);
      out.added++;
    }
    await autoTickSleep(c, uid, touched);
  });
  return out;
}

// ---- Routes ----

const HOURS = 'Hours must be between 0 and 24';
const QUALITY = 'Quality must be between 0 and 10';
const NOT_YET = 'That night hasn’t ended yet';
/** A phone's clock can run a little ahead of the server's. */
const ahead = (ts: number) => ts > Date.now() + 10 * 60_000;

export function sleepRouter(deps: { idempotency: any }) {
  const router = express.Router();
  const wrap = wrapper('[sleep]');
  const idempotency = deps.idempotency as RequestHandler;

  router.post(
    '/api/nights',
    requireAuth,
    idempotency,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const b = req.body || {};
      const hours = Number(b.hours);
      const quality = Math.round(Number(b.quality ?? 0));
      // Optional: lets the user log a night for a past day.
      const ts = b.ts != null && Number.isFinite(Number(b.ts)) ? Number(b.ts) : Date.now();
      if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return res.status(400).json({ error: HOURS });
      if (!Number.isFinite(quality) || quality < 0 || quality > 10) return res.status(400).json({ error: QUALITY });
      if (ahead(ts)) return res.status(400).json({ error: NOT_YET });
      const when = new Date(ts);
      const bedH = clock(b.bedH);
      const nap = flag(b.nap) ?? isNap(hours, bedH);
      const note = noteOf(b.note);
      // An undone delete brings back all of what was there: where it came
      // from and its stages, and the health app's next sync may touch it again.
      const extId = extOk(b.extId) ? b.extId : null;
      const source = sourceOf(b.source);
      const stages = cleanStages(b.stages);
      const values = [hours, quality, bedH, clock(b.wakeH), note, source, extId, nap, flag(b.asleep), flag(b.rated), stages ? JSON.stringify(stages) : null];
      await tx(async (c) => {
        await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [uid]);
        if (extId) {
          await c.query('DELETE FROM health_ignored WHERE user_id = $1 AND ext_id = $2', [uid, extId]);
          if ((await c.query('SELECT 1 FROM nights WHERE user_id = $1 AND ext_id = $2', [uid, extId])).rowCount) return;
        }
        // A night that's already there is put right rather than counted twice.
        const same = (await c.query<Row>(`SELECT ${ROW} FROM nights WHERE ${sameSleep(nap)} ${NEAREST}`, [uid, when])).rows[0];
        let id = same?.id;
        if (same && b.quick === true && same.source && same.asleep) {
          // "Yes, about my usual times": the watch knew better, and got here first.
          if (quality) await c.query('UPDATE nights SET quality = $2, rated = TRUE WHERE id = $1', [same.id, quality]);
        } else if (same) {
          await c.query(
            `UPDATE nights SET hours = $2, quality = $3, bed_h = $4, wake_h = $5, note = COALESCE($6, note), source = COALESCE($7, source), ext_id = COALESCE($8, ext_id),
                    nap = $9, asleep = COALESCE($10, CASE WHEN source IS NULL THEN asleep ELSE FALSE END), rated = COALESCE($11, TRUE), stages = $12, edited = TRUE, ts = $13
             WHERE id = $1`,
            [same.id, ...values, when]
          );
        } else {
          id = (
            await c.query<{ id: string }>(
              `INSERT INTO nights (hours, quality, bed_h, wake_h, note, source, ext_id, nap, asleep, rated, stages, ts, user_id)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id::text`,
              [...values, when, uid]
            )
          ).rows[0].id;
        }
        await autoTickSleep(c, uid, [id!]);
      });
      res.json(await buildState(uid));
    })
  );

  // Editing a night changes the one row in place. It used to be a delete and
  // then an add: if the add failed the night was simply gone, and a night from
  // the health app lost where it came from (and was marked as thrown away).
  router.patch(
    '/api/nights/:id',
    requireAuth,
    idempotency,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const b = req.body || {};
      const hours = Number(b.hours);
      const quality = Math.round(Number(b.quality));
      if (!Number.isFinite(hours) || hours < 0 || hours > 24) return res.status(400).json({ error: HOURS });
      if (!Number.isFinite(quality) || quality < 0 || quality > 10) return res.status(400).json({ error: QUALITY });
      const ts = b.ts != null && Number.isFinite(Number(b.ts)) ? Number(b.ts) : null;
      if (ts != null && ahead(ts)) return res.status(400).json({ error: NOT_YET });
      const found = await tx(async (c) => {
        const row = await c.query<{ id: string }>(
          `UPDATE nights SET hours = $1, quality = $2, bed_h = $3, wake_h = $4, note = $5, ts = COALESCE($6, ts),
                  nap = COALESCE($7, nap), asleep = COALESCE($8, asleep),
                  rated = COALESCE($9, CASE WHEN quality <> $2 THEN TRUE ELSE rated END),
                  -- A note or a face on a night doesn't stop the watch from
                  -- finishing it; putting its times right does. (The casts matter:
                  -- beside a bare -9, Postgres takes the hour for a whole number.)
                  edited = CASE WHEN abs(hours - $1) > 0.005 OR abs(COALESCE(bed_h, -9) - COALESCE($3::float8, -9)) > 0.01 OR abs(COALESCE(wake_h, -9) - COALESCE($4::float8, -9)) > 0.01 THEN TRUE ELSE edited END
           WHERE id = $10 AND user_id = $11 RETURNING id::text`,
          [hours, quality, clock(b.bedH), clock(b.wakeH), noteOf(b.note), ts == null ? null : new Date(ts), flag(b.nap), flag(b.asleep), flag(b.rated), String(req.params.id), uid]
        );
        if (row.rowCount) await autoTickSleep(c, uid, [row.rows[0].id]);
        return !!row.rowCount;
      });
      if (!found) return res.status(404).json({ error: 'That night is gone' });
      res.json(await buildState(uid));
    })
  );

  router.delete(
    '/api/nights/:id',
    requireAuth,
    idempotency,
    wrap(async (req, res) => {
      const uid = req.userId!;
      await tx(async (c) => {
        const gone = (
          await c.query<{ ext_id: string | null; ts: number; wake_h: number | null; ticked: boolean }>(
            'DELETE FROM nights WHERE id = $1 AND user_id = $2 RETURNING ext_id, (EXTRACT(EPOCH FROM ts) * 1000)::float8 AS ts, wake_h, ticked',
            [req.params.id, uid]
          )
        ).rows[0];
        if (gone?.ext_id) await c.query('INSERT INTO health_ignored (user_id, ext_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, gone.ext_id]);
        // The tick it earned goes with it; undoing the delete earns it again.
        if (gone?.ticked)
          await c.query(`DELETE FROM habit_checkins WHERE user_id = $1 AND day = $2 AND habit_id IN (SELECT id FROM habits WHERE user_id = $1 AND auto = 'sleep')`, [uid, wakeDay(gone.ts, gone.wake_h)]);
      });
      res.json(await buildState(uid));
    })
  );

  return router;
}

/** Someone's average night and how many reached their goal, this week, for the person they share with. */
export async function sleepWeek(uid: number): Promise<{ avg: number; nights: number; reached: number }> {
  const goal = cleanSleep((await one<{ sleep: unknown }>('SELECT sleep FROM users WHERE id = $1', [uid]))?.sleep)?.goal ?? SLEEP_GOAL;
  const rows = await query<{ hours: number }>(`SELECT hours FROM nights WHERE user_id = $1 AND ts >= now() - interval '7 days' AND NOT ${NAP_SQL}`, [uid]);
  return { avg: rows.length ? rows.reduce((a, r) => a + r.hours, 0) / rows.length : 0, nights: rows.length, reached: rows.filter((r) => reached(r.hours, goal)).length };
}
