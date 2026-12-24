import type { CustomExercise, RoutineItem, Workout, WorkoutSet, WTemplate } from '../types';
import { findExercise, type Exercise, type ExKind } from './exercises';
import {
  blocksOf, clock, distName, distSaved, exerciseKeyOf, fromKg, fromMetres, isWork, oneRepMax, parseClockSecs, parseDist, parseNum, recordKinds, round, toKg, toMetres, unitName,
  type RecordKind, type Session, type SetBlock,
} from './gym';
import { dayKey } from './format';
import { t } from '../i18n';
import type { Draft, DraftBlock, DraftSet, Fit } from './gymStore';

// What happens to a workout while it's being typed: made from a routine or an
// earlier session, changed set by set, and turned back into the kilograms,
// metres and seconds that are saved. Pure, so all of it can be tested.

type Units = Pick<Fit, 'unit' | 'dist'>;
export type History = Map<string, Session[]>;

let n = 0;
export const uid = (): string => `${Date.now().toString(36)}${(n++).toString(36)}`;

const bare = (v: number) => String(v);
const asTyped = (s: { reps: number | null; weight: number | null; s?: number; m?: number }, u: Units) => ({
  w: s.weight ? bare(fromKg(s.weight, u.unit)) : '',
  r: s.reps ? bare(s.reps) : '',
  s: s.s ? clockTyped(s.s) : '',
  m: s.m ? bare(fromMetres(s.m, u.dist)) : '',
});
/** A time the way it's typed, always in Western digits: "1:30". */
export function clockTyped(secs: number): string {
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const two = (x: number) => String(x).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(Math.round(secs % 60))}` : `${m}:${two(Math.round(secs % 60))}`;
}

export const emptySet = (over: Partial<DraftSet> = {}): DraftSet => ({ uid: uid(), w: '', r: '', s: '', m: '', ...over });

/**
 * A time as people type it into one small box. "1:30" and "1.30" are what they
 * look like. Bare digits are minutes for a run ("30") and, for a plank,
 * seconds up to 99 ("90") and then minutes and seconds ("130" is 1:30).
 */
export function typedSecs(raw: string, kind: ExKind): number | null {
  const n = parseNum(raw);
  if (n == null) return null;
  if (/[:٫.,\s]/.test(raw.trim())) return parseClockSecs(raw);
  if (kind === 'cardio') return n * 60;
  return n < 100 ? n : Math.floor(n / 100) * 60 + (n % 100);
}

/** The columns a kind of exercise needs. */
export function columns(b: DraftBlock, custom: CustomExercise[] | undefined, f: Units): { key: 'w' | 'r' | 's' | 'm'; head: string; name: string; decimal?: boolean }[] {
  const kg = { key: 'w' as const, head: b.kind === 'body' ? `+${unitName(f.unit)}` : unitName(f.unit), name: t('Weight'), decimal: true };
  if (b.kind === 'cardio') return [{ key: 'm', head: distName(f.dist), name: t('Distance'), decimal: true }, { key: 's', head: t('Time'), name: t('Time') }];
  if (b.kind === 'time') {
    const loaded = findExercise(b, custom)?.equip !== 'bodyweight' || b.sets.some((s) => s.w || s.aim?.weight);
    return [...(loaded ? [kg] : []), { key: 's' as const, head: t('Time'), name: t('Time') }];
  }
  return [kg, { key: 'r', head: t('Reps'), name: t('Reps') }];
}

/** What a set says so far, in what's kept. */
export function valuesOf(s: DraftSet, u: Units, kind: ExKind): { weight: number | null; reps: number; s?: number; m?: number } {
  const w = parseNum(s.w);
  const secs = s.s.trim() ? typedSecs(s.s, kind) : null;
  const far = parseNum(s.m);
  return { weight: w ? toKg(w, u.unit) : null, reps: Math.round(parseNum(s.r) ?? 0), ...(secs ? { s: secs } : {}), ...(far ? { m: toMetres(far, u.dist) } : {}) };
}

/** Whether there's enough in it to count as a set. */
export function filled(s: DraftSet, kind: ExKind, u: Units): boolean {
  const v = valuesOf(s, u, kind);
  return kind === 'time' ? !!v.s : kind === 'cardio' ? !!(v.s || v.m) : v.reps > 0;
}

/** An empty set takes what it was aiming for, so a session done as planned is one tick a set. */
export function takeAim(s: DraftSet, kind: ExKind, u: Units): DraftSet {
  const aim = s.aim;
  if (!aim) return s;
  const typed = asTyped({ reps: aim.reps, weight: aim.weight, s: aim.s, m: aim.m }, u);
  const blank = !s.w && !s.r && !s.s && !s.m;
  return {
    ...s,
    w: s.w || (kind === 'body' && !blank ? '' : typed.w),
    r: s.r || typed.r,
    s: s.s || (kind === 'cardio' && !blank ? '' : typed.s),
    m: s.m || (kind === 'cardio' && !blank ? '' : typed.m),
  };
}

// ---- Making a block ------------------------------------------------------------

/** Last time's set in the same place: warm-ups line up with warm-ups, working sets with working sets. */
function lastFor(last: Session | undefined, sets: { k?: string }[], i: number): { was: WorkoutSet | null; end: WorkoutSet | null } {
  if (!last) return { was: null, end: null };
  const same = (s: { k?: string }) => isWork(s) === isWork(sets[i]);
  const at = sets.slice(0, i).filter(same).length;
  const mine = last.sets.filter(same);
  return { was: mine[at] ?? null, end: mine[mine.length - 1] ?? null };
}

/** Fill in last time beside every set, and what to aim for where the plan doesn't say. */
export function withLast(b: DraftBlock, history: History, custom?: CustomExercise[]): DraftBlock {
  const last = history.get(exerciseKeyOf(b, custom))?.[0];
  return {
    ...b,
    sets: b.sets.map((s, i) => {
      const { was, end } = lastFor(last, b.sets, i);
      const plan = s.aim;
      return {
        ...s,
        last: was ? { weight: was.weight, reps: was.reps, ...(was.s ? { s: was.s } : {}), ...(was.m ? { m: was.m } : {}) } : null,
        // The weight last lifted beats the one a plan was written with months ago; the reps are the plan's.
        // A set more than last time goes on at the weight that ended on.
        aim: was || plan ? { weight: was?.weight ?? plan?.weight ?? end?.weight ?? null, reps: plan?.reps ?? was?.reps ?? null, ...(plan?.s || was?.s ? { s: plan?.s || was?.s } : {}), ...(plan?.m || was?.m ? { m: plan?.m || was?.m } : {}) } : undefined,
      };
    }),
  };
}

/** An exercise just picked: as many sets as last time, or three (one for cardio). */
export function blockOf(e: Exercise | { id?: string; name: string; kind: ExKind }, history: History, custom?: CustomExercise[]): DraftBlock {
  const base: DraftBlock = { uid: uid(), ex: e.name, ...(e.id ? { id: e.id } : {}), kind: e.kind, rest: null, note: '', sets: [] };
  const last = history.get(exerciseKeyOf(base, custom))?.[0];
  const kinds = last?.sets.length ? last.sets.slice(0, 12).map((s) => s.k) : Array(e.kind === 'cardio' ? 1 : 3).fill(undefined);
  base.sets = kinds.map((k) => emptySet(k ? { k } : {}));
  return withLast(base, history, custom);
}

const kindOf = (ref: { id?: string; ex: string }, sets: { reps?: number | null; s?: number; m?: number; weight?: number | null }[], custom?: CustomExercise[]): ExKind =>
  findExercise(ref, custom)?.kind ?? (sets.some((s) => s.m) ? 'cardio' : sets.some((s) => s.s) && !sets.some((s) => s.reps) ? 'time' : sets.some((s) => s.weight) ? 'weight' : 'body');

/** A routine's exercises, ready to do. `typed` writes the plan into the boxes (for writing one down afterwards, or editing it). */
export function fromItems(items: RoutineItem[], u: Units, custom?: CustomExercise[], typed = false): DraftBlock[] {
  return items.map((i) => ({
    uid: uid(),
    ex: i.ex,
    ...(i.id ? { id: i.id } : {}),
    kind: kindOf(i, i.sets, custom),
    ...(i.ss ? { ss: i.ss } : {}),
    rest: i.rest,
    note: i.note || '',
    sets: (i.sets.length ? i.sets : [{ reps: null, weight: null }]).map((s) =>
      emptySet({ ...(s.k ? { k: s.k } : {}), ...(typed ? asTyped(s, u) : { aim: { weight: s.weight, reps: s.reps, ...(s.s ? { s: s.s } : {}), ...(s.m ? { m: s.m } : {}) } }) })
    ),
  }));
}

/** A routine written down as done: its reps, at the weights last lifted. */
export const asDone = (items: RoutineItem[], history: History, u: Units, custom?: CustomExercise[]): DraftBlock[] =>
  fromItems(items, u, custom).map((b) => {
    const x = withLast(b, history, custom);
    return { ...x, sets: x.sets.map((s) => takeAim(s, x.kind, u)) };
  });

/** A workout's exercises, as typed (to change it, or write down the same again) or as something to aim for. */
export function fromSets(sets: WorkoutSet[] | null, u: Units, custom?: CustomExercise[], typed = true): DraftBlock[] {
  return blocksOf(sets, custom).map((b: SetBlock) => ({
    uid: uid(),
    ex: b.ex,
    ...(b.id ? { id: b.id } : {}),
    kind: b.kind,
    ...(b.ss ? { ss: b.ss } : {}),
    rest: null,
    note: b.note,
    sets: b.sets.map((s) =>
      emptySet({ ...(s.k ? { k: s.k } : {}), ...(typed ? { ...asTyped(s, u), ...(s.rpe ? { rpe: s.rpe } : {}) } : { aim: { weight: s.weight, reps: s.reps || null, ...(s.s ? { s: s.s } : {}), ...(s.m ? { m: s.m } : {}) } }) })
    ),
  }));
}

export const blankDraft = (f: Units, now = Date.now()): Draft => ({
  name: '', catId: null, blocks: [], note: '', intensity: null, routineId: null, unit: f.unit, dist: f.dist, startedAt: now, rest: null, editId: null,
});

/** A live workout: from a routine, from an earlier workout, or from nothing. */
export function startDraft(from: { routine?: WTemplate; workout?: Workout } | null, f: Units, history: History, custom?: CustomExercise[], now = Date.now()): Draft {
  const d = blankDraft(f, now);
  const src = from?.routine ?? from?.workout;
  if (!src) return d;
  const blocks = from?.routine ? fromItems(from.routine.items || [], f, custom) : fromSets(from!.workout!.sets, f, custom, false);
  return { ...d, name: src.name, catId: src.catId, routineId: from?.routine ? from.routine.id : from?.workout?.routineId ?? null, blocks: blocks.map((b) => withLast(b, history, custom)) };
}

const two = (x: number) => String(x).padStart(2, '0');
export const timeOf = (ts: number): string => `${two(new Date(ts).getHours())}:${two(new Date(ts).getMinutes())}`;
/** The moment a day and a time make, here. */
export const momentOf = (day: string, time: string): number => new Date(`${day}T${/^\d{2}:\d{2}$/.test(time) ? time : '12:00'}:00`).getTime();

/** A new entry's day, time and length: it's just been done, and took as long as theirs usually do. */
export function logDefaults(workouts: Pick<Workout, 'dur' | 'ts'>[], now = Date.now()): { day: string; time: string; dur: string } {
  const recent = [...workouts].sort((a, b) => b.ts - a.ts).slice(0, 9).map((w) => w.dur).filter((x) => x > 0).sort((a, b) => a - b);
  const dur = recent.length ? recent[Math.floor(recent.length / 2)] : 45;
  const from = new Date(now - dur * 60_000);
  from.setMinutes(Math.floor(from.getMinutes() / 5) * 5, 0, 0);
  // Just after midnight it began yesterday.
  return { day: dayKey(from.getTime()), time: timeOf(from.getTime()), dur: String(dur) };
}

/** A workout opened to be changed. */
export function editDraft(w: Workout, f: Units, custom?: CustomExercise[]): Draft {
  const far = parseDist(w.dist);
  return {
    ...blankDraft(f), name: w.name, catId: w.catId, note: w.note || '', intensity: w.intensity, routineId: w.routineId ?? null, blocks: fromSets(w.sets, f, custom), editId: w.id,
    day: dayKey(w.ts), time: timeOf(w.ts), dur: w.dur ? String(w.dur) : '', far: far ? bare(fromMetres(far, f.dist)) : '', kcal: w.kcal ? String(w.kcal) : '',
  };
}

export function routineDraft(r: WTemplate | null, f: Units, custom?: CustomExercise[]): Draft {
  return { ...blankDraft(f), ...(r ? { name: r.name, catId: r.catId, note: r.note || '', blocks: fromItems(r.items || [], f, custom, true), editId: r.id, days: r.days || '', plan: r.plan ?? null } : { days: '', plan: null }) };
}

// ---- Units changed while something was half typed ------------------------------------

/** The same draft in other units: 100 typed in kilograms becomes 220.5, not 100 pounds. */
export function inUnits(d: Draft, f: Units): Draft {
  if (d.unit === f.unit && d.dist === f.dist) return d;
  const w = (v: string) => {
    const x = parseNum(v);
    return x == null ? v : bare(fromKg(toKg(x, d.unit), f.unit));
  };
  const m = (v: string) => {
    const x = parseNum(v);
    return x == null ? v : bare(fromMetres(toMetres(x, d.dist), f.dist));
  };
  return {
    ...d, unit: f.unit, dist: f.dist, ...(d.far ? { far: m(d.far) } : {}),
    blocks: d.blocks.map((b) => ({ ...b, sets: b.sets.map((s) => ({ ...s, w: d.unit === f.unit ? s.w : w(s.w), m: d.dist === f.dist ? s.m : m(s.m) })) })),
  };
}

// ---- Changing it -------------------------------------------------------------------------

export const mapBlock = (d: Draft, id: string, fn: (b: DraftBlock) => DraftBlock): Draft => ({ ...d, blocks: d.blocks.map((b) => (b.uid === id ? fn(b) : b)) });
export const mapSet = (d: Draft, block: string, set: string, fn: (s: DraftSet) => DraftSet): Draft => mapBlock(d, block, (b) => ({ ...b, sets: b.sets.map((s) => (s.uid === set ? fn(s) : s)) }));

/** One more set, like the one before it: what was typed there becomes what to aim for, or is typed again. */
export function addSet(b: DraftBlock, u: Units, typed: boolean): DraftBlock {
  const prev = b.sets[b.sets.length - 1];
  if (!prev) return { ...b, sets: [emptySet()] };
  const v = valuesOf(prev, u, b.kind);
  const has = filled(prev, b.kind, u);
  const next = emptySet(prev.k && prev.k !== 'f' ? { k: prev.k } : {});
  if (typed) return { ...b, sets: [...b.sets, has ? { ...next, w: prev.w, r: prev.r, s: prev.s, m: prev.m } : next] };
  return { ...b, sets: [...b.sets, { ...next, aim: has ? { ...v, reps: v.reps || null } : prev.aim, last: null }] };
}

/**
 * A set done at another weight than planned: the sets after it that aimed at
 * the same weight now aim at the one that was used. A ladder (60, 70, 80)
 * keeps its steps.
 */
export function carryOn(b: DraftBlock, set: string, u: Units): DraftBlock {
  const at = b.sets.findIndex((s) => s.uid === set);
  const s = b.sets[at];
  if (!s || s.k === 'w') return b;
  const v = valuesOf(s, u, b.kind);
  const was = s.aim?.weight ?? null;
  if (v.weight === was || v.weight == null) return b;
  return { ...b, sets: b.sets.map((x, i) => (i > at && !x.done && !x.w && x.k !== 'w' && x.k !== 'd' && (x.aim?.weight ?? null) === was ? { ...x, aim: { ...(x.aim ?? { reps: v.reps || null }), weight: v.weight } } : x)) };
}

/** Aim every working set still to do at this. */
export const aimAt = (b: DraftBlock, weight: number, reps: number): DraftBlock => ({
  ...b, sets: b.sets.map((s) => (s.done || s.k === 'w' || s.k === 'd' ? s : { ...s, aim: { ...(s.aim ?? {}), weight, reps } })),
});

export function moveBlock(d: Draft, id: string, by: -1 | 1): Draft {
  const at = d.blocks.findIndex((b) => b.uid === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= d.blocks.length) return d;
  const blocks = [...d.blocks];
  [blocks[at], blocks[to]] = [blocks[to], blocks[at]];
  return { ...d, blocks: tidySupersets(blocks) };
}

/** Supersets are neighbours: a number left on one exercise alone, or split apart, is taken off. */
export function tidySupersets(blocks: DraftBlock[]): DraftBlock[] {
  return blocks.map((b, i) => (b.ss && blocks[i - 1]?.ss !== b.ss && blocks[i + 1]?.ss !== b.ss ? { ...b, ss: undefined } : b));
}
/** Join an exercise with the one after it. */
export function pairNext(d: Draft, id: string): Draft {
  const at = d.blocks.findIndex((b) => b.uid === id);
  if (at < 0 || at + 1 >= d.blocks.length) return d;
  const ss = d.blocks[at].ss ?? d.blocks[at + 1].ss ?? Math.max(0, ...d.blocks.map((b) => b.ss || 0)) + 1;
  const was = [d.blocks[at].ss, d.blocks[at + 1].ss].filter(Boolean);
  return { ...d, blocks: d.blocks.map((b, i) => (i === at || i === at + 1 || (b.ss && was.includes(b.ss)) ? { ...b, ss } : b)) };
}
export const unpair = (d: Draft, id: string): Draft => ({ ...d, blocks: tidySupersets(d.blocks.map((b) => (b.uid === id ? { ...b, ss: undefined } : b))) });

/** The rest a tick starts: none in the middle of a superset, where the next exercise is the rest. */
export function restFor(d: Draft, blockId: string, usual: number): number {
  const at = d.blocks.findIndex((b) => b.uid === blockId);
  const b = d.blocks[at];
  if (!b || b.kind === 'cardio') return 0;
  if (b.ss && d.blocks[at + 1]?.ss === b.ss) return 0;
  return b.rest ?? usual;
}

/**
 * A set done: what it aimed for fills the boxes left empty, a new weight
 * carries on to the sets after it, and the rest starts. Null when there isn't
 * enough in it to count, or it's already ticked or gone.
 */
export function tickSet(d: Draft, set: string, f: Units & { rest: number }, now = Date.now()): Draft | null {
  const b = d.blocks.find((x) => x.sets.some((y) => y.uid === set));
  const s = b?.sets.find((y) => y.uid === set);
  if (!b || !s || s.done) return null;
  const full = takeAim(s, b.kind, f);
  if (!filled(full, b.kind, f)) return null;
  const next = mapBlock(mapSet(d, b.uid, set, () => ({ ...full, done: true })), b.uid, (x) => carryOn(x, set, f));
  // The last set of all has nothing to rest for.
  const more = next.blocks.some((x) => x.sets.some((y) => !y.done));
  const secs = more && s.k !== 'd' ? restFor(next, b.uid, f.rest) : 0;
  return { ...next, lastTick: now, rest: secs > 0 ? { until: now + secs * 1000, total: secs, ex: set } : null };
}

/** Everything typed, as one string, to tell whether a page has anything on it to lose. */
export const essence = (d: Draft): string =>
  JSON.stringify([d.name, d.catId, d.note, d.intensity, d.day, d.time, d.dur, d.far, d.kcal, d.days, d.blocks.map((b) => [b.ex, b.id, b.ss, b.rest, b.note, b.sets.map((s) => [s.w, s.r, s.s, s.m, s.k, s.rpe])])]);
/** Mark this as how it was opened. */
export const seal = (d: Draft): Draft => ({ ...d, was: essence(d) });
export const touched = (d: Draft): boolean => d.was !== essence(d);

// ---- Turning it back into what's saved -------------------------------------------------------

/** The sets worth keeping. Live, only the ticked ones; otherwise every one with something in it. */
export function toSets(d: Draft, u: Units, tickedOnly = false): WorkoutSet[] {
  const out: WorkoutSet[] = [];
  let at = 0;
  for (const b of d.blocks) {
    const keep = b.sets.filter((s) => (tickedOnly ? s.done : true) && filled(s, b.kind, u));
    if (!keep.length || !b.ex.trim()) continue;
    keep.forEach((s, i) => {
      const v = valuesOf(s, u, b.kind);
      out.push({
        ex: b.ex.trim(), reps: v.reps, weight: v.weight, ...(b.id ? { id: b.id } : {}), b: at, ...(s.k ? { k: s.k } : {}), ...(b.ss ? { ss: b.ss } : {}),
        ...(v.s ? { s: v.s } : {}), ...(v.m ? { m: v.m } : {}), ...(s.rpe ? { rpe: s.rpe } : {}), ...(i === 0 && b.note.trim() ? { note: b.note.trim() } : {}),
      });
    });
    at++;
  }
  return out;
}

export function toItems(d: Draft, u: Units): RoutineItem[] {
  return d.blocks
    .filter((b) => b.ex.trim())
    .map((b) => ({
      ex: b.ex.trim(), ...(b.id ? { id: b.id } : {}), rest: b.rest, ...(b.ss ? { ss: b.ss } : {}), ...(b.note.trim() ? { note: b.note.trim() } : {}),
      sets: b.sets.map((s) => {
        const v = valuesOf(s, u, b.kind);
        return { reps: v.reps || null, weight: v.weight, ...(s.k ? { k: s.k } : {}), ...(v.s ? { s: v.s } : {}), ...(v.m ? { m: v.m } : {}) };
      }),
    }));
}

/** The distance a log is saved with: what was typed, else its cardio added up. */
export function savedDist(d: Draft, sets: WorkoutSet[], u: Units): string | null {
  const typed = d.far ? parseNum(d.far) : null;
  return distSaved(typed ? toMetres(typed, u.dist) : sets.reduce((a, s) => a + (s.m || 0), 0));
}

/** Whether a finished workout has different exercises, or a different number of sets, from its routine. */
export function differs(sets: WorkoutSet[], r: WTemplate, custom?: CustomExercise[]): boolean {
  const shape = (list: { key: string; n: number }[]) => list.map((x) => `${x.key}:${x.n}`).join('|');
  const done = blocksOf(sets, custom).map((b) => ({ key: b.key, n: b.sets.length }));
  const plan = (r.items || []).map((i) => ({ key: exerciseKeyOf(i, custom), n: i.sets.length }));
  return done.length > 0 && shape(done) !== shape(plan);
}

/** A routine brought up to date with what was done: its rests and notes stay. */
export function updatedItems(sets: WorkoutSet[], r: WTemplate, custom?: CustomExercise[]): RoutineItem[] {
  const old = new Map((r.items || []).map((i) => [exerciseKeyOf(i, custom), i]));
  return blocksOf(sets, custom).map((b) => {
    const was = old.get(b.key);
    return {
      ex: b.ex, ...(b.id ? { id: b.id } : {}), rest: was?.rest ?? null, ...(b.ss ? { ss: b.ss } : {}), ...(was?.note || b.note ? { note: was?.note || b.note } : {}),
      sets: b.sets.map((s) => ({ reps: s.reps || null, weight: s.weight, ...(s.k ? { k: s.k } : {}), ...(s.s ? { s: s.s } : {}), ...(s.m ? { m: s.m } : {}) })),
    };
  });
}

// ---- While it's going ------------------------------------------------------------------------

export interface Tally {
  done: number;
  total: number;
  volume: number;
}
export function tally(d: Draft, u: Units): Tally {
  let done = 0;
  let total = 0;
  let vol = 0;
  for (const b of d.blocks)
    for (const s of b.sets) {
      total++;
      if (!s.done) continue;
      done++;
      const v = valuesOf(s, u, b.kind);
      if (s.k !== 'w') vol += (v.weight || 0) * v.reps;
    }
  return { done, total, volume: round(vol, 2) };
}

/**
 * The ticked sets that beat everything before them, and how. An exercise done
 * for the first time sets none: everything would be a record.
 */
export function liveRecords(d: Draft, history: History, u: Units, custom?: CustomExercise[]): Map<string, RecordKind> {
  const out = new Map<string, RecordKind>();
  const best = new Map<string, Record<string, number>>();
  for (const b of d.blocks) {
    const key = exerciseKeyOf(b, custom);
    const past = history.get(key);
    if (!past?.length) continue;
    const kinds = recordKinds(b.kind, key).filter((k) => k !== 'volume');
    if (!best.has(key))
      best.set(key, {
        weight: Math.max(...past.map((s) => s.heaviest)), '1rm': Math.max(...past.map((s) => s.best1rm)), reps: Math.max(...past.map((s) => s.maxReps)),
        secs: Math.max(...past.map((s) => s.secs)), metres: Math.max(...past.map((s) => s.metres)),
      });
    const top = best.get(key)!;
    for (const s of b.sets) {
      if (!s.done || s.k === 'w') continue;
      const v = valuesOf(s, u, b.kind);
      const now: Record<string, number> = { weight: v.reps ? v.weight || 0 : 0, '1rm': oneRepMax(v.weight, v.reps), reps: v.reps, secs: v.s || 0, metres: v.m || 0 };
      for (const k of kinds)
        if (top[k] > 0 && now[k] > top[k] + 1e-6) {
          out.set(s.uid, k);
          break;
        }
      for (const k of kinds) top[k] = Math.max(top[k], now[k]);
    }
  }
  return out;
}

/** How long a live workout was, in minutes: to now, or to the last set if finishing was forgotten. */
export function liveMinutes(d: Draft, now = Date.now()): number {
  const end = d.lastTick && now - d.lastTick > 45 * 60_000 ? d.lastTick + 60_000 : now;
  return Math.max(1, Math.min(1440, Math.round((end - d.startedAt) / 60_000)));
}

export const lastText = (s: DraftSet, kind: ExKind, u: Units): string => {
  const l = s.last;
  if (!l) return '—';
  if (kind === 'cardio') return [l.m ? String(fromMetres(l.m, u.dist)) : '', l.s ? clock(l.s) : ''].filter(Boolean).join(' · ') || '—';
  if (kind === 'time') return l.s ? clock(l.s) : '—';
  return l.weight ? `${fromKg(l.weight, u.unit)} × ${l.reps}` : `× ${l.reps}`;
};
