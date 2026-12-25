import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import type { HealthSample, Workout as HcWorkout, SleepStage, HealthPlugin } from '@capgo/capacitor-health';
import { api } from '../api';
import { dayKey } from './format';
import { isIOS } from './platform';
import { cleanStages, isNap } from './nights';
import type { AppState, NightStages } from '../types';

// Steps, sleep and workouts from Health Connect (Android) or Apple Health (iOS).
//
// Samsung Health, Google Fit, Fitbit, Garmin and the rest save steps, sleep
// and exercise to Health Connect on the phone. With the person's permission
// Orpit reads them from there: steps a day (lib/steps.ts), and nights and
// workouts saved as its own entries, so nothing gets logged twice. Orpit only
// reads: it never writes to Health Connect.
//
// Each entry keeps its Health Connect id, so syncing the same week again adds
// nothing (the server checks), a workout already logged by hand wins, a
// measured night takes a typed one's place (server/src/sleep.ts), and one the
// person deletes stays deleted.
//
// The same plugin (@capgo/capacitor-health) reads HealthKit on an iPhone,
// with one difference that matters: HealthKit has no sleep sessions, only
// the stages a watch wrote (in bed, core, deep, REM, awake), so on iOS the
// night is put together from them (nightsFromStages).

const D = 86_400_000;

export interface ImportNight {
  extId: string;
  source: string;
  hours: number;
  quality: number;
  bedH: number;
  wakeH: number;
  ts: number;
  nap: boolean;
  /** Whether `hours` was measured asleep, rather than the time in bed. */
  asleep: boolean;
  stages: NightStages | null;
}
export interface ImportWorkout {
  extId: string;
  source: string;
  name: string;
  catId: string | null;
  dur: number;
  dist: string | null;
  kcal: number | null;
  ts: number;
}

/** Where the phone's health data lives: what to call it when no app is named. */
export const healthHub = (): string => (isIOS() ? 'Apple Health' : 'Health Connect');

/** The app that wrote a record, by name rather than package. */
export function sourceLabel(pkg?: string | null): string {
  const p = (pkg || '').toLowerCase();
  if (p.includes('fitbit')) return 'Fitbit';
  if (p.includes('com.google.android.apps.fitness')) return 'Google Fit';
  if (p.includes('shealth') || p.includes('samsung')) return 'Samsung Health';
  if (p.includes('garmin')) return 'Garmin';
  if (p.includes('strava')) return 'Strava';
  if (p.includes('huawei')) return 'Huawei Health';
  if (p.includes('xiaomi') || p.includes('mi.health') || p.includes('mifit')) return 'Mi Fitness';
  if (p.includes('oura')) return 'Oura';
  if (p.includes('whoop')) return 'Whoop';
  // HealthKit names the device: "Youssef’s Apple Watch".
  if (p.includes('apple watch')) return 'Apple Watch';
  return healthHub();
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ASLEEP = ['asleep', 'light', 'deep', 'rem'];
const minutesIn = (stages: SleepStage[], kinds: string[]) => stages.filter((s) => kinds.includes(s.stage)).reduce((a, s) => a + (s.durationMinutes || 0), 0);

/**
 * Health Connect has no quality score, and Orpit's nights carry one, so it's
 * estimated from what the tracker measured: enough sleep (7–9 hours), how
 * little of the night was spent awake, and how much was deep or REM sleep.
 * Without stages, length alone sets it, and modestly. Editing the night
 * replaces it.
 */
export function estimateQuality(asleepMin: number, stages: SleepStage[] = []): number {
  const h = asleepMin / 60;
  const length = h >= 7 && h <= 9 ? 1 : h < 7 ? clamp((h - 4) / 3, 0, 1) : clamp(1 - (h - 9) / 3, 0.6, 1);
  const awake = minutesIn(stages, ['awake']);
  const asleep = minutesIn(stages, ASLEEP);
  const restorative = minutesIn(stages, ['deep', 'rem']);
  if (!asleep) return clamp(Math.round(3 + 6 * length), 1, 10);
  const efficiency = clamp((asleep / (asleep + awake) - 0.75) / 0.2, 0, 1);
  // Trackers that only say "asleep" give no deep/REM split: lean on the rest.
  const depth = restorative ? clamp(restorative / asleep / 0.4, 0, 1) : length;
  return clamp(Math.round(1 + 9 * (0.45 * length + 0.3 * efficiency + 0.25 * depth)), 1, 10);
}

const hourOf = (ms: number) => {
  const d = new Date(ms);
  return d.getHours() + d.getMinutes() / 60;
};

const LETTER: Record<string, 'd' | 'r' | 'l' | 'a'> = { deep: 'd', rem: 'r', light: 'l', asleep: 'l', awake: 'a' };

/**
 * A night's stages as Orpit keeps them: the minutes of each, how often they
 * woke, and the order it all came in, from `start`. Null when the tracker
 * only knows asleep from awake: that isn't a night in stages.
 */
export function stagesOf(stages: SleepStage[], start: number): NightStages | null {
  if (!stages.some((s) => s.stage === 'deep' || s.stage === 'rem')) return null;
  const segs: [number, number, 'd' | 'r' | 'l' | 'a'][] = [];
  const list = stages
    .map((s) => ({ kind: LETTER[s.stage], at: Math.round((Date.parse(s.startDate) - start) / 60_000), min: s.durationMinutes || 0 }))
    .filter((s) => s.kind && s.min > 0 && Number.isFinite(s.at))
    .sort((a, b) => a.at - b.at);
  for (const s of list) {
    const last = segs[segs.length - 1];
    // Watches cut one stretch into many: joined back up, it's one block.
    if (last && last[2] === s.kind && s.at - (last[0] + last[1]) <= 1) last[1] = Math.max(last[1], s.at + Math.round(s.min) - last[0]);
    else segs.push([Math.max(0, s.at), Math.max(1, Math.round(s.min)), s.kind]);
  }
  return cleanStages({
    deep: minutesIn(stages, ['deep']),
    rem: minutesIn(stages, ['rem']),
    light: minutesIn(stages, ['light', 'asleep']),
    awake: minutesIn(stages, ['awake']),
    // Woken up, rather than turning over: five minutes or more, and not the
    // minutes before falling asleep or before getting up.
    wakes: segs.filter((g, i) => g[2] === 'a' && g[1] >= 5 && i > 0 && i < segs.length - 1).length,
    segs,
  });
}

/** The least worth keeping, in minutes asleep: a short stretch at night is part of a broken one, not a night. */
const LEAST = { nap: 20, night: 180 };

/**
 * A Health Connect sleep session as an Orpit night, or as a nap when it's a
 * short one in the daytime.
 */
export function nightFrom(s: HealthSample): ImportNight | null {
  if (!s.platformId) return null;
  const start = Date.parse(s.startDate);
  const end = Date.parse(s.endDate);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const stages = s.stages || [];
  const staged = minutesIn(stages, ASLEEP);
  const asleepMin = staged || (end - start) / 60_000;
  const bedH = hourOf(start);
  const nap = isNap({ hours: asleepMin / 60, bedH });
  if (asleepMin < (nap ? LEAST.nap : LEAST.night)) return null;
  return {
    extId: `hc:${s.platformId}`,
    source: sourceLabel(s.sourceName || s.sourceId),
    hours: Math.round((asleepMin / 60) * 100) / 100,
    quality: estimateQuality(asleepMin, stages),
    bedH,
    wakeH: hourOf(end),
    ts: end,
    nap,
    // A session without stages is still a tracker saying "asleep from here to there".
    asleep: true,
    stages: stagesOf(stages, start),
  };
}

/** Stages further apart than this belong to different sleeps. */
const NIGHT_GAP = 2 * 3_600_000;
/** Unless both are at night: up for this long and back to bed is one night, with a gap in it. */
const BROKEN_GAP = 4 * 3_600_000;

/**
 * HealthKit's sleep, as Orpit nights. Each sample is one stretch of one
 * stage, so they're grouped by the app that wrote them and by time (a gap of
 * two hours starts another, or four in the middle of the night), and each
 * group becomes a night or a nap: asleep time from the asleep stages, bedtime
 * and waking from the first and last stretch. Only "in bed" (an iPhone's
 * bedtime alone) is time in bed, and says so (`asleep`).
 *
 * HealthKit has no id for a night, so it's named by the app and the morning
 * it ended: syncing the same week again finds the same name, and the server
 * adds nothing twice. Between two apps it keeps the first it gets, except
 * that a measured night takes the place of time in bed.
 *
 * A night that just ended waits a few minutes for the watch to finish writing
 * it (one that grows later is followed), and an in-bed-only night is left out
 * when a staged night overlaps it, or, for a few hours, when this person's
 * watch (or any app) has stages for other nights and may still send this one's.
 */
const SETTLE = 10 * 60_000;
const WAIT_FOR_STAGES = 3 * 3_600_000;

export function nightsFromStages(samples: HealthSample[], now = Date.now()): ImportNight[] {
  const by = new Map<string, { start: number; end: number; stage: SleepStage['stage'] }[]>();
  for (const s of samples) {
    const start = Date.parse(s.startDate);
    const end = Date.parse(s.endDate);
    const stage = s.sleepState ?? s.stages?.[0]?.stage;
    if (!stage || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const src = s.sourceName || s.sourceId || '';
    by.set(src, [...(by.get(src) ?? []), { start, end, stage }]);
  }
  const all: { src: string; g: { start: number; end: number; stage: SleepStage['stage'] }[]; start: number; end: number; staged: boolean }[] = [];
  for (const [src, list] of by) {
    list.sort((a, b) => a.start - b.start);
    const groups: (typeof list)[] = [];
    let last = -Infinity;
    for (const x of list) {
      const late = (ms: number) => { const h = new Date(ms).getHours(); return h >= 20 || h < 9; };
      const gap = x.start - last;
      if (gap > NIGHT_GAP && !(gap <= BROKEN_GAP && late(last) && late(x.start))) groups.push([]);
      // Up in the middle of the night, by a watch that stopped writing: awake.
      else if (gap > NIGHT_GAP) groups[groups.length - 1].push({ start: last, end: x.start, stage: 'awake' });
      groups[groups.length - 1].push(x);
      last = Math.max(last, x.end);
    }
    for (const g of groups) all.push({ src, g, start: g[0].start, end: Math.max(...g.map((x) => x.end)), staged: g.some((x) => x.stage !== 'inBed') });
  }
  const stagedNights = all.filter((n) => n.staged);
  const out: ImportNight[] = [];
  for (const { src, g, start, end, staged } of all) {
    if (now - end < SETTLE) continue;
    if (!staged && stagedNights.length && (now - end < WAIT_FOR_STAGES || stagedNights.some((n) => n.start < end && n.end > start))) continue;
    const stages: SleepStage[] = g
      .filter((x) => x.stage !== 'inBed')
      .map((x) => ({ stage: x.stage, startDate: new Date(x.start).toISOString(), endDate: new Date(x.end).toISOString(), durationMinutes: (x.end - x.start) / 60_000 }));
    const measured = minutesIn(stages, ASLEEP);
    const asleepMin = measured || (end - start) / 60_000;
    const bedH = hourOf(start);
    const nap = isNap({ hours: asleepMin / 60, bedH });
    // Lying down for an hour in the afternoon isn't a nap until something says asleep.
    if (asleepMin < (nap ? LEAST.nap : LEAST.night) || (nap && !measured)) continue;
    const id = `hk:${src}:${dayKey(end)}${nap ? `:nap${Math.floor(bedH)}` : ''}`;
    if (out.some((x) => x.extId === id)) continue;
    out.push({
      extId: id,
      source: sourceLabel(src),
      hours: Math.round((asleepMin / 60) * 100) / 100,
      quality: estimateQuality(asleepMin, stages),
      bedH,
      wakeH: hourOf(end),
      ts: end,
      nap,
      asleep: measured > 0,
      stages: stagesOf(stages, start),
    });
  }
  return out;
}

// What each kind of exercise is called in Orpit, and words that find the
// person's own category for it ("Run", "Cycling", "Football"…).
const KINDS: { types: string[]; name: string; keys: string[] }[] = [
  { types: ['running', 'runningTreadmill', 'trackAndField'], name: 'Run', keys: ['run', 'jog'] },
  { types: ['walking'], name: 'Walk', keys: ['walk'] },
  { types: ['hiking'], name: 'Hike', keys: ['hike', 'hiking', 'walk'] },
  { types: ['cycling', 'bikingStationary', 'handCycling'], name: 'Cycling', keys: ['cycl', 'bike', 'ride', 'spin'] },
  { types: ['swimming', 'swimmingPool', 'swimmingOpenWater'], name: 'Swim', keys: ['swim'] },
  {
    types: ['strengthTraining', 'traditionalStrengthTraining', 'functionalStrengthTraining', 'weightlifting', 'calisthenics', 'coreTraining', 'benchPress', 'deadlift', 'latPullDown', 'barbellShoulderPress', 'lunge', 'plank'],
    name: 'Strength training',
    keys: ['strength', 'weight', 'lift', 'gym'],
  },
  { types: ['highIntensityIntervalTraining', 'crossTraining', 'bootCamp', 'mixedCardio', 'exerciseClass', 'burpee', 'jumpingJack'], name: 'HIIT', keys: ['hiit', 'circuit', 'cross'] },
  { types: ['yoga'], name: 'Yoga', keys: ['yoga'] },
  { types: ['pilates'], name: 'Pilates', keys: ['pilates'] },
  { types: ['stretching', 'flexibility', 'cooldown'], name: 'Stretching', keys: ['stretch', 'mobility'] },
  { types: ['elliptical'], name: 'Elliptical', keys: ['elliptical', 'cardio'] },
  { types: ['rowing', 'rowingMachine'], name: 'Rowing', keys: ['row'] },
  { types: ['soccer', 'americanFootball', 'australianFootball'], name: 'Football', keys: ['football', 'soccer', 'five'] },
  { types: ['basketball'], name: 'Basketball', keys: ['basket'] },
  { types: ['tennis', 'tableTennis', 'squash', 'badminton', 'racquetball', 'pickleball'], name: 'Racket sports', keys: ['tennis', 'squash', 'padel', 'badminton', 'racket'] },
  { types: ['boxing', 'kickboxing', 'martialArts', 'wrestling'], name: 'Boxing', keys: ['box', 'martial', 'fight', 'mma'] },
  { types: ['dance', 'cardioDance', 'socialDance', 'dancing'], name: 'Dance', keys: ['dance'] },
  { types: ['stairClimbing', 'stairClimbingMachine', 'stairs', 'stepTraining'], name: 'Stairs', keys: ['stair', 'step'] },
];

/** Every name an import can carry, for the Arabic dictionary. */
export const IMPORT_NAMES = [...KINDS.map((k) => k.name), 'Workout'];

/** A Health Connect (or HealthKit) exercise session as an Orpit workout. */
export function workoutFrom(w: HcWorkout, cats: { id: string; name: string }[], prefix = 'hc'): ImportWorkout | null {
  if (!w.platformId) return null;
  const start = Date.parse(w.startDate);
  const dur = Math.round((w.duration || 0) / 60);
  if (!Number.isFinite(start) || dur < 5) return null;
  const kind = KINDS.find((k) => k.types.includes(w.workoutType));
  const cat = kind ? cats.find((c) => kind.keys.some((key) => c.name.toLowerCase().includes(key))) : undefined;
  return {
    extId: `${prefix}:${w.platformId}`,
    source: sourceLabel(w.sourceName || w.sourceId),
    name: kind?.name ?? 'Workout',
    catId: cat?.id ?? null,
    dur,
    dist: w.totalDistance && w.totalDistance >= 100 ? `${(w.totalDistance / 1000).toFixed(1)} km` : null,
    kcal: w.totalEnergyBurned && w.totalEnergyBurned > 0 ? Math.round(w.totalEnergyBurned) : null,
    ts: start,
  };
}

/**
 * When two apps saved the same session (Fitbit and Google Fit both have the
 * run), the server keeps the first and skips the overlap, so Fitbit goes first.
 */
const rank = (s: string) => (s === 'Fitbit' ? 0 : s === 'Health Connect' || s === 'Apple Health' ? 2 : 1);
export const bySource = <T extends { source: string; ts: number }>(a: T, b: T) => rank(a.source) - rank(b.source) || a.ts - b.ts;

// ---------------------------------------------------------------------------
// This phone's setting, and the plugin.

const KEY = 'orbit_health';
const CHANGED = 'orbit-health';
/** What a sync reads, counted up when it learns something: 2 is naps and stages. */
const READS = 2;
export interface HealthPrefs {
  on: boolean;
  lastSync: number | null;
  /** The READS of the last sync; from before it was kept, none. */
  reads?: number;
}
export function healthPrefs(): HealthPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v.on === 'boolean') return { on: v.on, lastSync: typeof v.lastSync === 'number' ? v.lastSync : null, ...(typeof v.reads === 'number' ? { reads: v.reads } : {}) };
  } catch {
    /* fall through */
  }
  return { on: false, lastSync: null };
}
export function setHealthPrefs(p: HealthPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* off until next time, which is safe */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}
/** Whether it's connected, kept current on screen. */
export function useHealthOn(): boolean {
  const [on, setOn] = useState(() => healthPrefs().on);
  useEffect(() => {
    const read = () => setOn(healthPrefs().on);
    window.addEventListener(CHANGED, read);
    return () => window.removeEventListener(CHANGED, read);
  }, []);
  return on;
}

// The plugin object is a Proxy that answers any property, `then` included, so
// it's never handed straight out of an async function (see LN() in notify.ts).
async function plugin(): Promise<{ h: HealthPlugin }> {
  const m = await import('@capgo/capacitor-health');
  return { h: m.Health };
}

export const healthSupported = (): boolean => Capacitor.isNativePlatform() && ['android', 'ios'].includes(Capacitor.getPlatform());

/** Whether Health Connect is on this phone and ready. */
export async function healthAvailable(): Promise<{ ok: boolean; reason?: string }> {
  if (!healthSupported()) return { ok: false };
  try {
    const { h } = await plugin();
    const r = await h.isAvailable();
    return { ok: r.available, reason: r.reason };
  } catch {
    return { ok: false };
  }
}

const READ = ['steps', 'sleep', 'workouts', 'distance', 'calories', 'totalCalories'] as const;

export interface HealthGrant {
  steps: boolean;
  sleep: boolean;
  workouts: boolean;
}
const grantOf = (ok: string[]): HealthGrant => ({ steps: ok.includes('steps'), sleep: ok.includes('sleep'), workouts: ok.includes('workouts') });

/**
 * Ask Health Connect for permission. Returns what was allowed. Someone who
 * connected before steps were read is asked only for what's new: Health
 * Connect leaves out what's already allowed.
 */
export async function connectHealth(): Promise<HealthGrant> {
  const { h } = await plugin();
  const r = await h.requestAuthorization({ read: [...READ] });
  return grantOf(r.readAuthorized);
}

export async function healthGranted(): Promise<HealthGrant> {
  try {
    const { h } = await plugin();
    const r = await h.checkAuthorization({ read: [...READ] });
    return grantOf(r.readAuthorized);
  } catch {
    return { steps: false, sleep: false, workouts: false };
  }
}

/** Steps a day from `start` to now, as Health Connect totals them (apps merged). */
export async function readDailySteps(start: number, now: number): Promise<{ day: number; count: number }[]> {
  const { h } = await plugin();
  const r = await h.queryAggregated({ dataType: 'steps', startDate: new Date(start).toISOString(), endDate: new Date(now).toISOString(), bucket: 'day', aggregation: 'sum' });
  return r.samples.map((s) => ({ day: Date.parse(s.startDate), count: Math.max(0, Math.round(s.values?.sum ?? s.value ?? 0)) })).filter((s) => Number.isFinite(s.day));
}

/** Which app counted most of today's steps ("Samsung Health"), when it can tell. */
export async function mainStepSource(start: number, now: number): Promise<string | null> {
  try {
    const { h } = await plugin();
    const r = await h.readSamples({ dataType: 'steps', startDate: new Date(start).toISOString(), endDate: new Date(now).toISOString(), limit: 500 });
    const by = new Map<string, number>();
    for (const s of r.samples) {
      const name = sourceLabel(s.sourceName || s.sourceId);
      by.set(name, (by.get(name) || 0) + (s.value || 0));
    }
    let best: string | null = null;
    for (const [name, n] of by) if (!best || n > by.get(best)!) best = name;
    return best;
  } catch {
    return null;
  }
}

export async function openHealthSettings(): Promise<void> {
  // iOS has no screen to send an app to: the Health app is where its
  // permissions are (your picture › Apps › Orpit).
  if (isIOS()) {
    window.open('x-apple-health://', '_system');
    return;
  }
  try {
    const { h } = await plugin();
    await h.openHealthConnectSettings();
  } catch {
    // Not installed: its Play Store page is where to get it.
    window.open('https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata', '_system');
  }
}

/** Synced recently enough that opening the app again needn't. */
export const syncDue = (now: number = Date.now(), p: HealthPrefs = healthPrefs()): boolean =>
  p.on && (!p.lastSync || now - p.lastSync > 15 * 60_000);

/**
 * Read what's new and save it. The first sync reaches back 30 days (as far as
 * Health Connect lets a newly connected app see); later ones go back three
 * days before the last, because trackers often save a night or a workout
 * hours after it ends. The first one after Orpit learned to read more goes
 * back 30 days again, for what the nights already here were missing.
 */
export async function syncHealth(state: AppState, now: number = Date.now()): Promise<{ state: AppState; nights: number; workouts: number } | null> {
  const p = healthPrefs();
  if (!p.on || !healthSupported()) return null;
  const since = p.lastSync && (p.reads ?? 1) >= READS ? Math.max(now - 30 * D, p.lastSync - 3 * D) : now - 30 * D;
  const range = { startDate: new Date(since).toISOString(), endDate: new Date(now).toISOString() };
  const { h } = await plugin();
  const ios = isIOS();
  const [sleep, exercise] = await Promise.all([
    // A watch writes a few dozen stages a night, so iOS reads many more samples.
    h.readSamples({ dataType: 'sleep', ...range, limit: ios ? 6000 : 400 }).catch(() => ({ samples: [] as HealthSample[] })),
    h.queryWorkouts({ ...range, limit: 400 }).catch(() => ({ workouts: [] as HcWorkout[] })),
  ]);
  const nights = (ios ? nightsFromStages(sleep.samples, now) : sleep.samples.map(nightFrom).filter((x): x is ImportNight => !!x)).sort(bySource);
  const workouts = exercise.workouts
    .map((w) => workoutFrom(w, state.wCats, ios ? 'hk' : 'hc'))
    .filter((x): x is ImportWorkout => !!x)
    .sort(bySource);
  const r = await api.healthImport({ nights, workouts });
  setHealthPrefs({ ...healthPrefs(), lastSync: now, reads: READS });
  const { imported, ...rest } = r;
  return { state: rest as AppState, nights: imported?.nights ?? 0, workouts: imported?.workouts ?? 0 };
}
