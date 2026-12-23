import express, { type NextFunction, type RequestHandler, type Response } from 'express';
import { pool, query, one, tx } from './db.js';
import { requireAuth, type AuthedRequest } from './auth.js';
import { wrapper } from './wrap.js';
import { buildState, WORKOUT_COLS } from './state.js';
import { dayOk } from './journal.js';

// Workouts: what was done (with its sets), the routines it's planned from, the
// exercises a person added themselves, and their body weight and measurements.
//
// Weights are kilograms, distances metres, times seconds and lengths
// centimetres, whatever units the person sees them in. The rules here mirror
// web/src/lib/guest.ts; the duplication is deliberate, as the server can't
// trust what a phone sent.

const MAX_SETS = 300;
const MAX_ROUTINES = 200;
const MAX_EXERCISES = 1000;
const MAX_IMPORT = 200;

/* eslint-disable @typescript-eslint/no-explicit-any */

const finite = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const within = (v: unknown, lo: number, hi: number, dp = 0): number | null => {
  const n = finite(v);
  return n === null ? null : Math.round(Math.min(hi, Math.max(lo, n)) * 10 ** dp) / 10 ** dp;
};
const text = (v: unknown, max: number): string | null => {
  const s = typeof v === 'string' ? v.trim().slice(0, max) : '';
  return s || null;
};
const EXERCISE_ID = /^[a-z0-9_-]{1,40}$/i;
const KINDS = ['w', 'd', 'f'];
const has = (o: any, k: string) => Object.prototype.hasOwnProperty.call(o ?? {}, k);

/** What a set can say about itself beyond reps and weight; left out when it doesn't apply. */
function setExtras(s: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof s?.id === 'string' && EXERCISE_ID.test(s.id)) out.id = s.id;
  const b = within(s?.b, 0, 999);
  if (b !== null) out.b = b;
  if (KINDS.includes(s?.k)) out.k = s.k;
  const ss = within(s?.ss, 0, 99);
  if (ss) out.ss = ss;
  const secs = within(s?.s, 0, 86_400);
  if (secs) out.s = secs;
  const m = within(s?.m, 0, 1_000_000);
  if (m) out.m = m;
  const rpe = within(s?.rpe, 1, 10, 1);
  if (rpe !== null) out.rpe = rpe;
  const note = text(s?.note, 300);
  if (note) out.note = note;
  return out;
}

/**
 * Normalise a strength-set list coming from the client. Sets are stored as
 * JSONB, so this is the only guard against junk reaching the column: cap the
 * count, coerce every field, and drop anything without an exercise name.
 */
export function cleanSets(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = raw
    .slice(0, MAX_SETS)
    .map((s: any) => ({
      ex: String(s?.ex ?? '').trim().slice(0, 60),
      reps: within(s?.reps, 0, 9999) ?? 0,
      weight: within(s?.weight, 0, 9999, 4),
      ...setExtras(s),
    }))
    .filter((s) => s.ex);
  return out.length ? JSON.stringify(out) : null;
}

/** A routine's exercises, the same way: names, planned sets and rests, and nothing else. */
export function cleanItems(raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  const out = raw
    .slice(0, 60)
    .map((i: any) => ({
      ex: String(i?.ex ?? '').trim().slice(0, 60),
      ...(typeof i?.id === 'string' && EXERCISE_ID.test(i.id) ? { id: i.id } : {}),
      rest: within(i?.rest, 0, 3600),
      ...(within(i?.ss, 0, 99) ? { ss: within(i.ss, 0, 99) } : {}),
      ...(text(i?.note, 300) ? { note: text(i.note, 300) } : {}),
      sets: (Array.isArray(i?.sets) ? i.sets : []).slice(0, 40).map((s: any) => {
        const { k, s: secs, m } = setExtras(s);
        return { reps: within(s?.reps, 0, 9999) || null, weight: within(s?.weight, 0, 9999, 4), ...(k ? { k } : {}), ...(secs ? { s: secs } : {}), ...(m ? { m } : {}) };
      }),
    }))
    .filter((i) => i.ex);
  return out.length ? JSON.stringify(out) : null;
}

/** The weekdays a routine is for; none picked is no days at all. */
export const cleanDays = (v: unknown): string | null => (typeof v === 'string' && /^[01]{7}$/.test(v) && v.includes('1') ? v : null);

/** How someone trains, from PATCH /me: only what the app knows, within reason. Undefined when it isn't usable. */
export function cleanFitness(v: unknown): Record<string, unknown> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const p = v as any;
  const out: Record<string, unknown> = {};
  if (p.unit === 'kg' || p.unit === 'lb') out.unit = p.unit;
  if (p.dist === 'km' || p.dist === 'mi') out.dist = p.dist;
  const goal = within(p.goal, 1, 14);
  if (goal !== null) out.goal = goal;
  const rest = within(p.rest, 0, 900);
  if (rest !== null) out.rest = rest;
  const bar = within(p.bar, 0, 100, 4);
  if (bar !== null) out.bar = bar;
  if (p.habitId === null) out.habitId = null;
  else if (/^\d{1,18}$/.test(String(p.habitId ?? ''))) out.habitId = String(p.habitId);
  if (typeof p.awake === 'boolean') out.awake = p.awake;
  if (typeof p.sound === 'boolean') out.sound = p.sound;
  return out;
}

const MUSCLES = ['chest', 'shoulders', 'triceps', 'biceps', 'forearms', 'lats', 'upperback', 'traps', 'lowerback', 'abs', 'glutes', 'quads', 'hamstrings', 'calves', 'adductors', 'cardio'];
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'other'];
const EX_KINDS = ['weight', 'body', 'time', 'cardio'];

/** One of the person's own exercises, or null without a name or a usable id. */
export function cleanExercise(id: unknown, b: any) {
  const name = text(b?.name, 60);
  if (!name || typeof id !== 'string' || !EXERCISE_ID.test(id)) return null;
  const muscle = MUSCLES.includes(b.muscle) ? (b.muscle as string) : 'abs';
  return {
    id,
    name,
    muscle,
    also: [...new Set((Array.isArray(b.also) ? b.also : []).filter((m: unknown) => MUSCLES.includes(String(m)) && m !== muscle))].slice(0, 6) as string[],
    equip: EQUIPMENT.includes(b.equip) ? (b.equip as string) : 'other',
    kind: EX_KINDS.includes(b.kind) ? (b.kind as string) : 'weight',
    note: text(b.note, 300),
  };
}

const MEASURES: Record<string, [number, number]> = {
  weight: [1, 700], fat: [1, 80], neck: [5, 150], shoulders: [20, 300], chest: [20, 300], waist: [20, 300], hips: [20, 300], arm: [5, 150], thigh: [10, 200], calf: [5, 150],
};
/** A day's measurements, keeping only ones a body can have. Null when nothing's left. */
export function cleanBody(v: unknown): Record<string, number> | null {
  if (!v || typeof v !== 'object') return null;
  const out: Record<string, number> = {};
  for (const [k, [lo, hi]] of Object.entries(MEASURES)) {
    const n = finite((v as any)[k]);
    if (n !== null && n >= lo && n <= hi) out[k] = Math.round(n * 10_000) / 10_000;
  }
  return Object.keys(out).length ? out : null;
}

export const saveExercise = (uid: number, e: NonNullable<ReturnType<typeof cleanExercise>>, run: (sql: string, p: any[]) => Promise<unknown> = query, replace = true) =>
  run(
    `INSERT INTO exercises (user_id, id, name, muscle, also, equip, kind, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (user_id, id) DO ${replace ? 'UPDATE SET name = EXCLUDED.name, muscle = EXCLUDED.muscle, also = EXCLUDED.also, equip = EXCLUDED.equip, kind = EXCLUDED.kind, note = EXCLUDED.note' : 'NOTHING'}`,
    [uid, e.id, e.name, e.muscle, JSON.stringify(e.also), e.equip, e.kind, e.note]
  );

/** When a workout was, from the client: a real moment, else now. */
const moment = (v: unknown): Date => {
  const n = finite(v);
  return n !== null && n > Date.UTC(1990, 0, 1) && n < Date.now() + 2 * 86_400_000 ? new Date(n) : new Date();
};
const ID = /^\d{1,18}$/;

/** One of the person's own workout types, or none: a type deleted meanwhile never loses the workout. */
async function ownCategory(uid: number, id: unknown): Promise<{ id: string; name: string } | null> {
  if (!ID.test(String(id ?? ''))) return null;
  return (await one<{ id: string; name: string }>('SELECT id::text, name FROM workout_categories WHERE id = $1 AND user_id = $2', [String(id), uid])) ?? null;
}
async function ownRoutine(uid: number, id: unknown): Promise<string | null> {
  if (!ID.test(String(id ?? ''))) return null;
  return (await one<{ id: string }>('SELECT id::text FROM workout_templates WHERE id = $1 AND user_id = $2', [String(id), uid]))?.id ?? null;
}

/**
 * Two records of one session: they share more than half of the shorter one.
 * `$ts` and `$dur` name the parameters the other one is in.
 */
export const sameSession = (ts: string, dur: string) =>
  `LEAST(ts + make_interval(mins => GREATEST(dur, 1)), ${ts}::timestamptz + make_interval(mins => GREATEST(${dur}::int, 1))) - GREATEST(ts, ${ts}::timestamptz)
     > make_interval(mins => LEAST(GREATEST(dur, 1), GREATEST(${dur}::int, 1))) / 2`;

type Guard = (req: AuthedRequest, res: Response, next: NextFunction) => unknown;

export function fitnessRouter(deps: { idempotency: Guard; rateLimit: (name: string, max: number, windowMs: number) => RequestHandler }) {
  const router = express.Router();
  const wrap = wrapper('[fitness]');
  const { idempotency } = deps;

  // ---------------- Workouts ----------------

  router.post(
    '/api/workouts',
    requireAuth,
    idempotency as RequestHandler,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const b = req.body || {};
      const cat = await ownCategory(uid, b.catId);
      const name = text(b.name, 80) ?? cat?.name ?? 'Workout';
      const dur = within(b.dur, 0, 1440) ?? 0;
      const logged = cleanSets(b.sets);
      if (!dur && !logged) return res.status(400).json({ error: 'Say how many minutes it was' });
      const ts = moment(b.ts);
      const kcal = within(b.kcal, 0, 20_000) || null;
      const row = [
        uid, cat?.id ?? null, name, dur, text(b.dist, 20), kcal, text(b.intensity, 20), ts, text(b.note, 500), logged, await ownRoutine(uid, b.routineId),
      ];
      // The watch may have brought this very session in already: then the log
      // goes onto it, with the watch's calories and distance, rather than
      // counting the hour twice. One with sets on it is a log of its own.
      const joined = await one(
        `UPDATE workouts SET category_id = COALESCE($2, category_id), name = $3, dur = CASE WHEN $4::int > 0 THEN $4 ELSE dur END,
                dist = COALESCE($5, dist), kcal = COALESCE($6, kcal), intensity = COALESCE($7, intensity), ts = $8,
                note = COALESCE($9, note), sets = $10::jsonb, routine_id = $11
         WHERE id = (SELECT id FROM workouts
                     WHERE user_id = $1 AND ext_id IS NOT NULL AND sets IS NULL
                       AND ts BETWEEN $8::timestamptz - interval '1 day' AND $8::timestamptz + interval '1 day'
                       AND ${sameSession('$8', '$4')}
                     ORDER BY abs(extract(epoch FROM ts - $8::timestamptz)) LIMIT 1)
         RETURNING id`,
        row
      );
      if (!joined)
        await query(
          `INSERT INTO workouts (user_id, category_id, name, dur, dist, kcal, intensity, ts, note, sets, routine_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          row
        );
      res.json(await buildState(uid));
    })
  );

  // Only what's sent changes, so an edit that doesn't mention the sets (or an
  // older app that doesn't know about names and notes) can't wipe them.
  router.patch(
    '/api/workouts/:id',
    requireAuth,
    idempotency as RequestHandler,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const b = req.body || {};
      const vals: unknown[] = [];
      const sets: string[] = [];
      const set = (col: string, v: unknown, cast = '') => {
        vals.push(v);
        sets.push(`${col} = $${vals.length}${cast}`);
      };
      if (has(b, 'name') && text(b.name, 80)) set('name', text(b.name, 80));
      if (has(b, 'dur')) set('dur', within(b.dur, 0, 1440) ?? 0);
      if (has(b, 'catId')) {
        // Null is "no type"; one that isn't theirs, or is gone, leaves the type it had.
        const cat = await ownCategory(uid, b.catId);
        if (cat || b.catId === null) set('category_id', cat?.id ?? null);
      }
      if (has(b, 'dist')) set('dist', text(b.dist, 20));
      if (has(b, 'kcal')) set('kcal', within(b.kcal, 0, 20_000) || null);
      if (has(b, 'intensity')) set('intensity', text(b.intensity, 20));
      if (has(b, 'note')) set('note', text(b.note, 500));
      if (has(b, 'sets')) set('sets', cleanSets(b.sets), '::jsonb');
      if (has(b, 'routineId')) set('routine_id', await ownRoutine(uid, b.routineId));
      if (finite(b.ts) !== null) set('ts', moment(b.ts));
      if (sets.length) {
        vals.push(req.params.id, uid);
        await query(`UPDATE workouts SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length}`, vals);
      }
      res.json(await buildState(uid));
    })
  );

  router.delete(
    '/api/workouts/:id',
    requireAuth,
    idempotency as RequestHandler,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const gone = await one<{ ext_id: string | null }>('DELETE FROM workouts WHERE id = $1 AND user_id = $2 RETURNING ext_id', [req.params.id, uid]);
      if (gone?.ext_id) await query('INSERT INTO health_ignored (user_id, ext_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, gone.ext_id]);
      res.json(await buildState(uid));
    })
  );

  // The workouts older than the state's window. Records are of all time, so
  // the Workouts pages ask for these once, when there are any.
  router.get(
    '/api/workouts/archive',
    requireAuth,
    wrap(async (req, res) => {
      const workouts = await query(`SELECT ${WORKOUT_COLS} FROM workouts WHERE user_id = $1 AND ts <= now() - interval '400 days' ORDER BY ts DESC LIMIT 5000`, [req.userId!]);
      res.json({ workouts });
    })
  );

  // Workouts brought from another app's export (lib/gymImport.ts reads the
  // file on the phone). One that starts the same minute as one that's here is
  // that one, so importing a newer export adds only what's new.
  router.post(
    '/api/workouts/import',
    requireAuth,
    deps.rateLimit('workouts-import', 300, 60 * 60 * 1000),
    wrap(async (req, res) => {
      const uid = req.userId!;
      const rows: any[] = Array.isArray(req.body?.workouts) ? req.body.workouts.slice(0, MAX_IMPORT) : [];
      const own: any[] = Array.isArray(req.body?.exercises) ? req.body.exercises.slice(0, 500) : [];
      const cats = new Set((await query<{ id: string }>('SELECT id::text FROM workout_categories WHERE user_id = $1', [uid])).map((c) => c.id));
      let added = 0;
      let skipped = 0;
      await tx(async (c) => {
        for (const x of own) {
          const e = cleanExercise(x?.id, x);
          if (e) await saveExercise(uid, e, (sql, p) => c.query(sql, p), false);
        }
        const times = rows.map((w) => finite(w?.ts)).filter((t): t is number => t !== null);
        const minute = (t: number) => Math.floor(t / 60_000);
        const here = new Set(
          times.length
            ? (
                await c.query<{ ts: number }>(`SELECT (EXTRACT(EPOCH FROM ts) * 1000)::float8 AS ts FROM workouts WHERE user_id = $1 AND ts BETWEEN $2 AND $3`, [
                  uid, new Date(Math.min(...times) - 60_000), new Date(Math.max(...times) + 60_000),
                ])
              ).rows.map((r) => minute(r.ts))
            : []
        );
        const params: unknown[] = [];
        const values: string[] = [];
        for (const w of rows) {
          const ts = finite(w?.ts);
          if (ts === null || ts < Date.UTC(1990, 0, 1) || ts > Date.now() + 86_400_000 || here.has(minute(ts))) {
            skipped++;
            continue;
          }
          here.add(minute(ts));
          const row = [
            uid, cats.has(String(w.catId)) ? String(w.catId) : null, text(w.name, 80) ?? 'Workout', within(w.dur, 0, 1440) ?? 0, text(w.dist, 20),
            within(w.kcal, 0, 20_000) || null, new Date(ts), text(w.note, 500), cleanSets(w.sets),
          ];
          values.push(`(${row.map((v) => (params.push(v), `$${params.length}`)).join(',')})`);
          added++;
        }
        if (values.length) await c.query(`INSERT INTO workouts (user_id, category_id, name, dur, dist, kcal, ts, note, sets) VALUES ${values.join(',')}`, params);
      });
      res.json({ added, skipped, state: await buildState(uid) });
    })
  );

  // ---------------- Routines ----------------

  async function routineRow(uid: number, b: any) {
    const name = text(b?.name, 60);
    if (!name) return null;
    return [name, (await ownCategory(uid, b.catId))?.id ?? null, within(b.dur, 0, 1440) || 30, text(b.intensity, 20), cleanItems(b.items), text(b.plan, 60), cleanDays(b.days), text(b.note, 500)];
  }

  // One routine, or several together: a ready-made plan is added in one go.
  router.post(
    '/api/wtemplates',
    requireAuth,
    idempotency as RequestHandler,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const list: any[] = Array.isArray(req.body?.routines) ? req.body.routines.slice(0, 14) : [req.body];
      const rows = (await Promise.all(list.map((b) => routineRow(uid, b)))).filter((r) => !!r);
      if (!rows.length) return res.status(400).json({ error: 'Name required' });
      const max = await one<{ m: number; n: number }>('SELECT COALESCE(MAX(sort), -1) + 1 AS m, count(*)::int AS n FROM workout_templates WHERE user_id = $1', [uid]);
      if (max!.n + rows.length > MAX_ROUTINES) return res.status(400).json({ error: 'That’s as many routines as Orpit keeps' });
      await tx(async (c) => {
        for (const [i, r] of rows.entries())
          await c.query('INSERT INTO workout_templates (user_id, sort, name, category_id, dur, intensity, items, plan, days, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [uid, max!.m + i, ...r!]);
      });
      res.json(await buildState(uid));
    })
  );

  router.patch(
    '/api/wtemplates/order',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).filter((x: string) => ID.test(x)).slice(0, MAX_ROUTINES) : [];
      if (ids.length)
        await query(
          'UPDATE workout_templates t SET sort = o.i FROM unnest($1::bigint[]) WITH ORDINALITY AS o(id, i) WHERE t.id = o.id AND t.user_id = $2',
          [ids, uid]
        );
      res.json(await buildState(uid));
    })
  );

  // Whole, as the editor holds it; only a sent field changes.
  router.patch(
    '/api/wtemplates/:id',
    requireAuth,
    idempotency as RequestHandler,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const b = req.body || {};
      const vals: unknown[] = [];
      const sets: string[] = [];
      const set = (col: string, v: unknown, cast = '') => {
        vals.push(v);
        sets.push(`${col} = $${vals.length}${cast}`);
      };
      if (has(b, 'name')) {
        if (!text(b.name, 60)) return res.status(400).json({ error: 'Name required' });
        set('name', text(b.name, 60));
      }
      if (has(b, 'catId')) set('category_id', (await ownCategory(uid, b.catId))?.id ?? null);
      if (has(b, 'dur')) set('dur', within(b.dur, 0, 1440) || 30);
      if (has(b, 'intensity')) set('intensity', text(b.intensity, 20));
      if (has(b, 'items')) set('items', cleanItems(b.items), '::jsonb');
      if (has(b, 'plan')) set('plan', text(b.plan, 60));
      if (has(b, 'days')) set('days', cleanDays(b.days));
      if (has(b, 'note')) set('note', text(b.note, 500));
      if (sets.length) {
        vals.push(req.params.id, uid);
        await query(`UPDATE workout_templates SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length}`, vals);
      }
      res.json(await buildState(uid));
    })
  );

  router.delete(
    '/api/wtemplates/:id',
    requireAuth,
    idempotency as RequestHandler,
    wrap(async (req, res) => {
      const uid = req.userId!;
      await query('DELETE FROM workout_templates WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
      res.json(await buildState(uid));
    })
  );

  // ---------------- The person's own exercises ----------------

  router.put(
    '/api/exercises/:id',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const e = cleanExercise(req.params.id, req.body);
      if (!e) return res.status(400).json({ error: 'Name required' });
      const n = await one<{ n: number }>('SELECT count(*)::int AS n FROM exercises WHERE user_id = $1 AND id <> $2', [uid, e.id]);
      if (n!.n >= MAX_EXERCISES) return res.status(400).json({ error: 'That’s as many exercises as Orpit keeps' });
      await saveExercise(uid, e);
      res.json(await buildState(uid));
    })
  );

  // Its sets keep the name they were logged with.
  router.delete(
    '/api/exercises/:id',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.userId!;
      await query('DELETE FROM exercises WHERE user_id = $1 AND id = $2', [uid, req.params.id]);
      res.json(await buildState(uid));
    })
  );

  // ---------------- Body weight and measurements ----------------

  // A day whole, so sending it again changes nothing. A day left with nothing
  // in it is a day not measured.
  router.put(
    '/api/body/:day',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const day = req.params.day;
      if (!dayOk(day)) return res.status(400).json({ error: 'Pick a date' });
      const m = cleanBody(req.body?.m);
      if (!m) await query('DELETE FROM body_logs WHERE user_id = $1 AND day = $2', [uid, day]);
      else
        await query(
          `INSERT INTO body_logs (user_id, day, m) VALUES ($1,$2,$3)
           ON CONFLICT (user_id, day) DO UPDATE SET m = EXCLUDED.m, updated_at = now()`,
          [uid, day, JSON.stringify(m)]
        );
      res.json(await buildState(uid));
    })
  );

  router.delete(
    '/api/body/:day',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.userId!;
      if (!dayOk(req.params.day)) return res.status(400).json({ error: 'Pick a date' });
      await query('DELETE FROM body_logs WHERE user_id = $1 AND day = $2', [uid, req.params.day]);
      res.json(await buildState(uid));
    })
  );

  return router;
}

/**
 * A workout from the watch at the time of one logged by hand: the log stays as
 * it is, and takes the calories and distance it didn't have. It remembers
 * which session of the watch's it is, so deleting it keeps that away too.
 */
export async function joinWatch(uid: number, w: { ts: number; dur: number; kcal: number | null; dist: string | null; extId: string }) {
  await pool.query(
    `UPDATE workouts SET ext_id = $2, kcal = COALESCE(kcal, $3), dist = COALESCE(dist, $4)
     WHERE id = (SELECT id FROM workouts
                 WHERE user_id = $1 AND ext_id IS NULL
                   AND ts BETWEEN $5::timestamptz - interval '1 day' AND $5::timestamptz + interval '1 day'
                   AND ${sameSession('$5', '$6')}
                 ORDER BY abs(extract(epoch FROM ts - $5::timestamptz)) LIMIT 1)
       AND NOT EXISTS (SELECT 1 FROM workouts WHERE user_id = $1 AND ext_id = $2)`,
    [uid, w.extId, w.kcal, w.dist, new Date(w.ts), w.dur]
  );
}
