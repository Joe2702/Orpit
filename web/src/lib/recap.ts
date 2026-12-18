import type { AppState } from '../types';
import { dayKey } from './format';
import { habitFrom } from './derive';
import { spendBetween } from './money';
import { enabled } from './modules';
import { skippedDays, skipMessage, type SkipCount } from './reflection';

// The monthly recap: a month of everything on one card, made to be shared.
//
// Steps (with where that puts someone among people in general), what was
// spent and where most of it went, how much of each habit got done, the
// longest note of the month, and how often the evening reflection was
// skipped. A part with nothing behind it is left off rather than shown as
// zero. The numbers are worked out here; lib/recapCard.ts draws them.

export interface RecapHabit {
  id: string;
  name: string;
  color: string;
  /** Days done out of the days it was planned, 0 to 100. */
  pct: number;
  done: number;
  planned: number;
}

export interface Recap {
  year: number;
  /** 0 to 11. */
  month: number;
  steps: { total: number; days: number; avg: number; percentile: number } | null;
  money: { spent: number; topCat: string | null; topAmount: number } | null;
  habits: RecapHabit[];
  note: { day: string; words: number; preview: string } | null;
  reflections: SkipCount & { message: string | null };
}

const pad = (n: number) => String(n).padStart(2, '0');

// ---- Where a step count stands ------------------------------------------------

/**
 * Average daily steps as a percentile of people in general: the share who
 * walk less on an average day.
 *
 * The source: Althoff et al., "Large-scale physical activity data reveal
 * worldwide activity inequality", Nature 547 (2017), steps counted by the
 * phones of 717,527 people in 111 countries: 4,961 steps a day on average.
 * The assumption: daily steps across people follow a log-normal curve (as
 * activity data does) with that mean and a spread (σ = 0.5) that gives the
 * activity inequality the study measured (a Gini of about 0.27). That puts
 * the middle person near 4,400 steps, 7,500 at about the 86th percentile and
 * 10,000 at about the 95th. It's an estimate, and the card says so.
 */
export const STEP_MEAN = 4961;
export const STEP_SIGMA = 0.5;
const MU = Math.log(STEP_MEAN) - (STEP_SIGMA * STEP_SIGMA) / 2;

/** The standard normal's cumulative distribution (Abramowitz and Stegun 7.1.26, good to 1e-7). */
function phi(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Percentile, 1 to 99, for an average day of `avg` steps. */
export function stepPercentile(avg: number): number {
  if (!(avg > 0)) return 1;
  const p = phi((Math.log(avg) - MU) / STEP_SIGMA) * 100;
  return Math.min(99, Math.max(1, Math.round(p)));
}

// ---- The month ----------------------------------------------------------------

/** The month a recap opens on: last month for its first three days, when this one has barely begun. */
export function defaultRecapMonth(now: number = Date.now()): { year: number; month: number } {
  const d = new Date(now);
  if (d.getDate() <= 3) d.setMonth(d.getMonth() - 1, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

export function buildRecap(s: AppState, year: number, month: number, now: number = Date.now()): Recap {
  const prefix = `${year}-${pad(month + 1)}-`;
  const start = new Date(year, month, 1).getTime();
  const end = new Date(year, month + 1, 1).getTime();
  const today = dayKey(now);
  const inMonth = (day: string) => day.startsWith(prefix);

  // Steps: the month's total, and the average over the days the phone counted.
  const stepDays = (s.steps || []).filter((d) => inMonth(d.day) && d.count > 0);
  const total = stepDays.reduce((a, d) => a + d.count, 0);
  const avg = stepDays.length ? Math.round(total / stepDays.length) : 0;
  const steps = stepDays.length ? { total, days: stepDays.length, avg, percentile: stepPercentile(avg) } : null;

  // Money: spending as every other screen counts it (lib/money.ts).
  let money: Recap['money'] = null;
  if (enabled(s, 'finances')) {
    const spend = spendBetween(s.txns, start, end);
    if (spend.total > 0) {
      const top = Object.entries(spend.byCat).sort((a, b) => b[1] - a[1])[0];
      money = { spent: spend.total, topCat: top && top[1] > 0 ? top[0] : null, topAmount: top ? top[1] : 0 };
    }
  }

  // Habits: days done out of days planned, from the day each began, up to
  // today. Today only counts once it's done: it isn't over yet.
  const habits: RecapHabit[] = [];
  if (enabled(s, 'habits')) {
    const doneBy = new Map<string, Set<string>>();
    for (const c of s.checkins) {
      if (!doneBy.has(c.habitId)) doneBy.set(c.habitId, new Set());
      doneBy.get(c.habitId)!.add(c.day);
    }
    const last = new Date(year, month + 1, 0).getDate();
    for (const h of s.habits) {
      if (h.archived || h.paused) continue;
      const set = doneBy.get(h.id) ?? new Set<string>();
      const from = habitFrom(h, set);
      const mask = /^[01]{7}$/.test(h.days) ? h.days : '1111111';
      let planned = 0;
      let done = 0;
      for (let d = 1; d <= last; d++) {
        const k = `${prefix}${pad(d)}`;
        const at = new Date(year, month, d);
        if (k > today || (from != null && at.getTime() < from) || mask[at.getDay()] !== '1') continue;
        if (k === today && !set.has(k)) continue;
        planned++;
        if (set.has(k)) done++;
      }
      if (planned) habits.push({ id: h.id, name: h.name, color: h.color, pct: Math.round((done / planned) * 100), done, planned });
    }
    habits.sort((a, b) => b.pct - a.pct || b.done - a.done);
  }

  // The longest note: the most words, then the most characters (a page of drawing has none).
  const notes = (s.pages || []).filter((p) => inMonth(p.day) && p.words > 0);
  const longest = notes.sort((a, b) => b.words - a.words || b.chars - a.chars)[0];
  // The list only has a page's first line or so: an ellipsis says there's more.
  const note = longest ? { day: longest.day, words: longest.words, preview: longest.chars > longest.preview.length ? `${longest.preview.trimEnd()}…` : longest.preview } : null;

  const skips = skippedDays(s, year, month, now);
  return { year, month, steps, money, habits, note, reflections: { ...skips, message: skipMessage(skips) } };
}
