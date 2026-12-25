// What Orpit knows about sleep, apart from the database, so the state, the
// backup and Fitbit's sync can ask too: the goal someone set, which sleep is
// a nap, the stages in a night. The apps go by the same (web/src/lib/nights.ts).

const H = 3_600_000;

// ---- The goal and the schedule ----

export interface SleepPrefs {
  /** Hours a night. */
  goal: number;
  /** The bedtime they chose, as an hour of the day; null: whatever's usual. */
  bed: number | null;
  /** Minutes before bedtime to say so. */
  lead: number;
  /** Say how the night went in the morning. */
  morning: boolean;
}
export const SLEEP_GOAL = 8;
const LEADS = [15, 30, 45, 60];

/** Sleep settings as the app sent them, kept in range; null when that isn't what was sent. */
export function cleanSleep(v: unknown): SleepPrefs | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const x = v as Partial<Record<keyof SleepPrefs, unknown>>;
  const goal = Number(x.goal);
  const bed = x.bed == null ? NaN : Number(x.bed);
  return {
    goal: Number.isFinite(goal) && goal >= 4 && goal <= 12 ? Math.round(goal * 4) / 4 : SLEEP_GOAL,
    bed: Number.isFinite(bed) && bed >= 0 && bed < 24 ? (Math.round(bed * 12) / 12) % 24 : null,
    lead: LEADS.includes(Number(x.lead)) ? Number(x.lead) : 30,
    morning: x.morning === true,
  };
}

// ---- Nights and naps ----

/** A short sleep begun in the daytime, when nobody said which it was. */
export const isNap = (hours: number, bedH: number | null): boolean => hours < 4 && bedH != null && bedH >= 9 && bedH < 20;
/** The same, of a row in the table: rows from before naps were told apart say nothing. */
export const NAP_SQL = 'COALESCE(nap, hours < 4 AND bed_h >= 9 AND bed_h < 20, FALSE)';
export const ASLEEP_SQL = 'COALESCE(asleep, source IS NOT NULL)';
export const RATED_SQL = '(COALESCE(rated, source IS NULL) AND quality > 0)';

type Seg = [number, number, 'd' | 'r' | 'l' | 'a'];
export interface Stages {
  deep: number;
  rem: number;
  light: number;
  awake: number;
  wakes: number;
  segs?: Seg[];
}

/** A night's stages, in minutes, kept sensible; null when there's no sleep in them. */
export function cleanStages(v: unknown): Stages | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const min = (k: string) => {
    const n = Math.round(Number(x[k]));
    return Number.isFinite(n) && n > 0 ? Math.min(n, 1440) : 0;
  };
  const out: Stages = { deep: min('deep'), rem: min('rem'), light: min('light'), awake: min('awake'), wakes: Math.min(min('wakes'), 200) };
  if (!(out.deep + out.rem + out.light)) return null;
  const segs = (Array.isArray(x.segs) ? x.segs : [])
    .filter((g: unknown): g is Seg => Array.isArray(g) && g.length === 3 && Number(g[0]) >= 0 && Number(g[1]) > 0 && ['d', 'r', 'l', 'a'].includes(g[2]))
    .slice(0, 160)
    .map((g): Seg => [Math.min(1440, Math.round(Number(g[0]))), Math.min(1440, Math.round(Number(g[1]))), g[2]]);
  return segs.length ? { ...out, segs } : out;
}

// ---- The day it belongs to ----

/** The day they woke up on, where they were: `ts` is a moment, and the hour they woke says how far off its clock was from UTC. */
export function wakeDay(ts: number, wakeH: number | null): string {
  if (wakeH == null) return new Date(ts).toISOString().slice(0, 10);
  const utc = (ts % (24 * H)) / H;
  // From 11 hours behind UTC to 13 ahead, to the quarter hour, as time zones go.
  let off = Math.round((wakeH - utc) * 4) / 4;
  while (off <= -11) off += 24;
  while (off > 13) off -= 24;
  return new Date(ts + off * H).toISOString().slice(0, 10);
}
