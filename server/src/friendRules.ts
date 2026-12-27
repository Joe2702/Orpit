import { createHmac, randomInt } from 'node:crypto';

// The rules behind friends, kept away from the database so they can be tested
// on their own: what can be shown, an invite code, a phone number's
// fingerprint, and how much of someone's own plan they kept.

/** What friends can be shown. Money isn't on the list, and can't be added to it by an app. */
export const AREAS = ['habits', 'workouts', 'steps', 'sleep'] as const;
export type Area = (typeof AREAS)[number];

export const cleanShows = (v: unknown): Area[] => (Array.isArray(v) ? AREAS.filter((a) => v.includes(a)) : []);

// ---- Invite codes ----

/** No 0, O, 1, I or L: a code gets read out loud and typed by hand. */
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LEN = 8;
export const newCode = (): string => Array.from({ length: CODE_LEN }, () => LETTERS[randomInt(LETTERS.length)]).join('');
/** A code as someone may have typed it ("abcd-efgh", with spaces), or null. */
export function cleanCode(v: unknown): string | null {
  const s = typeof v === 'string' ? v.toUpperCase().replace(/[\s-]/g, '') : '';
  return s.length === CODE_LEN && [...s].every((c) => LETTERS.includes(c)) ? s : null;
}

// ---- Phone numbers ----

/** International form, which is all the apps send: "+201001234567". */
export const phoneOk = (v: unknown): v is string => typeof v === 'string' && /^\+[1-9]\d{6,14}$/.test(v);

/**
 * What a number is stored and looked up by. Keyed with the server's own
 * secret, because a plain hash of a phone number can be undone by hashing
 * every number there is.
 */
export const phoneKey = (phone: string, secret = process.env.JWT_SECRET || 'dev-secret-change-me'): string =>
  createHmac('sha256', `${secret}:phone`).update(phone).digest('hex');

// ---- Days ----

const DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat | null>();
/** The calendar day it is somewhere, or null for a time zone nobody knows. */
export function dayIn(tz: string | null | undefined, at = Date.now()): string | null {
  if (!tz) return null;
  if (!formats.has(tz)) {
    try {
      formats.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
    } catch {
      formats.set(tz, null);
    }
  }
  return formats.get(tz)?.format(at) ?? null;
}

export const addDays = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const daysFrom = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
/** The `n` days up to and including `today`, oldest first. */
export const lastDays = (today: string, n: number): string[] => Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));

/** Days in a row up to today. Today not being done yet doesn't end it: there's still time. */
export function runOf(days: Set<string>, today: string): number {
  let at = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(at)) {
    n++;
    at = addDays(at, -1);
  }
  return n;
}

// ---- How much of their own plan they kept ----
//
// Everyone is measured against what they set themselves, so someone with two
// habits and someone with twelve can share a board. Today only ever helps:
// what isn't done by lunchtime isn't missed yet.

export interface Part {
  /** 0 to 100: how much of the plan was kept. */
  pct: number;
  /** The last seven days, oldest first: 0 to 1, or null when nothing was planned or known. */
  week: (number | null)[];
  /** The figures behind it, by area (see web/src/lib/friends.ts). */
  n: Record<string, number>;
}

const share = (done: number, of: number): number => (of > 0 ? Math.round(Math.min(1, done / of) * 100) : 0);

export interface HabitRow { id: string; days: string; off: boolean; from: string }

/** Habits: check-ins out of the ones planned, by the same rule as the heatmap (web/src/lib/habitDay.ts). */
export function habitPart(habits: HabitRow[], ticks: Map<string, Set<string>>, today: string, days: number): Part | null {
  let done = 0;
  let planned = 0;
  const each = lastDays(today, days).map((day) => {
    const ticked = ticks.get(day);
    const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
    let d = 0;
    let p = 0;
    for (const h of habits) {
      if (ticked?.has(h.id)) {
        d++;
        p++;
      } else if (!h.off && (/^[01]{7}$/.test(h.days) ? h.days[dow] === '1' : true) && day >= h.from) p++;
    }
    done += d;
    // The day's own bar shows today as it stands; the score waits for it to end.
    planned += day === today ? d : p;
    return p ? d / p : null;
  });
  return planned ? { pct: share(done, planned), week: each.slice(-7), n: { done, planned } } : null;
}

/** Workouts: sessions against the weekly goal, from their first one ever if that's later than the period's start. */
export function workoutPart(rows: { day: string; dur: number }[], first: string | null, goal: number, today: string, days: number): Part | null {
  if (!first || first > today) return null;
  const all = lastDays(today, days);
  const inside = rows.filter((r) => r.day >= all[0] && r.day <= today);
  const over = Math.min(days, daysFrom(first, today) + 1);
  const on = new Set(inside.map((r) => r.day));
  return {
    pct: share(inside.length, Math.max(1, Math.round((goal * over) / 7))),
    week: all.slice(-7).map((d) => (on.has(d) ? 1 : 0)),
    n: { sessions: inside.length, mins: Math.round(inside.reduce((a, r) => a + (r.dur || 0), 0)), goal },
  };
}

/** The days that count for something measured daily: since it was first measured, and today only when `today` says so. */
function counted(all: string[], first: string, today: string, now: boolean): string[] {
  return all.filter((d) => d >= first && (d !== today || now));
}

/** Steps: how near each day came to the goal, on average. */
export function stepPart(counts: Map<string, number>, first: string | null, goal: number, today: string, days: number): Part | null {
  if (!first || first > today) return null;
  const all = lastDays(today, days);
  const of = counted(all, first, today, (counts.get(today) ?? 0) >= goal);
  if (!of.length) return null;
  const near = (d: string) => Math.min(1, (counts.get(d) ?? 0) / goal);
  const total = of.reduce((a, d) => a + (counts.get(d) ?? 0), 0);
  return {
    pct: Math.round((of.reduce((a, d) => a + near(d), 0) / of.length) * 100),
    week: all.slice(-7).map((d) => (d < first ? null : near(d))),
    n: { avg: Math.round(total / of.length), total, goal, reached: of.filter((d) => near(d) >= 1).length, days: of.length },
  };
}

/** Sleep: nights that reached the goal. */
export function sleepPart(nights: Map<string, number>, first: string | null, goal: number, today: string, days: number): Part | null {
  if (!first || first > today) return null;
  const all = lastDays(today, days);
  const of = counted(all, first, today, nights.has(today));
  if (!of.length) return null;
  const ok = (d: string) => Math.round((nights.get(d) ?? 0) * 60) >= Math.round(goal * 60);
  const slept = of.filter((d) => nights.has(d));
  const mins = slept.reduce((a, d) => a + nights.get(d)! * 60, 0);
  return {
    pct: share(of.filter(ok).length, of.length),
    week: all.slice(-7).map((d) => (d < first || !nights.has(d) ? null : Math.min(1, nights.get(d)! / goal))),
    n: { reached: of.filter(ok).length, days: of.length, avg: slept.length ? Math.round(mins / slept.length) : 0 },
  };
}

/** One figure for the board: the average of the parts there are, or null with none. */
export function overall(parts: Partial<Record<Area, Part | null>>): number | null {
  const got = AREAS.map((a) => parts[a]).filter((p): p is Part => !!p);
  return got.length ? Math.round(got.reduce((a, p) => a + p.pct, 0) / got.length) : null;
}
