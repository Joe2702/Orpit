import type { AppState, Night, NightStages, SleepPrefs } from '../types';
import { dayKey, hm, minutes } from './format';
import { addDays, startOfDay } from './period';
import { t } from '../i18n';

// What Orpit knows about a night's sleep: which entries are nights and which
// are naps, what's usual for this person, what they aim for, and how a night
// went against it. Every screen, the widgets, the reminders and the website
// ask here, so a goal or an average means the same thing everywhere. The
// server keeps the same rules for what it decides alone (server/src/sleep.ts).

const HOUR = 3_600_000;

// ---- Goal and schedule ----

export const SLEEP_DEFAULTS: SleepPrefs = { goal: 8, bed: null, lead: 30, morning: false };
export const LEADS = [15, 30, 45, 60];

/** What was sent as someone's sleep settings, kept in range; null when it isn't settings at all. */
export function cleanSleep(v: unknown): SleepPrefs | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Partial<Record<keyof SleepPrefs, unknown>>;
  const goal = Number(x.goal);
  const bed = x.bed == null ? NaN : Number(x.bed);
  return {
    goal: Number.isFinite(goal) && goal >= 4 && goal <= 12 ? Math.round(goal * 4) / 4 : SLEEP_DEFAULTS.goal,
    bed: Number.isFinite(bed) && bed >= 0 && bed < 24 ? Math.round(bed * 12) / 12 % 24 : null,
    lead: LEADS.includes(Number(x.lead)) ? Number(x.lead) : SLEEP_DEFAULTS.lead,
    morning: x.morning === true,
  };
}

type WithProfile = { profile: Pick<AppState['profile'], 'sleep'> };
export const sleepPrefs = (s: WithProfile): SleepPrefs => cleanSleep(s.profile.sleep) ?? SLEEP_DEFAULTS;
export const sleepGoal = (s: WithProfile): number => sleepPrefs(s).goal;

/** A night long enough for the goal, to the minute as it's shown. */
export const metGoal = (hours: number, goal: number): boolean => Math.round(hours * 60) >= Math.round(goal * 60);

// ---- Nights and naps ----

type Timed = Pick<Night, 'hours' | 'bedH'> & { nap?: boolean | null };

/**
 * A nap: said so, or a short sleep begun in the daytime. It's listed and
 * counted on its own, never in a night's averages: an hour on Friday
 * afternoon used to turn a week of 7h 30m into 6h 34m.
 */
export function isNap(n: Timed): boolean {
  if (typeof n.nap === 'boolean') return n.nap;
  return n.hours < 4 && n.bedH != null && n.bedH >= 9 && n.bedH < 20;
}
export const nightsOnly = <T extends Timed>(list: T[]): T[] => list.filter((n) => !isNap(n));

/** Whether `hours` is sleep a device measured, rather than the time between going to bed and getting up. */
export const isMeasured = (n: Pick<Night, 'asleep' | 'source'>): boolean => n.asleep ?? !!n.source;

/** Where a night came from, as people say it: the app that wrote it, or a phone that noticed by itself (SleepWatch.kt saves "Phone"). */
export const sourceName = (source: string): string => (source === 'Phone' ? t('your phone') : source);

/** Hours from bedtime to waking, once round the clock; null without both. */
export function spanOf(bedH: number | null, wakeH: number | null): number | null {
  if (bedH == null || wakeH == null) return null;
  return (((wakeH - bedH) % 24) + 24) % 24;
}

/**
 * The sleep already logged that one waking up at `ts` would be: the nearest
 * ending within four hours of it (the server's rule, POST /api/nights). A nap
 * is only the same as another nap, and only when they end within the hour:
 * someone can doze twice in an afternoon.
 */
export function sameNight<T extends Timed & { ts: number }>(nights: T[], ts: number, nap = false): T | undefined {
  const within = (nap ? 1 : 4) * HOUR;
  return nights
    .filter((n) => isNap(n) === nap && Math.abs(n.ts - ts) <= within)
    .sort((a, b) => Math.abs(a.ts - ts) - Math.abs(b.ts - ts))[0];
}

/**
 * Last night: the sleep that ended today. If there's more than one, one that
 * ended in the morning is the night, then the longest. A nap never is.
 */
export function lastNight(s: Pick<AppState, 'nights'>, now: number = Date.now()): Night | null {
  const today = dayKey(now);
  const morning = (n: Night) => (new Date(n.ts).getHours() < 12 ? 1 : 0);
  return nightsOnly(s.nights).filter((n) => dayKey(n.ts) === today).sort((a, b) => morning(b) - morning(a) || b.hours - a.hours || b.ts - a.ts)[0] || null;
}

/** The night that ended on the day starting at `day`: the longest, should there be two. */
export const nightOn = (nights: Night[], day: number): Night | undefined =>
  nightsOnly(nights).filter((n) => startOfDay(n.ts) === day).sort((a, b) => b.hours - a.hours)[0];

// ---- The clock ----

const wrap = (h: number) => (h % 24 < 0 ? (h % 24) + 24 : h % 24);
const to5 = (h: number) => wrap(Math.round(h * 12) / 12);
/** From one time of day to another the short way round, in hours: 23:30 to 0:15 is 0.75. */
export const clockDiff = (from: number, to: number): number => {
  const d = wrap(to - from);
  return d > 12 ? d - 24 : d;
};

/**
 * The middle of some times of day. Times go round, so they're measured from
 * where most of them are (23:30 and 0:30 meet at midnight, not noon), and the
 * middle one is taken rather than the average: one night out doesn't move it.
 */
export function middleTime(hours: number[]): number | null {
  if (!hours.length) return null;
  const angle = (h: number) => (h / 24) * 2 * Math.PI;
  const around = wrap((Math.atan2(hours.reduce((a, h) => a + Math.sin(angle(h)), 0), hours.reduce((a, h) => a + Math.cos(angle(h)), 0)) / (2 * Math.PI)) * 24);
  const off = hours.map((h) => clockDiff(around, h)).sort((a, b) => a - b);
  const mid = off.length % 2 ? off[(off.length - 1) / 2] : (off[off.length / 2 - 1] + off[off.length / 2]) / 2;
  return wrap(around + mid);
}

/** When someone waking at `wakeH` on a day got up. */
export function wakeTs(day: string, wakeH: number): number {
  const [y, m, d] = day.split('-').map(Number);
  const min = Math.round(wakeH * 60);
  return new Date(y, m - 1, d, Math.floor(min / 60), min % 60).getTime();
}

export const hourOfDay = (ts: number): number => {
  const d = new Date(ts);
  return d.getHours() + d.getMinutes() / 60;
};

// ---- What's usual ----

export interface Usual {
  bed: number;
  wake: number;
  /** Hours a night, on average. */
  hours: number;
  /** Minutes their bedtime is usually off `bed`. */
  varies: number;
  count: number;
}

export const USUAL_NIGHTS = 14;
/** Fewer nights than this say nothing about what's usual. */
export const ENOUGH = 3;
/** A bedtime that moves by less than this many minutes is a steady one. */
export const STEADY = 45;

/** What's usual lately: the last 14 nights before `before`, whichever week is on screen. */
export function usualTimes(nights: Night[], before: number = Infinity): Usual | null {
  const last = nightsOnly(nights)
    .filter((n) => n.ts < before && n.bedH != null && n.wakeH != null)
    .sort((a, b) => b.ts - a.ts)
    .slice(0, USUAL_NIGHTS);
  if (last.length < ENOUGH) return null;
  const bed = middleTime(last.map((n) => n.bedH!))!;
  const wake = middleTime(last.map((n) => n.wakeH!))!;
  return {
    // To the five minutes: nobody's usual bedtime is 11:53.
    bed: to5(bed),
    wake: to5(wake),
    hours: last.reduce((a, n) => a + n.hours, 0) / last.length,
    varies: (last.reduce((a, n) => a + Math.abs(clockDiff(bed, n.bedH!)), 0) / last.length) * 60,
    count: last.length,
  };
}

/** The bedtime they're going by: the one they chose, else their usual one. */
export function bedtimeOf(s: Pick<AppState, 'nights'> & WithProfile, before?: number): number | null {
  return sleepPrefs(s).bed ?? usualTimes(s.nights, before)?.bed ?? null;
}

/** Minutes more (or, below zero, less) than usual for them; null until there's a usual. */
export function vsUsual(s: Pick<AppState, 'nights'>, n: Night): number | null {
  const u = usualTimes(s.nights.filter((x) => x.id !== n.id), n.ts);
  return u ? Math.round((n.hours - u.hours) * 60) : null;
}

/** How far behind (or ahead of) the goal the last seven mornings add up to, in hours. Null under four nights. */
export function sleepDebt(s: Pick<AppState, 'nights'> & WithProfile, now: number = Date.now()): { hours: number; nights: number } | null {
  const today = startOfDay(now);
  const from = addDays(today, -6);
  const to = addDays(today, 1);
  const recent = nightsOnly(s.nights).filter((n) => n.ts >= from && n.ts < to);
  if (recent.length < 4) return null;
  return { hours: recent.length * sleepGoal(s) - recent.reduce((a, n) => a + n.hours, 0), nights: recent.length };
}

// ---- How it felt ----

export type Feel = 'bad' | 'ok' | 'good';
export const FEELS: Feel[] = ['bad', 'ok', 'good'];
/** The face's name, as it's read out and exported. */
export const feelName = (f: Feel): string => (f === 'bad' ? t('Bad') : f === 'ok' ? t('OK') : t('Good'));
/** What each face is kept as, on the 1 to 10 scale older versions of the app read. */
export const FEEL_QUALITY: Record<Feel, number> = { bad: 3, ok: 6, good: 9 };

/** How they said it felt; null when they didn't (a quality Orpit estimated isn't theirs). */
export function feelOf(n: Pick<Night, 'quality' | 'rated' | 'source'>): Feel | null {
  if (!(n.rated ?? !n.source) || !(n.quality > 0)) return null;
  return n.quality <= 4 ? 'bad' : n.quality <= 7 ? 'ok' : 'good';
}

// ---- The score ----

export interface ScorePart {
  got: number;
  of: number;
}
export interface SleepScore {
  /** 0 to 100. */
  total: number;
  /** Time asleep against the goal. */
  length: ScorePart;
  /** How close to bedtime; null before there's a bedtime to go by. */
  bedtime: (ScorePart & { off: number }) | null;
  /** Time awake in the night; null when nothing measured it. */
  rest: (ScorePart & { awake: number; wakes: number }) | null;
}

const ramp = (v: number, zero: number, full: number) => Math.min(1, Math.max(0, (v - zero) / (full - zero)));

/**
 * A night out of 100, in the three parts Apple's own score uses: 50 for how
 * long, 30 for going to bed on time, 20 for how little of it was spent awake.
 * A part nobody measured isn't held against the night: the rest make up the
 * 100, and the page says which part is missing.
 */
export function scoreOf(n: Pick<Night, 'hours' | 'bedH' | 'stages'>, goal: number, bed: number | null): SleepScore {
  const length: ScorePart = { got: Math.round(50 * ramp(Math.round(n.hours * 60), goal * 60 * 0.4, goal * 60)), of: 50 };
  const off = bed != null && n.bedH != null ? Math.round(clockDiff(bed, n.bedH) * 60) : null;
  const bedtime = off == null ? null : { got: Math.round(30 * ramp(Math.abs(off), 120, 15)), of: 30, off };
  const st = n.stages;
  // Only sleep split into stages says when they were awake.
  const rest = st && st.deep + st.rem + st.light > 0 ? { got: Math.round(20 * ramp(st.awake, 75, 10)), of: 20, awake: Math.round(st.awake), wakes: st.wakes } : null;
  const parts = [length, bedtime, rest].filter((x): x is NonNullable<typeof x> => !!x);
  const total = Math.round((100 * parts.reduce((a, x) => a + x.got, 0)) / parts.reduce((a, x) => a + x.of, 0));
  return { total, length, bedtime, rest };
}

/** The score of one of their nights, against their goal and the bedtime they had then. Naps have none. */
export function nightScore(s: Pick<AppState, 'nights'> & WithProfile, n: Night): SleepScore | null {
  return isNap(n) ? null : scoreOf(n, sleepGoal(s), sleepPrefs(s).bed ?? usualTimes(s.nights.filter((x) => x.id !== n.id), n.ts)?.bed ?? null);
}

export type ScoreBand = 'great' | 'good' | 'fair' | 'low';
export const scoreBand = (total: number): ScoreBand => (total >= 85 ? 'great' : total >= 70 ? 'good' : total >= 50 ? 'fair' : 'low');
export const bandName = (b: ScoreBand): string => (b === 'great' ? t('Great') : b === 'good' ? t('Good') : b === 'fair' ? t('Fair') : t('Poor'));

// ---- Logging without typing ----

export interface Times {
  bedH: number;
  wakeH: number;
}

/**
 * "11:50 PM to 7:05 AM, right?": last night at the usual times, for one tap,
 * once their usual waking time has passed and nothing is logged yet. Only for
 * someone who has logged lately; after a break, guessing isn't fair.
 */
export function suggestNight(s: Pick<AppState, 'nights'>, now: number = Date.now()): (Times & { hours: number; ts: number }) | null {
  if (lastNight(s, now)) return null;
  const recent = nightsOnly(s.nights).filter((n) => n.ts >= addDays(startOfDay(now), -21));
  const u = usualTimes(recent, now);
  if (!u) return null;
  const bedH = to5(u.bed);
  const wakeH = to5(u.wake);
  const ts = wakeTs(dayKey(now), wakeH);
  if (ts > now || now - ts > 10 * HOUR) return null;
  return { bedH, wakeH, hours: spanOf(bedH, wakeH)!, ts };
}

/**
 * What an empty form starts from: their usual times, else the last night they
 * logged, else 11 PM to 7 AM. Never a waking time that hasn't come yet.
 */
export function startTimes(s: Pick<AppState, 'nights'> & WithProfile, day: string, now: number = Date.now()): Times {
  const u = usualTimes(s.nights, now) ?? nightsOnly(s.nights).filter((n) => n.bedH != null && n.wakeH != null).sort((a, b) => b.ts - a.ts).map((n) => ({ bed: n.bedH!, wake: n.wakeH! }))[0];
  const bedH = to5(u?.bed ?? sleepPrefs(s).bed ?? 23);
  let wakeH = to5(u?.wake ?? 7);
  if (day === dayKey(now) && wakeTs(day, wakeH) > now) wakeH = Math.floor(hourOfDay(now) * 12) / 12;
  return { bedH, wakeH };
}

/** Whether someone waking then would still be asleep: a night is logged once it's over. */
export const notYet = (ts: number, now: number = Date.now()): boolean => ts > now + 60_000;

/**
 * A measured night whose times were changed by hand: the time awake in it
 * stays as measured, so 7h 45m asleep in 8h 10m in bed doesn't turn into
 * 8h 10m asleep for a new note.
 */
export function editedHours(n: Night, bedH: number, wakeH: number): number {
  const now = spanOf(bedH, wakeH)!;
  const before = spanOf(n.bedH, n.wakeH);
  if (!isMeasured(n) || before == null) return now;
  if (Math.abs(clockDiff(n.bedH!, bedH)) < 1 / 60 && Math.abs(clockDiff(n.wakeH!, wakeH)) < 1 / 60) return n.hours;
  return Math.max(0.25, Math.round((now - Math.max(0, before - n.hours)) * 100) / 100);
}

// ---- Reminders and messages ----

/** When the wind-down reminder goes off: `lead` minutes before `bed`, as a time on the clock. */
export function windDownAt(bed: number, lead: number): { hour: number; minute: number } {
  const min = (((Math.round(bed * 60) - lead) % 1440) + 1440) % 1440;
  return { hour: Math.floor(min / 60), minute: min % 60 };
}

/** Whether a device has been bringing their nights in lately: then there's nothing to ask them. */
export const watchedLately = (s: Pick<AppState, 'nights'>, now: number = Date.now()): boolean =>
  nightsOnly(s.nights).some((n) => isMeasured(n) && now - n.ts < 3 * 24 * HOUR);

export interface Ask extends Times {
  hours: number;
  /** When they'd have woken up. */
  ts: number;
  /** When to ask. */
  at: number;
}

/**
 * The mornings to ask "11:50 PM to 7:05 AM, right?": twenty minutes after
 * their usual waking time, for the next week. Written ahead because the app is
 * closed then; opening it writes them again. Not a morning that's logged, and
 * none at all while a watch does it.
 */
export function askMornings(s: Pick<AppState, 'nights'> & WithProfile, now: number = Date.now()): Ask[] {
  if (!sleepPrefs(s).morning || watchedLately(s, now)) return [];
  const u = usualTimes(nightsOnly(s.nights).filter((n) => n.ts >= addDays(startOfDay(now), -21)), now);
  if (!u) return [];
  const hours = spanOf(u.bed, u.wake)!;
  const today = !!lastNight(s, now);
  return Array.from({ length: 7 }, (_, i) => {
    const ts = wakeTs(dayKey(addDays(startOfDay(now), i)), u.wake);
    return { bedH: u.bed, wakeH: u.wake, hours, ts, at: ts + 20 * 60_000 };
  }).filter((x, i) => x.at > now && !(i === 0 && today));
}

/** "7h 12m asleep, 20 min more than usual": a night in one line, for the message when it comes in. */
export function nightLine(s: Pick<AppState, 'nights'>, n: Night): string {
  const time = hm(n.hours);
  const more = vsUsual(s, n);
  if (more == null) return isMeasured(n) ? t('{time} asleep', { time }) : t('{time} in bed', { time });
  if (Math.abs(more) < 5) return t('{time}, about your usual', { time });
  return more > 0 ? t('{time}, {more} more than usual', { time, more: minutes(more) }) : t('{time}, {less} less than usual', { time, less: minutes(-more) });
}

// ---- The form ----

/** A night as the form holds it, on the phone and on the website. */
export interface NightDraft {
  /** The day they woke up. */
  day: string;
  bedH: number;
  wakeH: number;
  nap: boolean;
  feel: Feel | null;
  note: string;
}
/** What saving one sends. */
export type NightBody = Pick<Night, 'hours' | 'quality' | 'bedH' | 'wakeH' | 'note' | 'ts'> & { nap: boolean; asleep: boolean; rated: boolean };

/** What the form shows of a night that's saved. */
export function draftOf(n: Night): NightDraft {
  const wakeH = n.wakeH ?? hourOfDay(n.ts);
  return { day: dayKey(n.ts), bedH: n.bedH ?? wrap(wakeH - n.hours), wakeH, nap: isNap(n), feel: feelOf(n), note: n.note ?? '' };
}

/** What it starts from for one that isn't: their usual night, or the half hour just gone for a nap. */
export function newDraft(s: Pick<AppState, 'nights'> & WithProfile, day: string, nap: boolean, now: number = Date.now()): NightDraft {
  const blank = { day, nap, feel: null, note: '' };
  if (!nap) return { ...blank, ...startTimes(s, day, now) };
  const wakeH = day === dayKey(now) ? Math.floor(hourOfDay(now) * 12) / 12 : 15.5;
  return { ...blank, bedH: wrap(wakeH - 0.5), wakeH };
}

const sameTime = (a: number, b: number) => Math.abs(clockDiff(a, b)) < 1 / 120;

/** How long the draft is: as measured while its times are, else worked out from them. */
export function draftHours(d: NightDraft, n: Night | null): number {
  if (!n) return spanOf(d.bedH, d.wakeH)!;
  const was = draftOf(n);
  return sameTime(was.bedH, d.bedH) && sameTime(was.wakeH, d.wakeH) ? n.hours : editedHours(n, d.bedH, d.wakeH);
}

/**
 * The draft, ready to save over `n` or as a new one. Whatever wasn't touched
 * stays exactly as it was: a note on a night from a watch leaves its times and
 * its measured hours alone.
 */
export function nightBody(d: NightDraft, n: Night | null): NightBody {
  const was = n && draftOf(n);
  const times = !!was && sameTime(was.bedH, d.bedH) && sameTime(was.wakeH, d.wakeH);
  const felt = !!was && was.feel === d.feel;
  return {
    hours: Math.round(draftHours(d, n) * 100) / 100,
    bedH: times ? n!.bedH : d.bedH,
    wakeH: times ? n!.wakeH : d.wakeH,
    ts: times && was!.day === d.day ? n!.ts : wakeTs(d.day, d.wakeH),
    quality: felt ? n!.quality : d.feel ? FEEL_QUALITY[d.feel] : 0,
    rated: felt ? (n!.rated ?? !n!.source) : !!d.feel,
    note: d.note.trim() || null,
    nap: d.nap,
    asleep: n ? isMeasured(n) : false,
  };
}

/** Why a draft can't be saved, in words; null when it can. */
export function draftProblem(d: NightDraft, now: number = Date.now()): string | null {
  if (sameTime(d.bedH, d.wakeH)) return t('Bedtime and wake-up are the same');
  if (notYet(wakeTs(d.day, d.wakeH), now)) return t('That’s later than now. Pick an earlier time.');
  return null;
}

// ---- Stages ----

/** What was sent as a night's stages, kept sensible; null when there are none. */
export function cleanStages(v: unknown): NightStages | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const min = (k: string) => {
    const n = Math.round(Number(x[k]));
    return Number.isFinite(n) && n > 0 ? Math.min(n, 1440) : 0;
  };
  const out: NightStages = { deep: min('deep'), rem: min('rem'), light: min('light'), awake: min('awake'), wakes: Math.min(min('wakes'), 200) };
  if (!(out.deep + out.rem + out.light)) return null;
  const segs = (Array.isArray(x.segs) ? x.segs : [])
    .filter((g): g is [number, number, 'd' | 'r' | 'l' | 'a'] => Array.isArray(g) && g.length === 3 && Number.isFinite(Number(g[0])) && Number(g[0]) >= 0 && Number(g[1]) > 0 && ['d', 'r', 'l', 'a'].includes(g[2] as string))
    .slice(0, 160)
    .map((g): [number, number, 'd' | 'r' | 'l' | 'a'] => [Math.round(Number(g[0])), Math.round(Number(g[1])), g[2]]);
  return segs.length ? { ...out, segs } : out;
}
