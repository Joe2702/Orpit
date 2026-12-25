import type { AppState, CustomExercise, RoutineItem, Workout, WorkoutSet } from '../types';
import { num, t, tn } from '../i18n';
import { exerciseKey, findExercise, setName, type ExKind, type Muscle } from './exercises';
import { startOfDay } from './period';
import { nightsOnly } from './nights';
import { clock, distText, fromKg, parseDist, plain, round, toKg, unitName, volumeText, weightText } from './training';

export * from './training';
/** What tells one exercise from another (lib/exercises.ts). */
export const exerciseKeyOf = exerciseKey;

// The arithmetic of training, apart from any screen so it can be tested: sets
// grouped into exercises, records, weekly sets per muscle, and what to lift.

/** A workout's distance: its own, else its cardio sets added up. */
export function workoutMetres(w: Pick<Workout, 'dist' | 'sets'>): number | null {
  return parseDist(w.dist) ?? ((w.sets || []).reduce((a, s) => a + (s.m || 0), 0) || null);
}

// ---- Sets into exercises -----------------------------------------------------------

export interface SetBlock {
  key: string;
  ex: string;
  id?: string;
  kind: ExKind;
  ss?: number;
  note: string;
  sets: WorkoutSet[];
}

const guessKind = (sets: WorkoutSet[]): ExKind =>
  sets.some((s) => s.m) ? 'cardio' : sets.some((s) => s.s) && !sets.some((s) => s.reps) ? 'time' : sets.some((s) => s.weight) ? 'weight' : 'body';

/**
 * A workout's sets as the exercises they were done in. Sets say which block
 * they belong to; older ones don't, and there a run of the same name is one.
 */
export function blocksOf(sets: WorkoutSet[] | null | undefined, custom?: CustomExercise[]): SetBlock[] {
  const out: SetBlock[] = [];
  let lastB: number | undefined;
  for (const s of sets || []) {
    const key = exerciseKey(s, custom);
    const prev = out[out.length - 1];
    if (prev && prev.key === key && s.b === lastB) prev.sets.push(s);
    else out.push({ key, ex: s.ex, id: s.id, kind: 'body', ss: s.ss, note: s.note || '', sets: [s] });
    lastB = s.b;
  }
  for (const b of out) {
    b.kind = findExercise({ id: b.id, ex: b.ex }, custom)?.kind ?? guessKind(b.sets);
    b.note = b.sets.find((s) => s.note)?.note || '';
  }
  return out;
}

/** A set that counts: warm-ups don't. */
export const isWork = (s: { k?: string }): boolean => s.k !== 'w';

/** Kilograms moved: weight times reps, warm-ups left out. */
export const volume = (sets: WorkoutSet[] | null | undefined): number => (sets || []).filter(isWork).reduce((a, s) => a + (s.weight || 0) * (s.reps || 0), 0);

export const workSets = (sets: WorkoutSet[] | null | undefined): number => (sets || []).filter(isWork).length;

/** The most someone could lift once, from a set they did (Epley). Past 12 reps it's a guess, so those don't count. */
export function oneRepMax(weight: number | null | undefined, reps: number): number {
  if (!weight || weight <= 0 || reps < 1 || reps > 12) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

/** One set in words: "60 kg × 8", "12 reps", "1:30", "5.2 km in 28:10". */
export function setText(s: Pick<WorkoutSet, 'reps' | 'weight' | 's' | 'm'>, kind: ExKind, f: { unit: 'kg' | 'lb'; dist: 'km' | 'mi' }): string {
  if (kind === 'cardio') {
    const parts = [s.m ? distText(s.m, f.dist) : '', s.s ? clock(s.s) : ''].filter(Boolean);
    return parts.join(' · ') || '—';
  }
  if (kind === 'time') return [s.weight ? weightText(s.weight, f.unit) : '', s.s ? clock(s.s) : ''].filter(Boolean).join(' · ') || '—';
  if (kind === 'weight') return s.weight ? `${weightText(s.weight, f.unit)} × ${num(s.reps)}` : tn(s.reps, '{n} rep', '{n} reps');
  return s.weight ? `+${weightText(s.weight, f.unit)} × ${num(s.reps)}` : tn(s.reps, '{n} rep', '{n} reps');
}

// ---- One exercise over time ---------------------------------------------------------

export interface Session {
  workout: Workout;
  sets: WorkoutSet[];
  best1rm: number;
  heaviest: number;
  volume: number;
  reps: number;
  maxReps: number;
  secs: number;
  metres: number;
}

/** What one workout did of one exercise. */
function sessionOf(workout: Workout, sets: WorkoutSet[]): Session {
  const work = sets.filter(isWork);
  return {
    workout,
    sets,
    best1rm: Math.max(0, ...work.map((s) => oneRepMax(s.weight, s.reps))),
    heaviest: Math.max(0, ...work.map((s) => (s.reps > 0 ? s.weight || 0 : 0))),
    volume: volume(sets),
    reps: work.reduce((a, s) => a + s.reps, 0),
    maxReps: Math.max(0, ...work.map((s) => s.reps)),
    secs: Math.max(0, ...work.map((s) => s.s || 0)),
    metres: Math.max(0, ...work.map((s) => s.m || 0)),
  };
}

/** Every exercise ever done and its sessions, newest first, from one pass over the workouts. */
export function historyOf(workouts: Workout[], custom?: CustomExercise[]): Map<string, Session[]> {
  const out = new Map<string, Session[]>();
  for (const w of [...workouts].sort((a, b) => b.ts - a.ts)) {
    const mine = new Map<string, WorkoutSet[]>();
    for (const s of w.sets || []) {
      const key = exerciseKey(s, custom);
      const had = mine.get(key);
      if (had) had.push(s);
      else mine.set(key, [s]);
    }
    for (const [key, sets] of mine) {
      const list = out.get(key);
      const one = sessionOf(w, sets);
      if (list) list.push(one);
      else out.set(key, [one]);
    }
  }
  return out;
}

/** Every workout that has this exercise, newest first, with its sets there. */
export function sessionsOf(workouts: Workout[], key: string, custom?: CustomExercise[], before = Infinity): Session[] {
  const out: Session[] = [];
  for (const w of workouts) {
    if (w.ts >= before || !w.sets?.length) continue;
    const sets = w.sets.filter((s) => exerciseKey(s, custom) === key);
    if (!sets.length) continue;
    out.push(sessionOf(w, sets));
  }
  return out.sort((a, b) => b.workout.ts - a.workout.ts);
}

export type RecordKind = 'weight' | '1rm' | 'volume' | 'reps' | 'secs' | 'metres';
export interface GymRecord {
  kind: RecordKind;
  value: number;
  /** The set, for the ones a single set holds. */
  set?: WorkoutSet;
  workout: Workout;
}

/** On these machines the weight is help, so more of it isn't a record. */
const ASSISTED = new Set(['dip-assisted', 'pullup-assisted']);

/** Which records make sense for a kind of exercise. */
export const recordKinds = (kind: ExKind, key = ''): RecordKind[] =>
  ASSISTED.has(key) ? ['reps'] : kind === 'weight' ? ['weight', '1rm', 'volume', 'reps'] : kind === 'body' ? ['reps', 'weight'] : kind === 'time' ? ['secs'] : ['metres', 'secs'];

const valueOf = (s: Session, k: RecordKind): number =>
  k === 'weight' ? s.heaviest : k === '1rm' ? s.best1rm : k === 'volume' ? s.volume : k === 'reps' ? s.maxReps : k === 'secs' ? s.secs : s.metres;

/** The best of each kind over these sessions. The first to reach a figure keeps the record. */
export function recordsOf(sessions: Session[], kind: ExKind, key = ''): GymRecord[] {
  const oldest = [...sessions].reverse();
  return recordKinds(kind, key).flatMap((k) => {
    let best: Session | null = null;
    for (const s of oldest) if (valueOf(s, k) > (best ? valueOf(best, k) : 0)) best = s;
    if (!best) return [];
    const v = valueOf(best, k);
    const work = best.sets.filter(isWork);
    const set = k === 'weight' ? work.find((s) => (s.weight || 0) === v) : k === '1rm' ? work.find((s) => oneRepMax(s.weight, s.reps) === v) : k === 'reps' ? work.find((s) => s.reps === v) : k === 'secs' ? work.find((s) => s.s === v) : k === 'metres' ? work.find((s) => s.m === v) : undefined;
    return [{ kind: k, value: v, set, workout: best.workout }];
  });
}

export const recordName = (k: RecordKind): string =>
  k === 'weight' ? t('Heaviest') : k === '1rm' ? t('Estimated one-rep max') : k === 'volume' ? t('Most in one workout') : k === 'reps' ? t('Most reps') : k === 'secs' ? t('Longest') : t('Furthest');
export function recordValue(r: Pick<GymRecord, 'kind' | 'value'>, f: { unit: 'kg' | 'lb'; dist: 'km' | 'mi' }): string {
  if (r.kind === 'reps') return tn(r.value, '{n} rep', '{n} reps');
  if (r.kind === 'secs') return clock(r.value);
  if (r.kind === 'metres') return distText(r.value, f.dist);
  if (r.kind === 'volume') return volumeText(r.value, f.unit);
  return r.kind === '1rm' ? `${plain(fromKg(r.value, f.unit), 1)} ${unitName(f.unit)}` : weightText(r.value, f.unit);
}

export interface NewRecord extends GymRecord {
  key: string;
  ex: string;
  id?: string;
  /** What it was before. */
  was: number;
}

/**
 * The records a workout set. An exercise's first time sets none: everything
 * would be one. One line an exercise, the most telling kind first.
 */
export function newRecords(w: Workout, all: Map<string, Session[]>, custom?: CustomExercise[]): NewRecord[] {
  const out: NewRecord[] = [];
  const seen = new Set<string>();
  for (const b of blocksOf(w.sets, custom)) {
    if (seen.has(b.key)) continue;
    seen.add(b.key);
    const before = (all.get(b.key) || []).filter((x) => x.workout.id !== w.id && x.workout.ts < w.ts);
    if (!before.length) continue;
    const now = sessionsOf([w], b.key, custom);
    const old = new Map(recordsOf(before, b.kind, b.key).map((r) => [r.kind, r.value]));
    for (const r of recordsOf(now, b.kind, b.key)) {
      const was = old.get(r.kind) || 0;
      if (was > 0 && r.value > was + 1e-6) {
        out.push({ ...r, key: b.key, ex: b.ex, id: b.id, was });
        break;
      }
    }
  }
  return out;
}

// ---- What to lift next ---------------------------------------------------------------

/** The smallest honest step up: 2.5 kg on a bar, 5 for big lower-body lifts, 2 for dumbbells; 5 or 10 lb. */
export function stepUp(key: string, custom: CustomExercise[] | undefined, unit: 'kg' | 'lb', now = Infinity): number {
  const e = findExercise({ id: key, ex: '' }, custom);
  const legs = !!e && ['quads', 'glutes', 'hamstrings'].includes(e.muscle);
  if (unit === 'lb') return toKg(legs && e?.equip !== 'dumbbell' ? 10 : 5, 'lb');
  // On light dumbbells 2 kg is a leap: racks go up by one there.
  return e?.equip === 'dumbbell' ? (now < 12 ? 1 : 2) : legs ? 5 : 2.5;
}

export interface Suggestion {
  weight: number;
  reps: number;
  /** up: more weight. reps: the same weight, more reps. same: hold it. */
  kind: 'up' | 'reps' | 'same';
}

/**
 * What to try, from last time: every working set at or over the target reps
 * earns more weight; otherwise the same weight for one more rep. The target is
 * the routine's, or what last time's best set did.
 */
export function suggest(last: Session | undefined, target: number | null, key: string, custom: CustomExercise[] | undefined, unit: 'kg' | 'lb'): Suggestion | null {
  if (!last || ASSISTED.has(key)) return null;
  const top = last.heaviest;
  const work = last.sets.filter((s) => isWork(s) && s.k !== 'd' && (s.weight || 0) === top && s.reps > 0);
  if (!(top > 0) || !work.length) return null;
  const least = Math.min(...work.map((s) => s.reps));
  const goal = target || Math.max(...work.map((s) => s.reps));
  if (least >= goal && (target != null || work.length >= 2)) return { weight: round(top + stepUp(key, custom, unit, top), 4), reps: goal, kind: 'up' };
  if (least < goal) return { weight: top, reps: Math.min(goal, least + 1), kind: 'reps' };
  return { weight: top, reps: goal + 1, kind: 'reps' };
}

// ---- Plates and warm-ups ---------------------------------------------------------------

const PLATES = { kg: [25, 20, 15, 10, 5, 2.5, 1.25], lb: [45, 35, 25, 10, 5, 2.5] };
export const plateSizes = (unit: 'kg' | 'lb') => PLATES[unit];
export const barSizes = (unit: 'kg' | 'lb') => (unit === 'lb' ? [45, 35, 25, 15] : [20, 15, 10, 7.5]);
/** The person's bar in their unit: a 20 kg bar is the 45 lb one, not 44.1. */
export function myBar(f: { bar: number; unit: 'kg' | 'lb' }): number {
  const mine = fromKg(f.bar, f.unit);
  return barSizes(f.unit).reduce((best, b) => (Math.abs(b - mine) < Math.abs(best - mine) ? b : best));
}

/** Plates for each side, heaviest first, in the unit given; `left` is what they can't make. */
export function plates(total: number, bar: number, unit: 'kg' | 'lb'): { side: number[]; left: number } {
  let each = (total - bar) / 2;
  const side: number[] = [];
  if (each <= 0) return { side, left: round(Math.min(0, total - bar), 2) };
  for (const p of PLATES[unit]) while (each >= p - 1e-9) (side.push(p), (each -= p));
  return { side, left: round(each * 2, 2) };
}

/** Warm-up sets before a heavy one: the bar, then about 40, 60 and 80 per cent of it, on real plates. */
export function warmups(work: number, bar: number, unit: 'kg' | 'lb'): { weight: number; reps: number }[] {
  const step = unit === 'lb' ? 5 : 2.5;
  const at = (pct: number) => Math.max(bar, Math.round((work * pct) / step) * step);
  const out = [{ weight: bar, reps: 10 }, { weight: at(0.4), reps: 8 }, { weight: at(0.6), reps: 5 }, { weight: at(0.8), reps: 3 }];
  return out.filter((s, i) => s.weight < work && (i === 0 || s.weight > out[i - 1].weight));
}

/** What a one-rep max means for sets of other lengths. */
export const repTable = (max: number): { reps: number; weight: number }[] => [1, 2, 3, 4, 5, 6, 8, 10, 12].map((reps) => ({ reps, weight: reps === 1 ? max : max / (1 + reps / 30) }));

// ---- Muscles ------------------------------------------------------------------------------

export const MUSCLES: Muscle[] = ['chest', 'shoulders', 'triceps', 'biceps', 'forearms', 'lats', 'upperback', 'traps', 'lowerback', 'abs', 'glutes', 'quads', 'hamstrings', 'adductors', 'calves'];

export const muscleName = (m: string): string => {
  switch (m) {
    case 'chest': return t('Chest');
    case 'shoulders': return t('Shoulders');
    case 'triceps': return t('Triceps');
    case 'biceps': return t('Biceps');
    case 'forearms': return t('Forearms');
    case 'lats': return t('Lats');
    case 'upperback': return t('Upper back');
    case 'traps': return t('Traps');
    case 'lowerback': return t('Lower back');
    case 'abs': return t('Abs');
    case 'glutes': return t('Glutes');
    case 'quads': return t('Quads');
    case 'hamstrings': return t('Hamstrings');
    case 'adductors': return t('Inner thighs');
    case 'calves': return t('Calves');
    default: return t('Cardio and sport');
  }
};
export const equipName = (e: string): string => {
  switch (e) {
    case 'barbell': return t('Barbell');
    case 'dumbbell': return t('Dumbbell');
    case 'machine': return t('Machine');
    case 'cable': return t('Cable');
    case 'bodyweight': return t('Bodyweight');
    case 'kettlebell': return t('Kettlebell');
    case 'band': return t('Band');
    default: return t('Other');
  }
};

/** Working sets for each muscle: one for the muscle an exercise is for, half for the ones that help. */
export function muscleSets(workouts: Pick<Workout, 'sets'>[], custom?: CustomExercise[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const w of workouts)
    for (const s of w.sets || []) {
      if (!isWork(s)) continue;
      const e = findExercise(s, custom);
      if (!e) continue;
      out[e.muscle] = (out[e.muscle] || 0) + 1;
      for (const m of e.also) out[m] = (out[m] || 0) + 0.5;
    }
  return out;
}

/** Working sets a week that build most muscles: under 10 is light, past 20 rarely adds. */
export const WEEKLY_SETS: [number, number] = [10, 20];

/** A workout as a routine: the same exercises and sets, warm-ups and all. */
export function routineFrom(sets: WorkoutSet[] | null, custom?: CustomExercise[]): RoutineItem[] {
  return blocksOf(sets, custom).map((b) => ({
    ex: b.ex,
    ...(b.id ? { id: b.id } : {}),
    rest: null,
    ...(b.ss ? { ss: b.ss } : {}),
    ...(b.note ? { note: b.note } : {}),
    sets: b.sets.map((s) => ({ reps: s.reps || null, weight: s.weight, ...(s.k ? { k: s.k } : {}), ...(s.s ? { s: s.s } : {}), ...(s.m ? { m: s.m } : {}) })),
  }));
}

/** The names in a routine, for one line under it. */
export const routineLine = (r: { items?: RoutineItem[] | null }, custom?: CustomExercise[]): string => (r.items || []).map((i) => setName(i, custom)).join(t(', '));

/**
 * The type a workout with these exercises is, by the person's own types: a
 * day of chest and triceps is their "Push". Null when nothing fits.
 */
export function guessCategory(sets: { ex: string; id?: string }[], cats: { id: string; name: string }[], custom?: CustomExercise[]): string | null {
  const score: Record<string, number> = { push: 0, pull: 0, legs: 0, run: 0 };
  for (const s of sets) {
    const e = findExercise(s, custom);
    if (!e) continue;
    if (['chest', 'shoulders', 'triceps'].includes(e.muscle)) score.push++;
    else if (['lats', 'upperback', 'traps', 'biceps', 'forearms', 'lowerback'].includes(e.muscle)) score.pull++;
    else if (['quads', 'hamstrings', 'glutes', 'calves', 'adductors'].includes(e.muscle)) score.legs++;
    else if (e.muscle === 'cardio') score.run++;
  }
  const total = Object.values(score).reduce((a, b) => a + b, 0);
  if (!total) return null;
  const named = (re: RegExp): string | null => cats.find((c) => re.test(c.name.trim()))?.id ?? null;
  const share = (n: number) => n / total >= 0.6;
  if (share(score.run)) return named(/^(run|cardio|جري|كارديو)/i);
  const own = share(score.push) ? named(/^(push|دفع)/i) : share(score.pull) ? named(/^(pull|سحب)/i) : share(score.legs) ? named(/^(leg|lower|أرجل|رجل|ساق)/i) : share(score.push + score.pull) ? named(/^(upper|علوي)/i) : null;
  // No type of its own: the one they keep for lifting in general.
  return own ?? (share(total - score.run) ? named(/^(strength|gym|weight|lift|full|قوة|جيم|حديد|أثقال)/i) : null);
}

// ---- Sleep and strength ------------------------------------------------------------------------

/**
 * How much more someone lifts after a full night: each workout's best sets
 * against that exercise's usual, split by the sleep before it. Null until
 * there are enough of both to say anything (four workouts each side).
 */
export function sleepStrength(s: Pick<AppState, 'workouts' | 'nights' | 'exercises'>): { pct: number; good: number; short: number } | null {
  const night = new Map<number, number>();
  for (const n of nightsOnly(s.nights)) night.set(startOfDay(n.ts), Math.max(night.get(startOfDay(n.ts)) || 0, n.hours));
  const bests = new Map<string, { ts: number; v: number }[]>();
  for (const w of s.workouts)
    for (const b of blocksOf(w.sets, s.exercises)) {
      const v = Math.max(0, ...b.sets.filter(isWork).map((x) => oneRepMax(x.weight, x.reps)));
      if (v > 0) bests.set(b.key, [...(bests.get(b.key) || []), { ts: w.ts, v }]);
    }
  const rel = new Map<number, number[]>();
  for (const list of bests.values()) {
    if (list.length < 4) continue;
    for (const x of list) {
      // Against the sessions around it, so months of getting stronger don't read as sleep.
      const near = list.filter((y) => y !== x && Math.abs(y.ts - x.ts) <= 42 * 86_400_000).map((y) => y.v);
      if (near.length < 2) continue;
      rel.set(x.ts, [...(rel.get(x.ts) || []), x.v / (near.reduce((a, b) => a + b, 0) / near.length)]);
    }
  }
  const good: number[] = [];
  const short: number[] = [];
  for (const [ts, r] of rel) {
    const h = night.get(startOfDay(ts));
    if (h == null) continue;
    (h >= 7 ? good : short).push(r.reduce((a, b) => a + b, 0) / r.length);
  }
  if (good.length < 4 || short.length < 4) return null;
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return { pct: Math.round((mean(good) / mean(short) - 1) * 100), good: good.length, short: short.length };
}

