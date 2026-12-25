import { derive, deriveHabits } from './derive';
import { dayKey, fmtClock, minutes, money, money0, moneySign, hm as nightHm } from './format';
import { addDays, startOfDay } from './period';
import { sleepingSince } from './bedtime';
import { healthPrefs } from './health';
import { bedtimeOf, lastNight, nightOn, nightScore, sleepGoal, sleepPrefs, usualTimes } from './nights';
import { stepsHabit, stepsOn, STEP_GOAL } from './steps';
import type { AppState } from '../types';
import { date, getDigits, isRTL, locale, num, t, tData, tn } from '../i18n';

// What the home-screen widgets show.
//
// A widget is a native view: it can't run this code, call the server or be
// trusted with arithmetic. So everything is worked out and worded here, from
// the same functions the screens use, and written as one JSON for the widgets
// to read (see widget.ts, and Widgets.java on the Android side). A widget that
// disagrees with the app is worse than no widget.
//
// Two things the widget does work out for itself, because they change while
// the app is closed: which habits are due today (it has each habit's days, so
// a new day shows the new day's habits, none of them ticked yet), and today's
// steps (the background step check updates them between visits).
//
// The iOS widgets read the same JSON (web/ios/App/Shared/OrpitStore.swift).
// They tick habits off, so each habit carries its id, and Siri logs expenses,
// so the home currency and the expense categories come along too. Android
// ignores what it doesn't use.

export interface WidgetHabit {
  /** What the iOS widget's check-off sends back (lib/widgetQueue.ts). */
  id: string;
  name: string;
  /** Sun..Sat, '1' where the habit is due. */
  days: string;
  /** Ticked on `day`. */
  done: boolean;
}

export interface WidgetData {
  v: 2;
  /** The phone's date when this was written; anything "today" is only true on it. */
  day: string;
  /** For formatting numbers the widget fills in itself (Java language tag). */
  locale: string;
  digits: 'latn' | 'arab';
  rtl: boolean;
  /** Words in fixed places. `{done}`, `{due}`, `{n}` are filled in by the widget. */
  t: Record<string, string>;
  habits: { list: WidgetHabit[]; week: string; streak: string };
  /** Null when there's no Steps habit. */
  steps: { count: number; goal: number; goalText: string } | null;
  sleep: {
    /** The night that ended today; null until it's in. */
    last: string | null;
    /** Its score in words. (Named for what Android's widget showed here before.) */
    quality: string | null;
    avg: string;
    series: number[];
    labels: string[];
    /** Its score out of 100, for the ring. */
    score: number | null;
    /** "11:50 PM – 7:05 AM". */
    times: string | null;
    /** "In bed by 11:30 PM", for the evening. */
    bed: string | null;
    /** That bedtime as an hour of the day, so the widget knows when evening is. */
    bedH: number | null;
    /** Hours a night they aim for. */
    goal: number;
    /** When they said good night (lib/bedtime.ts), in ms. */
    since: number | null;
    /** Their usual hours, for "20 min more than usual" when a night comes in with the app closed. */
    usual: number | null;
    /** Whether nights come from the phone's health app, so the phone listens for them (SleepWatch.swift, SleepWorker.kt). */
    health: boolean;
    /** Whether they want the morning message. */
    morning: boolean;
  };
  training: { total: string; sessions: string; series: number[]; labels: string[] };
  money: {
    spent: string;
    budgetPct: number | null;
    budgetText: string | null;
    safe: string | null;
    /** Safe to spend this month, as the Money tab shows it; null without a basis for it. */
    left: string | null;
    /** Over what the month allows. */
    over: boolean;
  };
  /** The home currency's ISO code, for Siri's "Logged E£ 120". */
  currency: string;
  /** Expense categories Siri can file under: the name stored, and how it reads. */
  cats: { name: string; label: string }[];
}

/** Whole hours and minutes, e.g. 7.7 → "7h 42m". */
export function hm(hours: number): string {
  if (!isFinite(hours) || hours <= 0) return '—';
  const h = Math.floor(hours);
  const m = Math.round((hours - h) * 60);
  return m === 60 ? t('{h}h', { h: num(h + 1) }) : m ? t('{h}h {m}m', { h: num(h), m: num(m) }) : t('{h}h', { h: num(h) });
}

/** The last seven days, oldest first, ending today: their start and a one-letter name. */
function week(now: number): { start: number; label: string }[] {
  const today = startOfDay(now);
  return Array.from({ length: 7 }, (_, i) => {
    const start = addDays(today, i - 6);
    return { start, label: date(start, { weekday: 'narrow' }) };
  });
}

export function buildWidgetData(s: AppState, now: number = Date.now(), since: number | null = sleepingSince(now)): WidgetData {
  const today = dayKey(now);
  const d = derive(s, 'Week', 0, now);
  const h = deriveHabits(s, 'Week', 0, now);
  const days = week(now);

  // ---- Habits: every live one with its days, so the widget can pick today's ----
  const doneToday = new Set(s.checkins.filter((c) => c.day === today).map((c) => c.habitId));
  const list = s.habits
    .filter((x) => !x.paused && !x.archived)
    .slice(0, 16)
    .map((x) => ({ id: x.id, name: tData(x.name), days: /^[01]{7}$/.test(x.days) ? x.days : '1111111', done: doneToday.has(x.id) }));

  // ---- Steps ----
  const sh = stepsHabit(s);
  const goal = sh?.goal || STEP_GOAL;
  const steps = sh ? { count: stepsOn(s, today)?.count ?? 0, goal, goalText: t('of {goal}', { goal: num(goal) }) } : null;

  // ---- Sleep: each of the last seven mornings, and last night if it's logged ----
  // Last night is the one that ended today: yesterday's was shown under that
  // name until the new one was in.
  const last = lastNight(s, now);
  const score = last ? nightScore(s, last)!.total : null;
  const bed = bedtimeOf(s);
  const sleep = {
    last: last ? nightHm(last.hours) : null,
    quality: score == null ? null : t('Score {n}', { n: num(score) }),
    score,
    times: last?.bedH != null && last.wakeH != null ? `${fmtClock(last.bedH)} – ${fmtClock(last.wakeH)}` : null,
    bed: bed == null ? null : t('In bed by {time}', { time: fmtClock(bed) }),
    bedH: bed,
    goal: sleepGoal(s),
    since,
    usual: usualTimes(s.nights, now)?.hours ?? null,
    health: healthPrefs().on,
    morning: sleepPrefs(s).morning,
    avg: d.slAvg ? t('{time} on average', { time: nightHm(d.slAvg) }) : t('No nights this week'),
    series: days.map((x) => Math.round((nightOn(s.nights, x.start)?.hours ?? 0) * 10) / 10),
    labels: days.map((x) => x.label),
  };

  // ---- Training: minutes on each of the last seven days ----
  const trained = days.map((x) => s.workouts.filter((w) => w.ts >= x.start && w.ts < addDays(x.start, 1)).reduce((a, w) => a + (w.dur || 0), 0));
  const training = {
    total: d.wTotalMin ? minutes(d.wTotalMin) : minutes(0),
    sessions: tn(d.homeWorkoutCount, '{n} session this week', '{n} sessions this week'),
    series: trained,
    labels: days.map((x) => x.label),
  };

  // ---- Money: this month, against the budget ----
  const limit = d.budgets.reduce((a: number, b: { effLimit: number }) => a + b.effLimit, 0);
  const budgetPct = limit > 0 ? Math.round((d.budgetSpent / limit) * 100) : null;
  const moneyPart = {
    spent: money(d.spentThisMonth),
    budgetPct,
    budgetText: budgetPct != null ? t('{pct}% of your budget', { pct: num(budgetPct) }) : null,
    safe: d.safe && d.safe.perDay > 0 ? t('{amount} a day left to spend', { amount: money(d.safe.perDay) }) : null,
    left: d.safe ? moneySign(d.safe.left < 0 ? '−' : '') + money0(d.safe.left) : null,
    over: !!d.safe && d.safe.left < 0,
  };

  return {
    v: 2,
    day: today,
    locale: locale(),
    digits: getDigits(),
    rtl: isRTL(),
    t: {
      app: 'Orpit',
      today: t('Today'),
      habits: t('Habits'),
      habitsShort: t('habits'),
      steps: t('Steps'),
      sleep: t('Sleep'),
      lastNight: t('last night'),
      training: t('Workouts'),
      thisWeek: t('this week'),
      money: t('Money'),
      spent: t('spent this month'),
      doneOf: t('{done} of {due} done'),
      allDone: t('All done for today'),
      noneDue: t('Nothing due today'),
      toGo: t('{n} to go'),
      reached: t('Goal reached'),
      noSleep: t('No night logged'),
      goodNight: t('Good night'),
      awake: t('I’m awake'),
      sleeping: t('Sleeping since'),
      logSleep: t('Log sleep'),
      // The morning message, when the phone writes it itself (lib/nights.ts, nightLine).
      goodMorning: t('Good morning'),
      nightMore: t('{time}, {more} more than usual'),
      nightLess: t('{time}, {less} less than usual'),
      nightSame: t('{time}, about your usual'),
      nightAsleep: t('{time} asleep'),
      nightInBed: t('{time} in bed'),
      hm: t('{h}h {m}m'),
      h: t('{h}h'),
      min: t('{n} min'),
      log: t('Log'),
      habit: t('Habit'),
      workout: t('Workout'),
      expense: t('Expense'),
      stale: t('Open Orpit to update'),
      safeToSpend: t('Safe to spend'),
      done: t('Done'),
      // The Apple Watch app's, with no workout going.
      noWorkout: t('No workout going'),
      startOne: t('Start one in Orpit on your iPhone.'),
    },
    habits: { list, week: t('{pct}% this week', { pct: num(h.habitPct) }), streak: h.longestStreak ? tn(h.longestStreak, 'Best run: {n} day', 'Best run: {n} days') : '' },
    steps,
    sleep,
    training,
    money: moneyPart,
    currency: s.profile.currency,
    cats: s.fcats.filter((c) => c.kind === 'expense').slice(0, 40).map((c) => ({ name: c.name, label: tData(c.name) })),
  };
}
