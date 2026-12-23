import type { AppState, BodyMeasure, FitnessPrefs, Workout, WTemplate } from '../types';
import { num, t } from '../i18n';
import { addDays, startOfDay, startOfWeek } from './period';

// The part of training the whole app uses: units, reading a typed number, the
// weekly goal, and which routine is next. Kept apart from lib/gym.ts, which
// needs the exercise library, so Today doesn't load 169 exercises to say
// "Next: Pull day".
//
// Everything is stored in kilograms, metres and seconds. Pounds and miles are
// how it's shown and typed, never how it's kept, so switching units changes
// no entry.

// ---- Preferences ----------------------------------------------------------------

export const FITNESS_DEFAULTS: Required<FitnessPrefs> = { unit: 'kg', dist: 'km', goal: 3, rest: 90, bar: 20, habitId: null, awake: true, sound: true };

export function fitnessOf(p: { fitness?: FitnessPrefs | null } | null | undefined): Required<FitnessPrefs> {
  const f = p?.fitness || {};
  const out = { ...FITNESS_DEFAULTS };
  for (const k of Object.keys(out) as (keyof FitnessPrefs)[]) if (f[k] !== undefined && f[k] !== null) (out as Record<string, unknown>)[k] = f[k];
  return out;
}

// ---- Units ----------------------------------------------------------------------

export const LB = 2.2046226218;
export const MILE = 1609.344;
export const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

/** Kilograms as the person sees them: 45 lb comes back as 45, not 44.99. */
export const fromKg = (kg: number, unit: 'kg' | 'lb'): number => (unit === 'lb' ? round(kg * LB, 1) : round(kg, 2));
/** What they typed, as kilograms. Four decimals keep pounds exact on the way back. */
export const toKg = (v: number, unit: 'kg' | 'lb'): number => (unit === 'lb' ? round(v / LB, 4) : round(v, 3));
export const fromMetres = (m: number, unit: 'km' | 'mi'): number => round(m / (unit === 'mi' ? MILE : 1000), 2);
export const toMetres = (v: number, unit: 'km' | 'mi'): number => Math.round(v * (unit === 'mi' ? MILE : 1000));
/** Centimetres, or inches beside pounds. */
export const fromCm = (cm: number, unit: 'kg' | 'lb'): number => (unit === 'lb' ? round(cm / 2.54, 1) : round(cm, 1));
export const toCm = (v: number, unit: 'kg' | 'lb'): number => (unit === 'lb' ? round(v * 2.54, 2) : round(v, 1));

export const unitName = (u: 'kg' | 'lb'): string => (u === 'lb' ? t('lb') : t('kg'));
export const distName = (u: 'km' | 'mi'): string => (u === 'mi' ? t('mi') : t('km'));

/** A figure with the decimals it needs and no more: 60, 62.5, 1.25. */
export const plain = (n: number, dp = 2): string => num(round(n, dp), { maximumFractionDigits: dp });
export const weightText = (kg: number, unit: 'kg' | 'lb'): string => `${plain(fromKg(kg, unit))} ${unitName(unit)}`;
/** A total in kilograms or pounds, whole. */
export const volumeText = (kg: number, unit: 'kg' | 'lb'): string => `${num(Math.round(unit === 'lb' ? kg * LB : kg))} ${unitName(unit)}`;
export const distText = (m: number, unit: 'km' | 'mi'): string => `${plain(fromMetres(m, unit))} ${distName(unit)}`;

/** Any digits a keyboard can type, as Western ones. */
const western = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));

/**
 * A number as someone types it: "22.5", "22,5", "٢٢٫٥". Null for nothing or
 * nonsense, never a different number: "22.5" once became 225 here.
 */
export function parseNum(raw: string): number | null {
  const s = western(raw).replace(/[٫,]/g, '.').replace(/[^\d.]/g, '');
  const at = s.indexOf('.');
  const one = at < 0 ? s : s.slice(0, at + 1) + s.slice(at + 1).replace(/\./g, '');
  if (!/\d/.test(one)) return null;
  const n = Number(one);
  return Number.isFinite(n) ? n : null;
}

/** "1:30" for 90, "1:02:05" past an hour. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const two = (n: number) => num(n, { minimumIntegerDigits: 2 });
  const rest = `${h ? two(Math.floor((s % 3600) / 60)) : num(Math.floor(s / 60))}:${two(s % 60)}`;
  return h ? `${num(h)}:${rest}` : rest;
}

/** A time as typed: "1:30", "90" (seconds), "1:02:05". */
export function parseClockSecs(raw: string): number | null {
  const parts = western(raw).split(/[:٫.,\s]+/).filter(Boolean).map((p) => p.replace(/\D/g, ''));
  if (!parts.length || parts.some((p) => !p)) return null;
  return parts.slice(-3).reduce((sum, p) => sum * 60 + Number(p), 0);
}

/** Metres in a workout's distance, which is kept as text: "5.2 km", "3 mi", "800 m", or a bare "5" (km). */
export function parseDist(text: string | null | undefined): number | null {
  if (!text) return null;
  const v = parseNum(text);
  if (v == null || v <= 0) return null;
  const s = text.toLowerCase();
  if (/mi|ميل/.test(s)) return Math.round(v * MILE);
  if (/km|كم/.test(s)) return Math.round(v * 1000);
  if (/\d\s*(m(?![a-z])|م(?![\u0600-\u06ff])|متر)/.test(s)) return Math.round(v);
  return Math.round(v * 1000);
}
/** The text a distance is saved as: kilometres always, so every version of Orpit reads the same figure. */
export const distSaved = (m: number | null): string | null => (m && m > 0 ? `${round(m / 1000, 2)} km` : null);

/** Minutes and seconds for one kilometre or mile. */
export function paceText(metres: number, secs: number, unit: 'km' | 'mi'): string | null {
  if (!(metres > 0) || !(secs > 0)) return null;
  const per = secs / (metres / (unit === 'mi' ? MILE : 1000));
  return per > 3600 ? null : `${clock(per)} /${distName(unit)}`;
}

// ---- The week: goal and streak --------------------------------------------------------------

/** Different days trained in the week holding `now`. */
export function weekDays(workouts: Pick<Workout, 'ts'>[], now = Date.now()): number[] {
  const from = startOfWeek(now);
  const to = addDays(from, 7);
  return [...new Set(workouts.filter((w) => w.ts >= from && w.ts < to).map((w) => startOfDay(w.ts)))].sort((a, b) => a - b);
}
export const weekCount = (workouts: Pick<Workout, 'ts'>[], now = Date.now()): number => {
  const from = startOfWeek(now);
  const to = addDays(from, 7);
  return workouts.filter((w) => w.ts >= from && w.ts < to).length;
};

/**
 * Weeks in a row that met the goal. A streak of days would punish the rest
 * days training needs, so the week is the unit; the one under way adds to the
 * streak once it's met and never breaks it before it's over.
 */
export function weekStreak(workouts: Pick<Workout, 'ts'>[], goal: number, now = Date.now()): number {
  const count = new Map<number, number>();
  for (const w of workouts) if (w.ts <= now + 86_400_000) count.set(startOfWeek(w.ts), (count.get(startOfWeek(w.ts)) || 0) + 1);
  // A goal of nothing would be met by every week there ever was.
  const need = Math.max(1, goal);
  let week = startOfWeek(now);
  let n = (count.get(week) || 0) >= need ? 1 : 0;
  for (;;) {
    week = addDays(week, -7);
    if ((count.get(week) || 0) < need) return n;
    n++;
  }
}

// ---- Routines ----------------------------------------------------------------------------------

/** Routines worth starting: with exercises in them. The rest are quick presets. */
export const isRoutine = (r: Pick<WTemplate, 'items'>): boolean => !!r.items?.length;

/** Whether a workout was this routine: by what it was started from, or its name when that isn't known. */
export const doneWith = (w: Pick<Workout, 'routineId' | 'name'>, r: Pick<WTemplate, 'id' | 'name'>): boolean => (w.routineId ? w.routineId === r.id : w.name === r.name);
/** The workout a routine was last done as. */
export const lastDone = (r: WTemplate, workouts: Workout[]): Workout | undefined => workouts.filter((w) => doneWith(w, r)).sort((a, b) => b.ts - a.ts)[0];

/**
 * The routine to do next. One planned for today comes first; otherwise it's
 * the one after the last one done, in the order they're listed, within its own
 * plan. Null when there are no routines.
 */
export function nextRoutine(s: Pick<AppState, 'wTemplates' | 'workouts'>, now = Date.now()): { routine: WTemplate; planned: boolean } | null {
  const all = s.wTemplates.filter(isRoutine);
  if (!all.length) return null;
  const today = startOfDay(now);
  const doneToday = (r: WTemplate) => (lastDone(r, s.workouts)?.ts ?? 0) >= today;
  const dow = new Date(now).getDay();
  const planned = all.find((r) => r.days?.[dow] === '1' && !doneToday(r));
  if (planned) return { routine: planned, planned: true };
  // Next in turn: from the routine done most recently.
  let last: WTemplate | null = null;
  let at = 0;
  for (const r of all) {
    const ts = lastDone(r, s.workouts)?.ts ?? 0;
    if (ts > at) (last = r), (at = ts);
  }
  if (!last) return { routine: all[0], planned: false };
  // One on its own would only ever be followed by itself.
  const plan = all.filter((r) => (r.plan || '') === (last!.plan || ''));
  const turn = plan.length > 1 ? plan : all;
  return { routine: turn[(turn.indexOf(last) + 1) % turn.length], planned: false };
}

/** How long a routine takes: the time it was last done in, else its sets and rests. */
export function routineMinutes(r: WTemplate, workouts: Workout[], rest: number): number {
  // The middle of the last few times, so one cut short doesn't promise two minutes.
  const took = workouts.filter((w) => doneWith(w, r) && w.dur > 0).sort((a, b) => b.ts - a.ts).slice(0, 5).map((w) => w.dur).sort((a, b) => a - b);
  if (took.length) return took[Math.floor(took.length / 2)];
  if (!isRoutine(r)) return r.dur;
  const secs = r.items!.reduce((a, i) => a + i.sets.reduce((b, s) => b + (s.s || 40) + (i.rest ?? rest), 0), 0);
  return Math.max(5, Math.round(secs / 60 / 5) * 5);
}

// ---- Body ------------------------------------------------------------------------------------------

export const MEASURES: BodyMeasure[] = ['weight', 'fat', 'neck', 'shoulders', 'chest', 'waist', 'hips', 'arm', 'thigh', 'calf'];
export const measureName = (m: BodyMeasure): string => {
  switch (m) {
    case 'weight': return t('Body weight');
    case 'fat': return t('Body fat');
    case 'neck': return t('Neck');
    case 'shoulders': return t('Shoulders');
    case 'chest': return t('Chest');
    case 'waist': return t('Waist');
    case 'hips': return t('Hips');
    case 'arm': return t('Upper arm');
    case 'thigh': return t('Thigh');
    case 'calf': return t('Calf');
  }
};
export const measureUnit = (m: BodyMeasure, unit: 'kg' | 'lb'): string => (m === 'weight' ? unitName(unit) : m === 'fat' ? '%' : unit === 'lb' ? t('in') : t('cm'));
export const measureShown = (m: BodyMeasure, v: number, unit: 'kg' | 'lb'): number => (m === 'weight' ? round(fromKg(v, unit), 1) : m === 'fat' ? round(v, 1) : fromCm(v, unit));
export const measureKept = (m: BodyMeasure, v: number, unit: 'kg' | 'lb'): number => (m === 'weight' ? toKg(v, unit) : m === 'fat' ? round(v, 1) : toCm(v, unit));
export const measureText = (m: BodyMeasure, v: number, unit: 'kg' | 'lb'): string => (m === 'fat' ? `${plain(v, 1)}%` : `${plain(measureShown(m, v, unit), 1)} ${measureUnit(m, unit)}`);
