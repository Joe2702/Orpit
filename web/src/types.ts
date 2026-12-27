export type ColorKey = 'indigo' | 'coral' | 'teal' | 'blue' | 'emerald';

/** A time of day habits can belong to: from `start` (HH:MM) until the next one starts. */
export interface DaySection {
  id: string;
  name: string;
  start: string;
}

export interface Profile {
  name: string;
  email: string;
  theme: 'light' | 'dark' | 'system';
  reminders: boolean;
  haptics: boolean;
  onboarded: boolean;
  currency: string;
  avatar: string | null;
  layout: string | null;
  reminderTime: string | null;
  reminderTz: string | null;
  // Achievement badges already revealed, synced with the account.
  claimedBadges: string[];
  // Accent colour from before themes; no longer shown or set. Which trackers the user wants visible (null = all).
  accent: string;
  /** The look: one of the themes in lib/skins.ts. Older servers don't send it. */
  skin?: string;
  /** Times of day for habits (lib/sections.ts); null until set up. */
  sections?: DaySection[] | null;
  /** Once a habit's time of day has passed, it can't be ticked for that day. */
  sectionLock?: boolean;
  modules: string[] | null;
  // In-app text size multiplier and the optional wind-down nudge.
  textScale: number;
  windDown: boolean;
  /** Sleep goal, bedtime and reminders. Null or missing: the defaults. */
  sleep?: SleepPrefs | null;
  /** Feature-use counts sent for the retention numbers. Absent means on. */
  shareUsage?: boolean;
  /** How they train. Null or missing: the defaults. */
  fitness?: FitnessPrefs | null;
  // Confirmed via an emailed link. Never gates anything — it only makes
  // password recovery reliable, so the app nudges instead of blocking.
  emailVerified: boolean;
  /** False for someone who only signs in with Google or Apple. Missing in a copy kept by an older version. */
  hasPassword?: boolean;
  // Whether the first-run intro has been completed.
  introDone: boolean;
  /** Whether they've had the quick tour of the phone app, and of the website. Older servers don't send either. */
  tourPhone?: boolean;
  tourDesk?: boolean;
  /** The pages whose own tips they've had (lib/pageTips; the website's start with `d:`), and whether they want tips. Older servers send neither. */
  tipsSeen?: string[];
  tipsOn?: boolean;
  createdAt: number;
}

/**
 * A partner's tracker, as much of it as they have chosen to show.
 *
 * Assembled on the server from their share level, never filtered on the device:
 * `stats` is absent rather than hidden when the level does not reach it, so
 * there is nothing on this object that the viewer was not meant to have.
 */
export interface PartnerCard {
  module: 'habits' | 'workouts' | 'steps' | 'sleep' | 'counters' | 'finances';
  level: number;
  today: boolean;
  /** Last 7 days, oldest first. */
  week: boolean[];
  streak: number;
  /** In the server's English, from before `nums`. */
  stats?: { label: string; value: string }[];
  /** The same figures, put into words here (lib/friends cardFigures). */
  nums?: Record<string, number | string>;
}

export interface PartnerNote {
  id: string;
  /** Which tracker it is about; null means it was sent to the person. */
  module: string | null;
  body: string;
  /** Whether the viewer wrote it. Decided by the server, never inferred here. */
  mine: boolean;
  ts: number;
}

export interface PartnerInfo {
  pshipId: string;
  id: string;
  name: string;
  avatar: string | null;
  since: number;
  cards: PartnerCard[];
  /** What *I* show *them* — the share screen renders from this. */
  myLevels: Record<string, number>;
  chat: { mine: boolean; theirs: boolean; open: boolean };
  notes: PartnerNote[];
  unread: number;
}

export interface PartnerState {
  /** A partner who has recently left, still within the reporting window. */
  recent?: { id: string; name: string } | null;
  /** Friends asking to be partners, and friends asked. */
  asks: { id: string; name: string; avatar: string | null }[];
  asked: { id: string; name: string; avatar: string | null }[];
  partner: PartnerInfo | null;
}

export interface Habit {
  id: string;
  name: string;
  color: string;
  target: string;
  locked: boolean;
  days: string; // 7-char mask, Sun..Sat, '1' = tracked
  paused: boolean; // temporarily off (travel/illness) without losing history
  archived: boolean; // hidden from the app but its check-ins are kept
  why: string | null; // the user's own motivation, shown when slipping
  /** When and where it happens: "after my morning coffee". Optional. */
  cue?: string | null;
  reminderTime: string | null; // optional per-habit reminder (HH:MM)
  /**
   * Ticked by Orpit: 'steps' when the day's steps reach `goal` (from the
   * phone's health app), 'sleep' when the night reaches the sleep goal.
   */
  auto?: string | null;
  /** The daily step goal, for the Steps habit. */
  goal?: number | null;
  /** The day the habit was added (YYYY-MM-DD). It isn't scored before then. */
  since?: string;
  /** The time of day it belongs to (a DaySection id, lib/sections.ts); null or missing is All day. */
  slot?: string | null;
}

/** One day's steps from the phone's health app. */
export interface StepDay {
  day: string; // YYYY-MM-DD
  count: number;
  /** The app that counted them, when the phone knows (Samsung Health, Google Fit…). */
  source: string | null;
}

export interface Checkin {
  habitId: string;
  day: string; // YYYY-MM-DD
}

export interface WCat {
  id: string;
  name: string;
  color: string;
}

/**
 * One logged set. Weights are always kilograms, distances metres and times
 * seconds; the app shows them in the units the person picked (lib/gym.ts).
 * Everything after `weight` is left out when it doesn't apply, and is missing
 * on sets from before Workouts had a library.
 */
export interface WorkoutSet {
  ex: string;
  reps: number;
  weight: number | null;
  /** The exercise's id (lib/exercises.ts), or one of the person's own. */
  id?: string;
  /** Which exercise block of the workout it's in, so the same exercise twice stays two. */
  b?: number;
  /** Warm-up, drop set, or taken to failure. Missing: a normal set. */
  k?: 'w' | 'd' | 'f';
  /** Blocks with the same number are done back to back, as a superset. */
  ss?: number;
  /** Seconds, for something held or timed. */
  s?: number;
  /** Metres. */
  m?: number;
  rpe?: number;
  /** A note on the exercise, kept on the first set of its block. */
  note?: string;
}

/** An exercise the person added themselves. The id is made on the phone, so it works with no signal. */
export interface CustomExercise {
  id: string;
  name: string;
  muscle: string;
  also: string[];
  equip: string;
  kind: string;
  note: string | null;
}

/** One exercise of a routine: its planned sets, in the same shape as logged ones. */
export interface RoutineItem {
  ex: string;
  id?: string;
  /** Seconds of rest after each set; null for the person's usual. */
  rest: number | null;
  ss?: number;
  note?: string;
  sets: { reps: number | null; weight: number | null; k?: 'w' | 'd' | 'f'; s?: number; m?: number }[];
}

/** A day's body weight and measurements: kilograms, per cent and centimetres. */
export interface BodyLog {
  day: string; // YYYY-MM-DD
  m: Partial<Record<BodyMeasure, number>>;
}
export type BodyMeasure = 'weight' | 'fat' | 'neck' | 'shoulders' | 'chest' | 'waist' | 'hips' | 'arm' | 'thigh' | 'calf';

/** How the person trains: units, weekly goal and the rest timer. Missing fields take their defaults (lib/gym.ts). */
export interface FitnessPrefs {
  unit?: 'kg' | 'lb';
  dist?: 'km' | 'mi';
  /** Workouts a week they're aiming for. */
  goal?: number;
  /** Seconds of rest after a set. 0 is no timer. */
  rest?: number;
  /** The bar they lift with, in kilograms, for the plate calculator. */
  bar?: number;
  /** Tick this habit on a day with a workout. */
  habitId?: string | null;
  /** Keep the screen on during a workout. */
  awake?: boolean;
  /** Play a sound when a rest ends. */
  sound?: boolean;
}

export interface Workout {
  id: string;
  name: string;
  catId: string | null;
  dur: number;
  dist: string | null;
  kcal: number | null;
  intensity: string | null;
  note: string | null;
  // Strength logging. null for cardio and anything logged without sets.
  sets: WorkoutSet[] | null;
  /** The app it came from ("Fitbit"), when it was read from Health Connect. */
  source?: string | null;
  /** The routine it was done from. */
  routineId?: string | null;
  /** When it started. */
  ts: number;
}

/** Minutes of each kind of sleep, as a watch measured them. */
export interface NightStages {
  deep: number;
  rem: number;
  /** Apple calls it core sleep. */
  light: number;
  awake: number;
  /** How many times they woke. */
  wakes: number;
  /** The night in order, for the last month's nights only: [minutes after bedtime, how long, which kind]. */
  segs?: [number, number, 'd' | 'r' | 'l' | 'a'][];
}

export interface Night {
  id: string;
  /** Time asleep when it was measured (`asleep`), else the time in bed. */
  hours: number;
  /** 1 to 10, or 0 without one. How it felt, in the person's words, only when `rated` (lib/nights.ts feelOf). */
  quality: number;
  bedH: number | null;
  wakeH: number | null;
  note: string | null;
  /** The app it came from ("Fitbit"), when it was read from Health Connect. */
  source?: string | null;
  /** When they woke. */
  ts: number;
  /** Set by hand; missing or null: worked out from the times (lib/nights.ts isNap). */
  nap?: boolean | null;
  /** `hours` is sleep that was measured, not the time in bed. Missing: true for an imported night. */
  asleep?: boolean | null;
  /** The person said how it felt; false for a quality Orpit estimated. */
  rated?: boolean | null;
  stages?: NightStages | null;
  /** The record's own id in the health app, so undoing a delete brings back the same one. */
  extId?: string | null;
}

/** What someone aims for, and how Orpit helps with it (lib/nights.ts). */
export interface SleepPrefs {
  /** Hours a night. */
  goal: number;
  /** The bedtime they chose (0 to 24); null goes by their usual one. */
  bed: number | null;
  /** Minutes before bedtime the wind-down reminder comes. */
  lead: number;
  /** A message in the morning with how the night went. */
  morning: boolean;
}

export interface Txn {
  id: string;
  name: string;
  cat: string;
  amount: number;
  income: boolean;
  accId: string | null;
  /**
   * Set only on a transfer: the account the money lands in. `accId` is the one
   * it leaves. A transfer changes two balances and is neither income nor
   * spending, so every total has to skip it — counting one as an expense is
   * what makes a two-account ledger read as a spending spree.
   */
  toAccId: string | null;
  /**
   * A balance correction, not a real-world event. It changes what the account
   * holds — the money is genuinely there or genuinely gone — so it counts
   * toward net worth, but it is neither income nor spending and must stay out
   * of every budget, category total and insight.
   */
  adjust: boolean;
  note: string | null;
  // Whether a receipt exists. The image itself is fetched on demand so it
  // never rides along with every app open.
  photo: boolean;
  /**
   * Read out of a bank message rather than entered. Shown as a tag on the
   * entry: a machine read a bank's wording and picked the category, and the
   * user should be able to tell at a glance which figures came from that
   * rather than from their own hands.
   */
  sms?: boolean;
  /** The message's hash, so the phone can show the text it came from. */
  smsKey?: string | null;
  /** Imported and not yet looked at: the category or amount was a best guess. */
  review?: boolean;
  /** Still as the import wrote it; a better reading of the message may replace it. */
  auto?: boolean;
  /** The recurring item this entry paid, posted by its schedule or matched from the bank. */
  recurringId?: string | null;
  /** Imported, and possibly the same payment as this hand-typed entry. */
  dupOf?: string | null;
  /** Imported, and possibly one half of a transfer whose other half has this message key. */
  pairKey?: string | null;
  ts: number;
}

export interface SmsLink {
  sender: string;
  card: string | null;
}

export interface Account {
  id: string;
  name: string;
  type: string;
  color: string;
  opening: number;
  /** Bank messages from these senders (and cards, when set) are filed here. */
  smsLinks?: SmsLink[];
  /**
   * The latest balance a bank message reported, and when. When present, it is
   * the account's balance: everything logged after it is added on top, and the
   * opening balance no longer matters.
   */
  smsBalance?: number | null;
  smsBalanceTs?: number | null;
}

export interface FCat {
  id: string;
  name: string;
  icon: string;
  color: string;
  kind: 'expense' | 'income';
}

export interface Budget {
  id: string;
  cat: string;
  limit: number;
  // Unused budget carries into next month.
  rollover: boolean;
}

export interface Goal {
  id: string;
  name: string;
  target: number;
  current: number;
  color: string;
  dueTs: number | null;
  /** Follows this account: progress is its balance, not the typed `current`. */
  accId?: string | null;
}

export interface Recurring {
  id: string;
  name: string;
  cat: string;
  accId: string | null;
  amount: number;
  freq: 'Weekly' | 'Monthly' | 'Yearly';
  income: boolean;
  nextTs: number | null;
  /** The day of the month it aims for: the 31st, even when next is 28 February. Null before one was kept. */
  dueDay?: number | null;
}

/** A routine: a workout planned ahead. The quick presets from before routines have no exercises. */
export interface WTemplate {
  id: string;
  name: string;
  catId: string | null;
  dur: number;
  intensity: string | null;
  items?: RoutineItem[] | null;
  /** The plan it came from ("Push pull legs"), which groups it with the others. */
  plan?: string | null;
  /** The weekdays it's planned for, Sun..Sat ("0100100"). Null: next in turn. */
  days?: string | null;
  note?: string | null;
}

export interface Counter {
  id: string;
  name: string;
  unit: string;
  color: string;
  icon: string;
  step: number;
}

/**
 * A date you count forward from: "2 months vegan", "since born".
 *
 * `since` is a plain YYYY-MM-DD, not a timestamp. Nobody counts a relationship
 * from 14:32, and a bare date can't be shifted across a day boundary by a
 * timezone on the way to the screen.
 */
export interface Milestone {
  id: string;
  name: string;
  since: string;
  color: string;
  icon: string;
}

/** A to-do list: "Uni", "SAC", "Training". */
export interface TodoList {
  id: string;
  name: string;
  color: string;
  icon: string;
}

export interface Todo {
  id: string;
  listId: string;
  title: string;
  note: string | null;
  /** "YYYY-MM-DD", the day it's due, or none. */
  due: string | null;
  /** When it was ticked off; null while it's open. */
  doneTs: number | null;
  sort: number;
  ts: number;
}

export interface CountLog {
  id: string;
  counterId: string;
  amount: number;
  ts: number;
}

/**
 * The evening journal, "Get better tomorrow": how the day felt, a line that
 * sums it up, what went well and what would make tomorrow better, any of them.
 * One per day; a day without one is a day skipped.
 */
export interface Reflection {
  day: string; // YYYY-MM-DD
  /** The day in one line. */
  summary: string | null;
  /** What would make tomorrow better. */
  body: string | null;
  /** What went well. Missing in states from before it was asked. */
  good?: string | null;
  /** How the day felt, 1 (rough) to 5 (great). Missing in states from before it was asked. */
  mood?: number | null;
  /** When it was last saved. */
  ts: number;
}

/** A line drawn on a page: the pencil (pen) or the highlighter (hl). */
export interface Stroke {
  t: 'pen' | 'hl';
  /** 'ink' or one of the seven colours (lib/palette.ts). */
  c: string;
  /** Width, in page units (a page is 1000 across). */
  w: number;
  /** x0, y0, x1, y1, …: whole page units, from the page's top corner (the left one). */
  p: number[];
}

/** How a page looks: lib/pages.ts has the choices. */
export interface PageLook {
  typeface: string;
  size: string;
  ink: string;
  paper: string;
}

/** A day's page of the notes journal, as the list of notes sees it: no text in full, no strokes. */
export interface PageMeta extends PageLook {
  day: string; // YYYY-MM-DD
  chars: number;
  words: number;
  /** The start of the text, for the list. */
  preview: string;
  /** How many strokes are drawn on it. */
  marks: number;
  ts: number;
}

/** A day's page, whole: fetched when it's opened. */
export interface Page extends PageLook {
  day: string;
  body: string;
  strokes: Stroke[];
  ts: number;
}

export interface AppState {
  profile: Profile;
  habits: Habit[];
  checkins: Checkin[];
  wCats: WCat[];
  workouts: Workout[];
  nights: Night[];
  txns: Txn[];
  accounts: Account[];
  fcats: FCat[];
  budgets: Budget[];
  goals: Goal[];
  recurring: Recurring[];
  counters: Counter[];
  countLogs: CountLog[];
  milestones: Milestone[];
  todoLists: TodoList[];
  todos: Todo[];
  wTemplates: WTemplate[];
  /** Exercises the person added. Optional so older states still load. */
  exercises?: CustomExercise[];
  /** Body weight and measurements, newest first. Optional so older states still load. */
  body?: BodyLog[];
  /** Steps a day, for the last 400 days. Optional so older states still load. */
  steps?: StepDay[];
  /** The evening reflections of the last 400 days, newest first. Optional so older states still load. */
  reflections?: Reflection[];
  /** Every page of the notes journal, as an outline, newest first. */
  pages?: PageMeta[];
  /** Fitbit, read through Google by the server. Optional so older states still load. */
  fitbit?: FitbitLink;
  /**
   * Totals for history older than the state window. The raw rows aren't sent —
   * one habit tap would otherwise re-download years of entries — but every
   * all-time number (badge counts, days tracked, account balances) still has to
   * be exact, so those are folded in here.
   */
  archive: Archive;
}

export interface Archive {
  workouts: number;
  nights: number;
  txns: number;
  countLogs: number;
  checkins: number;
  /** Signed sum of pre-window transactions, for the net-worth baseline. */
  txnSum: number;
  /** Distinct days with any activity before the window. Disjoint from the window. */
  activeDays: number;
  /** Earliest entry of any kind, or null if the account has none. */
  earliestTs: number | null;
  /** Pre-window balance change per account id, so balances stay right. */
  accSums: Record<string, number>;
  windowDays: number;
}

export type Range = 'Week' | 'Month' | 'Year' | 'All';

/** Fitbit, read from Google by the server (server/src/fitbit.ts). */
export interface FitbitLink {
  /** The server has Google's client set up, so Fitbit can be connected at all. */
  ready: boolean;
  linked: boolean;
  lastSync: number | null;
  /** Google stopped honouring the sign-in: only connecting again helps. */
  reconnect: boolean;
}
