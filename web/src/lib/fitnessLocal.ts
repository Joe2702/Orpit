import type { AppState, BodyLog, CustomExercise, FitnessPrefs, RoutineItem, Workout, WorkoutSet, WTemplate } from '../types';

// The workout part of the stand-in for the server: what lib/guest.ts (no
// account) and demo.ts answer for workouts, routines, own exercises and the
// body log. The same rules as server/src/fitness.ts; the duplication is
// deliberate, as the server can't trust what a phone sent.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Body = Record<string, any>;

const finite = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const within = (v: unknown, lo: number, hi: number, dp = 0): number | null => {
  const n = finite(v);
  return n === null ? null : Math.round(Math.min(hi, Math.max(lo, n)) * 10 ** dp) / 10 ** dp;
};
const text = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null;
const EXERCISE_ID = /^[a-z0-9_-]{1,40}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function setExtras(s: any): Partial<WorkoutSet> {
  const out: Partial<WorkoutSet> = {};
  if (typeof s?.id === 'string' && EXERCISE_ID.test(s.id)) out.id = s.id;
  const b = within(s?.b, 0, 999);
  if (b !== null) out.b = b;
  if (s?.k === 'w' || s?.k === 'd' || s?.k === 'f') out.k = s.k;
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

export function cleanSets(raw: unknown): WorkoutSet[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw
    .slice(0, 300)
    .map((s: any) => ({ ex: String(s?.ex ?? '').trim().slice(0, 60), reps: within(s?.reps, 0, 9999) ?? 0, weight: within(s?.weight, 0, 9999, 4), ...setExtras(s) }))
    .filter((s) => s.ex);
  return out.length ? out : null;
}

export function cleanItems(raw: unknown): RoutineItem[] | null {
  if (!Array.isArray(raw)) return null;
  const out = raw
    .slice(0, 60)
    .map((i: any) => ({
      ex: String(i?.ex ?? '').trim().slice(0, 60),
      ...(typeof i?.id === 'string' && EXERCISE_ID.test(i.id) ? { id: i.id as string } : {}),
      rest: within(i?.rest, 0, 3600),
      ...(within(i?.ss, 0, 99) ? { ss: within(i.ss, 0, 99)! } : {}),
      ...(text(i?.note, 300) ? { note: text(i.note, 300)! } : {}),
      sets: (Array.isArray(i?.sets) ? i.sets : []).slice(0, 40).map((s: any) => {
        const { k, s: secs, m } = setExtras(s);
        return { reps: within(s?.reps, 0, 9999) || null, weight: within(s?.weight, 0, 9999, 4), ...(k ? { k } : {}), ...(secs ? { s: secs } : {}), ...(m ? { m } : {}) };
      }),
    }))
    .filter((i) => i.ex);
  return out.length ? out : null;
}

const cleanDays = (v: unknown): string | null => (typeof v === 'string' && /^[01]{7}$/.test(v) && v.includes('1') ? v : null);

/** Units, goal and rest timer from PATCH /me; undefined when it isn't usable. */
export function cleanFitness(v: unknown): FitnessPrefs | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const p = v as any;
  const out: FitnessPrefs = {};
  if (p.unit === 'kg' || p.unit === 'lb') out.unit = p.unit;
  if (p.dist === 'km' || p.dist === 'mi') out.dist = p.dist;
  const goal = within(p.goal, 1, 14);
  if (goal !== null) out.goal = goal;
  const rest = within(p.rest, 0, 900);
  if (rest !== null) out.rest = rest;
  const bar = within(p.bar, 0, 100, 4);
  if (bar !== null) out.bar = bar;
  if (p.habitId === null) out.habitId = null;
  else if (p.habitId !== undefined && String(p.habitId)) out.habitId = String(p.habitId);
  if (typeof p.awake === 'boolean') out.awake = p.awake;
  if (typeof p.sound === 'boolean') out.sound = p.sound;
  return out;
}

function cleanExercise(id: string, b: Body): CustomExercise | null {
  const name = text(b?.name, 60);
  if (!name || !EXERCISE_ID.test(id)) return null;
  return {
    id, name, muscle: String(b.muscle || 'abs').slice(0, 20), also: (Array.isArray(b.also) ? b.also.map(String) : []).slice(0, 6),
    equip: String(b.equip || 'other').slice(0, 20), kind: ['weight', 'body', 'time', 'cardio'].includes(b.kind) ? b.kind : 'weight', note: text(b.note, 300),
  };
}

const MEASURES: Record<string, [number, number]> = {
  weight: [1, 700], fat: [1, 80], neck: [5, 150], shoulders: [20, 300], chest: [20, 300], waist: [20, 300], hips: [20, 300], arm: [5, 150], thigh: [10, 200], calf: [5, 150],
};
/** What a body can measure (lib/gym.ts checks the same before saving, to say so). */
export const measureOk = (m: string, v: number): boolean => !!MEASURES[m] && v >= MEASURES[m][0] && v <= MEASURES[m][1];
export function cleanBody(v: any): BodyLog['m'] | null {
  const out: Record<string, number> = {};
  for (const k of Object.keys(MEASURES)) {
    const n = finite(v?.[k]);
    if (n !== null && measureOk(k, n)) out[k] = Math.round(n * 10_000) / 10_000;
  }
  return Object.keys(out).length ? out : null;
}

/** Whether two spells share more than half of the shorter one: one session, recorded twice. */
export function sameSession(aTs: number, aDur: number, bTs: number, bDur: number): boolean {
  const a = Math.max(1, aDur) * 60_000;
  const b = Math.max(1, bDur) * 60_000;
  return Math.min(aTs + a, bTs + b) - Math.max(aTs, bTs) > Math.min(a, b) / 2;
}

/** A workout from the watch at the time of one logged by hand: the log takes the calories and distance it didn't have. */
export function joinWatch(workouts: Workout[], w: { ts: number; dur: number; kcal: number | null; dist: string | null; extId: string }): Workout[] {
  const mine = workouts.filter((x) => !(x as { extId?: string }).extId && sameSession(x.ts, x.dur, w.ts, w.dur)).sort((a, b) => Math.abs(a.ts - w.ts) - Math.abs(b.ts - w.ts))[0];
  return mine ? workouts.map((x) => (x === mine ? ({ ...x, extId: w.extId, kcal: x.kcal ?? w.kcal, dist: x.dist ?? w.dist } as Workout) : x)) : workouts;
}

export interface FitnessAnswer {
  /** The lists that changed. */
  patch?: Partial<AppState>;
  /** An answer of its own, instead of the state. */
  json?: unknown;
  /** Beside the state. */
  extra?: Record<string, unknown>;
  /** Turned down, in the server's words (lib/serverError.ts has the translation). */
  error?: string;
}

/** Answer a workout request, or null when it isn't one. Nothing in `db` is changed in place. */
export function fitnessRequest(db: AppState, method: string, path: string, b: Body, now: number, newId: () => string): FitnessAnswer | null {
  const p = path.split('?')[0].split('/').filter(Boolean);
  const id = p[1];
  const route = `${method} ${p[0]}`;
  const newest = (list: Workout[]) => [...list].sort((x, y) => y.ts - x.ts);
  const moment = (v: unknown) => {
    const n = finite(v);
    return n !== null && n > Date.UTC(1990, 0, 1) && n < now + 2 * 86_400_000 ? n : now;
  };
  const cat = (v: unknown) => db.wCats.find((c) => c.id === String(v ?? ''));
  const routine = (v: unknown) => db.wTemplates.find((r) => r.id === String(v ?? ''))?.id ?? null;

  if (p[0] === 'workouts') {
    if (route === 'GET workouts' && id === 'archive') return { json: { workouts: [] } };
    if (method === 'POST' && id === 'import') {
      const minute = (t: number) => Math.floor(t / 60_000);
      const here = new Set(db.workouts.map((w) => minute(w.ts)));
      const own = [...(db.exercises || [])];
      for (const x of Array.isArray(b.exercises) ? b.exercises : []) {
        const e = cleanExercise(String(x?.id), x);
        if (e && !own.some((o) => o.id === e.id)) own.push(e);
      }
      const added: Workout[] = [];
      let skipped = 0;
      for (const w of Array.isArray(b.workouts) ? b.workouts : []) {
        const ts = finite(w?.ts);
        if (ts === null || here.has(minute(ts))) {
          skipped++;
          continue;
        }
        here.add(minute(ts));
        added.push({
          id: newId(), name: text(w.name, 80) ?? 'Workout', catId: cat(w.catId)?.id ?? null, dur: within(w.dur, 0, 1440) ?? 0, dist: text(w.dist, 20),
          kcal: within(w.kcal, 0, 20_000) || null, intensity: null, note: text(w.note, 500), sets: cleanSets(w.sets), source: null, routineId: null, ts,
        });
      }
      return { patch: { workouts: newest([...db.workouts, ...added]), exercises: own }, json: { added: added.length, skipped } };
    }
    if (method === 'POST' && !id) {
      const c = cat(b.catId);
      const row = {
        name: text(b.name, 80) ?? c?.name ?? 'Workout', catId: c?.id ?? null, dur: within(b.dur, 0, 1440) ?? 0, dist: text(b.dist, 20), kcal: within(b.kcal, 0, 20_000) || null,
        intensity: text(b.intensity, 20), note: text(b.note, 500), sets: cleanSets(b.sets), routineId: routine(b.routineId), ts: moment(b.ts),
      };
      // The watch's record of this very session, if it came first: the log goes onto it.
      const watch = db.workouts.find((w) => (w as { extId?: string }).extId && !w.sets && sameSession(w.ts, w.dur, row.ts, row.dur));
      const joined: Workout | null = watch
        ? { ...watch, ...row, catId: row.catId ?? watch.catId, dur: row.dur || watch.dur, dist: row.dist ?? watch.dist, kcal: row.kcal ?? watch.kcal, intensity: row.intensity ?? watch.intensity, note: row.note ?? watch.note }
        : null;
      return { patch: { workouts: newest(joined ? db.workouts.map((w) => (w === watch ? joined : w)) : [{ id: newId(), source: null, ...row }, ...db.workouts]) } };
    }
    if (method === 'PATCH' && id) {
      const change = (w: Workout): Workout => ({
        ...w,
        ...('name' in b && text(b.name, 80) ? { name: text(b.name, 80)! } : {}),
        ...('dur' in b ? { dur: within(b.dur, 0, 1440) ?? 0 } : {}),
        ...(cat(b.catId) ? { catId: cat(b.catId)!.id } : {}),
        ...('dist' in b ? { dist: text(b.dist, 20) } : {}),
        ...('kcal' in b ? { kcal: within(b.kcal, 0, 20_000) || null } : {}),
        ...('intensity' in b ? { intensity: text(b.intensity, 20) } : {}),
        ...('note' in b ? { note: text(b.note, 500) } : {}),
        ...('sets' in b ? { sets: cleanSets(b.sets) } : {}),
        ...('routineId' in b ? { routineId: routine(b.routineId) } : {}),
        ...(finite(b.ts) !== null ? { ts: moment(b.ts) } : {}),
      });
      return { patch: { workouts: newest(db.workouts.map((w) => (w.id === id ? change(w) : w))) } };
    }
    if (method === 'DELETE' && id) return { patch: { workouts: db.workouts.filter((w) => w.id !== id) } };
    return null;
  }

  if (p[0] === 'wtemplates') {
    const shape = (x: Body): Omit<WTemplate, 'id'> | null => {
      const name = text(x?.name, 60);
      return name
        ? { name, catId: cat(x.catId)?.id ?? null, dur: within(x.dur, 0, 1440) || 30, intensity: text(x.intensity, 20), items: cleanItems(x.items), plan: text(x.plan, 60), days: cleanDays(x.days), note: text(x.note, 500) }
        : null;
    };
    if (method === 'POST' && !id) {
      const rows = (Array.isArray(b.routines) ? b.routines.slice(0, 14) : [b]).map(shape).filter((r: unknown) => !!r) as Omit<WTemplate, 'id'>[];
      if (!rows.length) return { error: 'Name required' };
      if (db.wTemplates.length + rows.length > 200) return { error: 'That’s as many routines as Orpit keeps' };
      return { patch: { wTemplates: [...db.wTemplates, ...rows.map((r) => ({ id: newId(), ...r }))] } };
    }
    if (method === 'PATCH' && id === 'order') {
      const ids: string[] = Array.isArray(b.ids) ? b.ids.map(String) : [];
      const at = (r: WTemplate) => (ids.includes(r.id) ? ids.indexOf(r.id) : Infinity);
      return { patch: { wTemplates: [...db.wTemplates].sort((x, y) => at(x) - at(y)) } };
    }
    if (method === 'PATCH' && id) {
      if ('name' in b && !text(b.name, 60)) return { error: 'Name required' };
      return {
        patch: {
          wTemplates: db.wTemplates.map((r) => {
            if (r.id !== id) return r;
            const next = shape({ ...r, ...b })!;
            return { id: r.id, ...next };
          }),
        },
      };
    }
    if (method === 'DELETE' && id)
      return { patch: { wTemplates: db.wTemplates.filter((r) => r.id !== id), workouts: db.workouts.map((w) => (w.routineId === id ? { ...w, routineId: null } : w)) } };
    return null;
  }

  if (p[0] === 'exercises' && id) {
    const rest = (db.exercises || []).filter((e) => e.id !== id);
    if (method === 'DELETE') return { patch: { exercises: rest } };
    if (method !== 'PUT') return null;
    const e = cleanExercise(id, b);
    if (!e) return { error: 'Name required' };
    if (rest.length >= 1000) return { error: 'That’s as many exercises as Orpit keeps' };
    return { patch: { exercises: [...rest, e].sort((x, y) => x.name.localeCompare(y.name)) } };
  }

  if (p[0] === 'body' && id) {
    if (!DAY.test(id)) return { error: 'Pick a date' };
    const m = method === 'PUT' ? cleanBody(b.m) : null;
    if (method !== 'PUT' && method !== 'DELETE') return null;
    const rest = (db.body || []).filter((x) => x.day !== id);
    return { patch: { body: (m ? [...rest, { day: id, m }] : rest).sort((x, y) => (x.day < y.day ? 1 : -1)) } };
  }
  return null;
}
