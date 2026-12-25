import type { GlyphName } from './appIcons';
import type { AppState } from '../types';
import { dayKey } from './format';
import { bedtimeOf, clockDiff, metGoal, nightsOnly, sleepGoal } from './nights';
import { t, tn } from '../i18n';

export interface BadgeDef {
  id: string;
  name: string;
  desc: string; // the requirement, shown even while locked
  icon: GlyphName;
  color: string; // CSS token key
  metric: keyof Metrics;
  goal: number;
}

export interface Badge extends BadgeDef {
  value: number;
  unlocked: boolean;
  pct: number; // 0..100 progress toward goal
}

interface Metrics {
  workouts: number;
  nights: number;
  /** Nights as long as the goal, and the most in a row gone to bed on time (within half an hour). */
  goalNights: number;
  onTimeRun: number;
  checkins: number;
  txns: number;
  counts: number;
  goals: number;
  goalsDone: number;
  entries: number;
  trackers: number;
  activeDays: number;
  avatar: number;
  memberDays: number;
}

/** Exported so the window/archive arithmetic can be tested directly. */
export function metrics(s: AppState): Metrics {
  const dayKeys = new Set<string>();
  const add = (ts: number) => dayKeys.add(dayKey(ts));
  s.workouts.forEach((w) => add(w.ts));
  s.nights.forEach((n) => add(n.ts));
  s.txns.forEach((t) => add(t.ts));
  s.countLogs.forEach((c) => add(c.ts));
  s.checkins.forEach((c) => dayKeys.add(c.day));

  const trackers =
    (s.workouts.length + s.archive.workouts ? 1 : 0) +
    (s.nights.length + s.archive.nights ? 1 : 0) +
    (s.checkins.length + s.archive.checkins ? 1 : 0) +
    (s.txns.length + s.archive.txns ? 1 : 0) +
    (s.countLogs.length + s.archive.countLogs ? 1 : 0);

  // Every count is window + archive: a badge earned in year one must not
  // un-earn itself when those rows fall out of the state window.
  const a = s.archive;
  const nights = nightsOnly(s.nights).sort((x, y) => x.ts - y.ts);
  const goal = sleepGoal(s);
  const bed = bedtimeOf(s);
  let run = 0;
  let onTimeRun = 0;
  for (const n of nights) {
    run = bed != null && n.bedH != null && Math.abs(clockDiff(bed, n.bedH)) <= 0.5 ? run + 1 : 0;
    onTimeRun = Math.max(onTimeRun, run);
  }
  return {
    workouts: s.workouts.length + a.workouts,
    nights: nights.length + a.nights,
    goalNights: nights.filter((n) => metGoal(n.hours, goal)).length,
    onTimeRun,
    checkins: s.checkins.length + a.checkins,
    txns: s.txns.length + a.txns,
    counts: s.countLogs.length + a.countLogs,
    goals: s.goals.length,
    goalsDone: s.goals.filter((g) => g.target > 0 && g.current >= g.target).length,
    entries:
      s.workouts.length + s.nights.length + s.checkins.length + s.txns.length + s.countLogs.length +
      a.workouts + a.nights + a.checkins + a.txns + a.countLogs,
    trackers,
    // The two day sets are disjoint — archive is strictly before the window.
    activeDays: dayKeys.size + a.activeDays,
    avatar: s.profile.avatar ? 1 : 0,
    memberDays: Math.max(0, Math.floor((Date.now() - s.profile.createdAt) / 86400000)),
  };
}

// Names say what was done ("100 nights logged"), the way Apple Fitness names
// its awards, rather than a title to decode ("Dream Keeper"). The line under
// a badge not yet earned says how to earn it.
export const BADGES: BadgeDef[] = [
  // Workouts
  { id: 'w1', name: t('First workout logged'), desc: t('Log your first workout'), icon: 'dumbbell', color: 'area-workouts', metric: 'workouts', goal: 1 },
  { id: 'w2', name: t('10 workouts logged'), desc: t('Log 10 workouts'), icon: 'flame', color: 'area-workouts', metric: 'workouts', goal: 10 },
  { id: 'w3', name: t('30 workouts logged'), desc: t('Log 30 workouts'), icon: 'shield', color: 'area-workouts', metric: 'workouts', goal: 30 },
  { id: 'w4', name: t('75 workouts logged'), desc: t('Log 75 workouts'), icon: 'medal', color: 'area-workouts', metric: 'workouts', goal: 75 },
  { id: 'w5', name: t('150 workouts logged'), desc: t('Log 150 workouts'), icon: 'bolt', color: 'area-workouts', metric: 'workouts', goal: 150 },
  // Sleep
  { id: 's1', name: t('First night logged'), desc: t('Log your first night'), icon: 'moon', color: 'area-sleep', metric: 'nights', goal: 1 },
  { id: 's2', name: t('7 nights logged'), desc: t('Log 7 nights'), icon: 'bed', color: 'area-sleep', metric: 'nights', goal: 7 },
  { id: 's3', name: t('30 nights logged'), desc: t('Log 30 nights'), icon: 'zen', color: 'area-sleep', metric: 'nights', goal: 30 },
  { id: 's4', name: t('100 nights logged'), desc: t('Log 100 nights'), icon: 'sparkle', color: 'area-sleep', metric: 'nights', goal: 100 },
  // For sleeping well, not only for writing it down.
  { id: 's5', name: t('7 nights at your goal'), desc: t('Reach your sleep goal 7 times'), icon: 'target', color: 'area-sleep', metric: 'goalNights', goal: 7 },
  { id: 's6', name: t('30 nights at your goal'), desc: t('Reach your sleep goal 30 times'), icon: 'medal', color: 'area-sleep', metric: 'goalNights', goal: 30 },
  { id: 's7', name: t('A week of steady bedtimes'), desc: t('Go to bed on time 7 nights in a row'), icon: 'calendar', color: 'area-sleep', metric: 'onTimeRun', goal: 7 },
  // Habits
  { id: 'h1', name: t('First habit done'), desc: t('Complete a habit once'), icon: 'check', color: 'area-habits', metric: 'checkins', goal: 1 },
  { id: 'h2', name: t('25 habit check-ins'), desc: t('25 habit check-ins'), icon: 'sprout', color: 'area-habits', metric: 'checkins', goal: 25 },
  { id: 'h3', name: t('100 habit check-ins'), desc: t('100 habit check-ins'), icon: 'tree', color: 'area-habits', metric: 'checkins', goal: 100 },
  { id: 'h4', name: t('365 habit check-ins'), desc: t('365 habit check-ins'), icon: 'sun', color: 'area-habits', metric: 'checkins', goal: 365 },
  // Money
  { id: 'f1', name: t('First transaction logged'), desc: t('Log your first transaction'), icon: 'coin', color: 'area-money', metric: 'txns', goal: 1 },
  { id: 'f2', name: t('25 transactions logged'), desc: t('Log 25 transactions'), icon: 'wallet', color: 'area-money', metric: 'txns', goal: 25 },
  { id: 'f3', name: t('100 transactions logged'), desc: t('Log 100 transactions'), icon: 'chart', color: 'area-money', metric: 'txns', goal: 100 },
  { id: 'f4', name: t('250 transactions logged'), desc: t('Log 250 transactions'), icon: 'gem', color: 'area-money', metric: 'txns', goal: 250 },
  // Counters
  { id: 'c1', name: t('First count logged'), desc: t('Log a counter once'), icon: 'tally', color: 'area-counters', metric: 'counts', goal: 1 },
  { id: 'c2', name: t('50 counter logs'), desc: t('50 counter logs'), icon: 'calculator', color: 'area-counters', metric: 'counts', goal: 50 },
  // Goals
  { id: 'g1', name: t('First savings goal'), desc: t('Create a savings goal'), icon: 'star', color: 'warning', metric: 'goals', goal: 1 },
  { id: 'g2', name: t('Savings goal reached'), desc: t('Complete a goal'), icon: 'trophy', color: 'warning', metric: 'goalsDone', goal: 1 },
  // General / milestones
  { id: 'x1', name: t('First entry'), desc: t('Log your very first entry'), icon: 'rocket', color: 'indigo', metric: 'entries', goal: 1 },
  { id: 'x2', name: t('3 areas tracked'), desc: t('Use 3 different trackers'), icon: 'target', color: 'indigo', metric: 'trackers', goal: 3 },
  { id: 'x3', name: t('All 5 areas tracked'), desc: t('Use all 5 trackers'), icon: 'compass', color: 'indigo', metric: 'trackers', goal: 5 },
  { id: 'x4', name: t('100 total entries'), desc: t('100 total entries'), icon: 'trendUp', color: 'coral', metric: 'entries', goal: 100 },
  { id: 'x5', name: t('500 total entries'), desc: t('500 total entries'), icon: 'planet', color: 'indigo', metric: 'entries', goal: 500 },
  { id: 'x6', name: t('30 active days'), desc: t('Active on 30 different days'), icon: 'calendar', color: 'teal', metric: 'activeDays', goal: 30 },
  { id: 'x7', name: t('Profile photo added'), desc: t('Add a profile photo'), icon: 'camera', color: 'coral', metric: 'avatar', goal: 1 },
  { id: 'x8', name: t('30 days with Orpit'), desc: t('30 days with Orpit'), icon: 'medal', color: 'warning', metric: 'memberDays', goal: 30 },
  { id: 'x9', name: t('180 days with Orpit'), desc: t('180 days with Orpit'), icon: 'crown', color: 'warning', metric: 'memberDays', goal: 180 },
];

export function computeBadges(state: AppState): Badge[] {
  const m = metrics(state);
  // The two about sleeping well go by the goal and the nights at hand, and a
  // higher goal, or a year passing, mustn't take one back.
  const kept = new Set(state.profile.claimedBadges ?? []);
  return BADGES.map((b) => {
    const value = (b.metric === 'goalNights' || b.metric === 'onTimeRun') && kept.has(b.id) ? Math.max(m[b.metric], b.goal) : m[b.metric];
    const unlocked = value >= b.goal;
    return { ...b, value, unlocked, pct: Math.min(100, Math.round((value / b.goal) * 100)) };
  });
}

// ---- Revealing a badge ----
//
// A badge reveals itself when it's earned: the app marks it seen and says so
// once (BadgeWatcher), rather than leaving a wall of "Tap to reveal" tiles to
// unwrap by hand (audit IA-09, DAT-08). `seen` is the account's
// claimedBadges list, which already records every badge shown.

export interface BadgeReveal {
  /** Earned and not yet shown: all of them are marked seen together. */
  fresh: Badge[];
  /** The one to celebrate, however many came at once: the hardest to earn. */
  celebrate: Badge | null;
}

export function badgeReveal(badges: Badge[], seen: readonly string[]): BadgeReveal {
  const done = new Set(seen);
  const fresh = badges.filter((b) => b.unlocked && !done.has(b.id));
  const celebrate = fresh.reduce<Badge | null>((best, b) => (!best || b.goal >= best.goal ? b : best), null);
  return { fresh, celebrate };
}

/** The one line that celebrates it, or null when there's nothing new. */
export function revealLine(r: BadgeReveal): string | null {
  if (!r.celebrate) return null;
  const others = r.fresh.length - 1;
  return others > 0
    ? tn(others, 'Badge earned: {name}, and one more', 'Badge earned: {name}, and {n} more', { name: r.celebrate.name })
    : t('Badge earned: {name}', { name: r.celebrate.name });
}

export interface BadgeAnnounce {
  /** Ids to celebrate: earned since this phone last looked (none before the baseline). */
  fresh: string[];
  /** Ids to mark seen on the account. */
  claim: string[];
  /** What this phone has announced, to remember for next time. */
  announced: string[];
}

/** Where a phone remembers, per account, which badges it has announced. */
export const BADGES_ANNOUNCED_KEY = 'orbit_badges_announced:';

/**
 * What BadgeWatcher does with the badges earned so far.
 *
 * `account` is the account's claimedBadges. `local` is what this phone has
 * already announced: a save answer that left before the claim (a habit
 * toggle, say) or an old offline copy can bring back a list without it, and
 * the badge mustn't be celebrated twice. Anything announced here, still
 * earned, but missing from the account is claimed again, quietly.
 *
 * Until `baselined`, the first run on a phone, every badge already earned is
 * marked seen without a word: after an update, months-old badges aren't news.
 */
export function badgeAnnounce(badges: Badge[], account: readonly string[], local: readonly string[], baselined: boolean): BadgeAnnounce {
  const r = badgeReveal(badges, [...account, ...local]);
  const fresh = r.fresh.map((b) => b.id);
  // Only what's earned now: a list left from an older account with the same
  // email mustn't claim badges this one hasn't earned yet.
  const earned = new Set(badges.filter((b) => b.unlocked).map((b) => b.id));
  const unsynced = local.filter((id) => !account.includes(id) && earned.has(id));
  return {
    fresh: baselined ? fresh : [],
    claim: [...unsynced, ...fresh],
    announced: [...local, ...fresh],
  };
}

/**
 * The one line for badges collected while the toast waited its turn, which
 * can span several entries: still one celebration, for the hardest of them.
 */
export function celebrationLine(badges: Badge[], ids: readonly string[]): string | null {
  const want = new Set(ids);
  return revealLine(badgeReveal(badges.filter((b) => want.has(b.id)), []));
}
