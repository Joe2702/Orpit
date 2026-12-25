import { Capacitor } from '@capacitor/core';
import type { AppState, Habit, Night, Page, Reflection, StepDay, Txn } from '../types';
import { nextDue } from './due';
import { isPinned, pinnedFirst } from './habitOrder';
import { dayKey } from './format';
import { cleanSleep, cleanStages, feelOf, isMeasured, isNap, metGoal, sameNight, sleepGoal } from './nights';
import { serverError } from './serverError';
import { STEP_GOAL } from './steps';
import { TEXT_DEFAULT } from './textScale';
import { toBackup } from './guestImport';
import { cleanPage, isBlank, pageMeta } from './pages';
import { entryOf, hasEntry, savedEntry } from './journal';
import { cleanFitness, fitnessRequest, joinWatch } from './fitnessLocal';
import { tipsAfter } from './tipRules';
import { t } from '../i18n';

// Orpit without an account (audit IA-X1).
//
// Someone who taps "Get started" uses the whole app on this phone before
// signing up. The store and the screens don't know the difference: every
// request api.ts would send goes to handleGuest() below instead, a small
// stand-in for the server that keeps the account on the phone, in the same
// shape the server sends (demo.ts showed the app runs happily that way). What
// only the server can do (backup, the partner, the website, receipts, bank
// messages) answers AccountNeededError, which the app turns into
// a calm "Back up and sync to use this", never an error.
//
// When the person signs in, the copy here is uploaded through the server's
// own import (lib/guestImport.ts) and only then cleared.

/** 'on' while Orpit runs on this phone's copy; 'pending' once signed in, until its entries are added or turned down. */
export type GuestMode = 'on' | 'pending' | null;

const MODE_KEY = 'orbit_guest';
const STATE_KEY = 'orbit_guest_state';
/** The account a 'pending' copy was signed into: only that account is offered it (another person may sign in next). */
const OWNER_KEY = 'orbit_guest_owner';
/** The native mirror (Preferences survives what can clear a WebView's storage). */
const MIRROR_KEY = 'orbit_guest_mirror';

/** Asked for something only an account can do. Not a failure: the app offers to back up and sync. */
export class AccountNeededError extends Error {
  constructor() {
    super(t('Back up and sync to use this'));
    this.name = 'AccountNeededError';
  }
}

/** A request the stand-in turned down, as the server would have (a 400). */
export class GuestError extends Error {}

// ---- Keeping it on the phone ------------------------------------------------

// The only copy there is, so it is written before anything is shown as saved,
// a failed write is an error the person sees (the change is rolled back), and
// on the phone it is mirrored into native storage as well.
let mem: AppState | null = null;

export function guestMode(): GuestMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'on' || v === 'pending' ? v : null;
  } catch {
    return null;
  }
}
export const isGuest = (): boolean => guestMode() === 'on';

/** The email of the account a 'pending' copy belongs to, or null. */
export function guestOwner(): string | null {
  try {
    return localStorage.getItem(OWNER_KEY);
  } catch {
    return null;
  }
}

export function readGuestState(): AppState | null {
  if (mem) return mem;
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
    mem = v && typeof v === 'object' && v.profile ? withDefaults(v as AppState) : null;
  } catch {
    mem = null;
  }
  return mem;
}

/**
 * A copy saved by an older Orpit gains whatever has been added since (a new
 * list starts empty, a new setting at its default), so an update never trips
 * over it. What's there is never replaced. A copy with no text size is from
 * when everyone read at 1, not at the smaller size new people start with.
 */
function withDefaults(v: AppState): AppState {
  const fresh = freshGuestState(Number(v.profile.createdAt) || Date.now());
  const profile = { ...fresh.profile, textScale: 1 };
  return { ...fresh, ...v, profile: { ...profile, ...v.profile }, archive: { ...fresh.archive, ...(v.archive || {}) } };
}

function save(mode: GuestMode, s: AppState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
    if (mode) localStorage.setItem(MODE_KEY, mode);
  } catch {
    throw new GuestError(t('Couldn’t save on this phone. Free up some space and try again.'));
  }
  mem = s;
  void mirror(mode, s);
}

async function mirror(mode: GuestMode, s: AppState | null): Promise<void> {
  try {
    if (!Capacitor.isNativePlatform()) return;
    const { Preferences } = await import('@capacitor/preferences');
    if (mode && s) await Preferences.set({ key: MIRROR_KEY, value: JSON.stringify({ mode, state: s, owner: guestOwner() }) });
    else await Preferences.remove({ key: MIRROR_KEY });
  } catch {
    /* the WebView copy is still there */
  }
}

/**
 * The native mirror, for a phone whose WebView storage was cleared (iOS can,
 * under storage pressure). Puts it back and says which mode it was in.
 */
export async function recoverGuest(): Promise<GuestMode> {
  try {
    if (!Capacitor.isNativePlatform()) return null;
    const { Preferences } = await import('@capacitor/preferences');
    const { value } = await Preferences.get({ key: MIRROR_KEY });
    const v = value ? JSON.parse(value) : null;
    if (!v?.state?.profile || (v.mode !== 'on' && v.mode !== 'pending')) return null;
    if (typeof v.owner === 'string') localStorage.setItem(OWNER_KEY, v.owner);
    save(v.mode, v.state);
    return v.mode;
  } catch {
    return null;
  }
}

/**
 * Start (or resume) using Orpit on this phone. A copy left from before, say
 * entries not yet added to an account someone has since signed out of, is
 * picked up again rather than replaced.
 */
export function startGuest(now = Date.now()): AppState {
  const s = readGuestState() ?? freshGuestState(now);
  save('on', s);
  // On this phone again, it's whoever signs up from here who owns it.
  try {
    localStorage.removeItem(OWNER_KEY);
  } catch {
    /* nothing kept */
  }
  return bootGuest(now);
}

/**
 * Signed in to `owner`'s account: requests go to the server from now on; the
 * copy waits for the person's answer. Only the small keys are written (the
 * copy is already saved), so a full phone can't fail halfway here; and if it
 * did, api.ts sends a signed-in request to the server whatever the mode says.
 */
export function parkGuest(owner: string): void {
  const s = readGuestState();
  if (!s) return endGuest();
  try {
    localStorage.setItem(OWNER_KEY, owner.toLowerCase());
    localStorage.setItem(MODE_KEY, 'pending');
  } catch {
    /* see above */
  }
  void mirror('pending', s);
}

/** The entries are in the account (or there were none): forget the phone's copy. */
export function endGuest(): void {
  mem = null;
  try {
    localStorage.removeItem(MODE_KEY);
    localStorage.removeItem(STATE_KEY);
    localStorage.removeItem(OWNER_KEY);
  } catch {
    /* nothing kept */
  }
  void mirror(null, null);
}

/** The state to open the app on, with anything that fell due while it was closed (bills) applied. */
export function bootGuest(now = Date.now()): AppState {
  return guestRequest('GET', '/state', undefined, now) as AppState;
}

/** api.ts's request(), for a guest. Reads the copy, applies the request, writes it back. */
export function guestRequest(method: string, path: string, body: unknown, now = Date.now()): unknown {
  const cur = readGuestState() ?? freshGuestState(now);
  // A copy to change: the state on screen is never edited in place.
  const db = JSON.parse(JSON.stringify(cur)) as AppState;
  const out = handleGuest(db, method.toUpperCase(), path, (body && typeof body === 'object' ? body : {}) as Body, now);
  if (method.toUpperCase() !== 'GET' || path === '/state') save(guestMode() ?? 'on', db);
  return out;
}

// ---- A new phone ---------------------------------------------------------------

// What the server gives a new account (server/src/seed.ts and the users
// table's defaults), so starting here and signing up later look the same.
export function freshGuestState(now = Date.now()): AppState {
  const since = dayKey(now);
  const habit = (id: string, name: string, color: string, target: string, extra: Partial<Habit> = {}): Habit => ({
    id, name, color, target, locked: false, days: '1111111', paused: false, archived: false, why: null, cue: null, reminderTime: null, auto: null, goal: null, since, slot: null, ...extra,
  });
  return {
    profile: {
      name: '', email: '', theme: 'dark', reminders: true, haptics: true, onboarded: true, currency: 'EGP', avatar: null, layout: null,
      reminderTime: null, reminderTz: null, claimedBadges: [], accent: 'indigo', skin: 'classic', sections: null, sectionLock: false,
      modules: null, textScale: TEXT_DEFAULT, windDown: false, shareUsage: true, emailVerified: false, introDone: false, tourPhone: false, tipsSeen: [], tipsOn: true, createdAt: now,
    },
    habits: [
      habit('1', 'Daily Check-In', 'indigo', 'Daily', { locked: true }),
      habit('2', 'Steps', 'emerald', 'Daily', { auto: 'steps', goal: STEP_GOAL }),
      habit('3', 'Drink water', 'blue', 'Daily'),
      habit('4', 'Walk', 'teal', 'Daily'),
      habit('5', 'Train', 'coral', '5 / week'),
      habit('6', 'Read', 'indigo', 'Daily'),
    ],
    checkins: [],
    wCats: [
      { id: '7', name: 'Push', color: 'coral' },
      { id: '8', name: 'Pull', color: 'indigo' },
      { id: '9', name: 'Legs', color: 'teal' },
      { id: '10', name: 'Run', color: 'blue' },
    ],
    workouts: [],
    nights: [],
    txns: [],
    accounts: [{ id: '11', name: 'Cash', type: 'Cash', color: 'emerald', opening: 0, smsLinks: [] }],
    fcats: [
      { id: '12', name: 'Food', icon: 'food', color: 'coral', kind: 'expense' },
      { id: '13', name: 'Transport', icon: 'car', color: 'blue', kind: 'expense' },
      { id: '14', name: 'Housing', icon: 'home', color: 'indigo', kind: 'expense' },
      { id: '15', name: 'Fun', icon: 'star', color: 'teal', kind: 'expense' },
      { id: '16', name: 'Health', icon: 'heart', color: 'danger', kind: 'expense' },
      { id: '17', name: 'Shopping', icon: 'bag', color: 'coral', kind: 'expense' },
      { id: '18', name: 'Salary', icon: 'cash', color: 'emerald', kind: 'income' },
      { id: '19', name: 'Freelance', icon: 'laptop', color: 'emerald', kind: 'income' },
      { id: '20', name: 'Other', icon: 'other', color: 'blue', kind: 'income' },
    ],
    budgets: [],
    goals: [],
    recurring: [],
    counters: [],
    countLogs: [],
    milestones: [],
    todoLists: [],
    todos: [],
    wTemplates: [],
    exercises: [],
    body: [],
    steps: [],
    reflections: [],
    pages: [],
    archive: { workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0, txnSum: 0, activeDays: 0, earliestTs: null, accSums: {}, windowDays: 400 },
  };
}

// ---- The stand-in for the server ------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */
type Body = Record<string, any>;
/**
 * What the guest copy keeps beside the app state: health entries deleted here,
 * so a sync doesn't bring them back, and each page of Notes in full (the state
 * carries only their outlines, as the server's does).
 */
export type Db = AppState & { healthIgnored?: string[]; nextId?: number; pageDocs?: Record<string, Page> };

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const CLOCK = /^\d{2}:\d{2}$/;
const str = (v: unknown, def = '') => (v == null ? def : String(v));
const text = (v: unknown, max = 500) => (v ? String(v).trim().slice(0, max) || null : null);
const numOr = (v: unknown, def = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : def);
const tsOf = (v: unknown, now: number) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : now);
const fail = (msg: string): never => {
  throw new GuestError(serverError(msg));
};

/** The due date someone picked, and the day of the month it aims for from then on; null when none was sent. */
function dueFields(b: Body, now: number): { nextTs: number; dueDay: number } | null {
  if (b.nextTs == null || b.nextTs === '') return null;
  const ms = Number(b.nextTs);
  if (!Number.isFinite(ms) || ms < now - 32 * 86_400_000) fail('Pick a date');
  return { nextTs: ms, dueDay: new Date(ms).getDate() };
}

/** Every list with ids, for the next free one. */
const ID_LISTS = ['habits', 'wCats', 'workouts', 'nights', 'txns', 'accounts', 'fcats', 'budgets', 'goals', 'recurring', 'counters', 'countLogs', 'milestones', 'todoLists', 'todos', 'wTemplates'] as const;
// Numeric like the server's, so nothing that checks an id's shape treats these differently.
// Never reused, like a database sequence: a deleted row's id coming back on
// the next new one would inherit anything that still points at it (a txn's
// recurringId, say).
function newId(db: Db): string {
  let max = 0;
  for (const k of ID_LISTS) for (const x of (db[k] as { id: string }[]) || []) max = Math.max(max, Number(x.id) || 0);
  const id = Math.max(max + 1, db.nextId || 0);
  db.nextId = id + 1;
  return String(id);
}

// URL segment → the list it edits, for the plain add / edit / delete endpoints.
const LISTS: Record<string, keyof AppState> = {
  categories: 'wCats',
  fcats: 'fcats',
  budgets: 'budgets',
  goals: 'goals',
  recurring: 'recurring',
  counters: 'counters',
  milestones: 'milestones',
};

/** Shape a row for a list the way the server would store it; null fields left out are filled. */
function shape(db: Db, key: keyof AppState, b: Body, now: number): Record<string, unknown> {
  const name = str(b.name).trim();
  switch (key) {
    case 'wCats':
      if (!name) fail('Name required');
      return { name, color: str(b.color, 'coral') };
    case 'fcats':
      if (!name) fail('Name required');
      return { name, icon: str(b.icon, 'other'), color: str(b.color, 'coral'), kind: b.kind === 'income' ? 'income' : 'expense' };
    case 'budgets': {
      const cat = str(b.cat).trim();
      if (!cat) fail('Category required');
      return { cat, limit: numOr(b.limit), rollover: !!b.rollover };
    }
    case 'goals':
      if (!name) fail('Name required');
      return {
        name, target: numOr(b.target), current: numOr(b.current), color: str(b.color, 'indigo'), dueTs: b.dueTs ? Number(b.dueTs) : null,
        accId: db.accounts.some((a) => a.id === str(b.accId)) ? str(b.accId) : null,
      };
    case 'recurring':
      if (!name) fail('Name required');
      return { name, cat: str(b.cat, 'Other'), accId: b.accId ? str(b.accId) : null, amount: numOr(b.amount), freq: ['Weekly', 'Monthly', 'Yearly'].includes(b.freq) ? b.freq : 'Monthly', income: !!b.income };
    case 'counters':
      if (!name) fail('Name required');
      return { name, unit: str(b.unit, 'count'), color: str(b.color, 'indigo'), icon: str(b.icon, 'tally'), step: numOr(b.step, 1) || 1 };
    case 'milestones': {
      if (!name) fail('Name required');
      const since = str(b.since);
      if (!DATE_ONLY.test(since)) fail('Pick a date');
      return { name: name.slice(0, 60), since, color: str(b.color, 'indigo'), icon: str(b.icon, 'star') };
    }
  }
  void now;
  return {};
}

/** A transaction as POST/PATCH /api/txns store it. */
function txnFields(db: Db, b: Body, prev?: Txn) {
  const amt = Number(b.amount);
  if (!amt) fail('Amount required');
  let toAccId: string | null = b.toAccId ? str(b.toAccId) : null;
  if (toAccId) {
    const from = b.accId ? str(b.accId) : null;
    if (!from) fail('A transfer needs an account to move money from');
    if (from === toAccId) fail('Pick two different accounts');
    if (![from, toAccId].every((id) => db.accounts.some((a) => a.id === id))) fail('Account not found');
  } else toAccId = null;
  // Only a new entry can be a balance correction (as on the server).
  const adjust = !prev && !toAccId && !!b.adjust;
  const income = !toAccId && !adjust && !!b.income;
  const refund = !toAccId && !adjust && !income && !!b.refund;
  const cat = toAccId ? 'Transfer' : adjust ? 'Adjustment' : str(b.cat || 'Other');
  return {
    name: str(b.name || cat),
    cat,
    amount: adjust ? amt : income || refund ? Math.abs(amt) : -Math.abs(amt),
    income,
    accId: b.accId ? str(b.accId) : null,
    toAccId,
    adjust: prev ? prev.adjust : adjust,
    note: b.note ? str(b.note) : null,
  };
}

/** What an entry does to an account's balance (lib/ledger's accountBalance). */
const effectOn = (id: string, x: Txn) => (x.accId === id ? x.amount : 0) + (x.toAccId === id ? Math.abs(x.amount) : 0);

const stepsHabitOf = (db: Db) => db.habits.find((h) => h.auto === 'steps');

type GuestNight = Night & { edited?: boolean; ticked?: boolean };
/** The time of day a request sent, on the clock face. */
const clock = (v: unknown): number | null => {
  const h = v == null || v === '' ? NaN : Number(v);
  return !Number.isFinite(h) ? null : h >= 0 && h < 24 ? h : ((h % 24) + 24) % 24;
};
const sleepHabitOf = (db: Db) => db.habits.find((h) => h.auto === 'sleep');
const lately = (db: Db, now: number) => (db.nights as GuestNight[]).filter((n) => n.ts > now - 36 * 3_600_000);

/** Tick the Sleep habit for nights that reached the goal, each once (server's autoTickSleep). */
function autoTickSleep(db: Db, nights: GuestNight[], recheck = false): void {
  const h = sleepHabitOf(db);
  if (!h || h.paused || h.archived) return;
  const goal = sleepGoal(db);
  for (const n of nights) {
    const made = !isNap(n) && metGoal(n.hours, goal);
    const day = dayKey(n.ts);
    if (made && !n.ticked) {
      if (day >= (h.since || '') && h.days[new Date(n.ts).getDay()] === '1' && !db.checkins.some((c) => c.habitId === h.id && c.day === day)) db.checkins.push({ habitId: h.id, day });
      n.ticked = true;
    } else if (!made && n.ticked && !recheck) {
      db.checkins = db.checkins.filter((c) => c.habitId !== h.id || c.day !== day);
      n.ticked = false;
    }
  }
}

/** Tick the Steps habit on days that reached its goal and haven't had their chance (server's autoTickSteps). */
function autoTickSteps(db: Db): string[] {
  const h = stepsHabitOf(db);
  if (!h || h.paused || h.archived || !h.goal) return [];
  const ticked: string[] = [];
  for (const s of (db.steps || []) as (StepDay & { ticked?: boolean })[]) {
    if (s.ticked || s.count < h.goal || (h.since && s.day < h.since)) continue;
    if (h.days[new Date(`${s.day}T12:00:00Z`).getUTCDay()] === '1' && !db.checkins.some((c) => c.habitId === h.id && c.day === s.day)) {
      db.checkins.push({ habitId: h.id, day: s.day });
      ticked.push(s.day);
    }
    s.ticked = true;
  }
  return ticked;
}

const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/**
 * Bills and income that fell due become entries, unless one that matches is
 * already there (the server's postRecurring, without bank messages to wait for).
 */
function postDueRecurring(db: Db, now: number): void {
  const DAY = 86_400_000;
  for (const r of db.recurring) {
    if (r.nextTs == null || r.nextTs > now) continue;
    let next = r.nextTs;
    for (let guard = 0; next <= now && guard < 60; guard++) {
      const amt = Math.abs(Number(r.amount)) || 0;
      const paid = db.txns.find(
        (x) =>
          !x.toAccId && !x.adjust && !x.recurringId && x.income === !!r.income &&
          Math.abs(x.amount) >= amt * 0.9 && Math.abs(x.amount) <= amt * 1.1 && Math.abs(x.ts - next) <= 5 * DAY &&
          (x.cat === r.cat || squash(x.name).includes(squash(r.name)) || squash(r.name).includes(squash(x.name)))
      );
      if (paid) paid.recurringId = r.id;
      else
        db.txns.push({
          id: newId(db), name: r.name, cat: r.cat, amount: r.income ? amt : -amt, income: !!r.income, accId: r.accId, toAccId: null, adjust: false,
          note: 'Recurring', photo: false, review: false, auto: false, recurringId: r.id, ts: next,
        });
      r.dueDay ??= new Date(next).getDate();
      next = nextDue(next, r.freq, r.dueDay);
    }
    r.nextTs = next;
  }
}

/** Lists in the order the server sends them. */
function tidy(db: Db): void {
  const newest = (a: { ts: number }, b: { ts: number }) => b.ts - a.ts;
  db.habits = pinnedFirst(db.habits);
  db.workouts.sort(newest);
  db.nights.sort(newest);
  db.txns.sort(newest);
  db.countLogs.sort(newest);
  db.recurring.sort((a, b) => (a.nextTs ?? Infinity) - (b.nextTs ?? Infinity));
  db.todos.sort((a, b) => a.sort - b.sort || Number(a.id) - Number(b.id));
  (db.steps || []).sort((a, b) => (a.day < b.day ? -1 : 1));
  (db.reflections || []).sort((a, b) => (a.day < b.day ? 1 : -1));
  db.pages = Object.values(db.pageDocs || {}).map(pageMeta).sort((a, b) => (a.day < b.day ? 1 : -1));
}

/**
 * One request, applied to `db` in place. Returns what the server would answer:
 * the whole state for nearly everything. Exported for the tests.
 */
export function handleGuest(db: Db, method: string, path: string, b: Body, now = Date.now()): unknown {
  const p = path.split('?')[0].split('/').filter(Boolean); // e.g. ['habits', '3', 'toggle']
  const done = (extra?: Record<string, unknown>) => {
    postDueRecurring(db, now);
    tidy(db);
    // The pages in full stay in the copy; the app gets their outlines, as from the server.
    return { ...db, pageDocs: undefined, ...extra };
  };
  const find = <T extends { id: string }>(list: T[], id: string, missing: string): T => list.find((x) => x.id === id) ?? fail(missing);
  const route = `${method} /${p.map((s, i) => (i === 1 && /^\d+$/.test(s) ? ':id' : s)).join('/')}`;
  const id = p[1];

  // ---- The evening reflection and the notes journal: one of each per day ----
  if ((p[0] === 'reflections' || p[0] === 'pages') && p.length === 2) {
    const day = p[1];
    if (!DATE_ONLY.test(day)) fail('Pick a date');
    if (p[0] === 'reflections') {
      if (method !== 'PUT' && method !== 'DELETE') throw new AccountNeededError();
      db.reflections = (db.reflections || []).filter((r) => r.day !== day);
      if (method === 'PUT') {
        const e = savedEntry(entryOf(b as Partial<Reflection>));
        if (hasEntry(e)) db.reflections.push({ day, ...e, ts: now });
      }
      return done();
    }
    const docs = (db.pageDocs ||= {});
    // A day with no page answers null, where the server says 404.
    if (method === 'GET') return docs[day] ?? null;
    if (method === 'PUT') {
      const page = cleanPage(day, b as Partial<Page>, now);
      if (isBlank(page)) delete docs[day];
      else docs[day] = page;
      return done();
    }
    if (method === 'DELETE') {
      delete docs[day];
      return done();
    }
  }

  // Workouts, routines, own exercises and the body log. Deleting a workout is
  // below, with the note of it that keeps the watch from bringing it back.
  const fit = route === 'DELETE /workouts/:id' ? null : fitnessRequest(db, method, path, b, now, () => newId(db));
  if (fit) {
    if (fit.error) fail(fit.error);
    Object.assign(db, fit.patch);
    if (!fit.json) return done(fit.extra);
    return fit.patch ? { ...(fit.json as object), state: done() } : fit.json;
  }

  switch (route) {
    case 'GET /state':
      return done();
    case 'GET /export':
      postDueRecurring(db, now);
      return toBackup(db, now);
    // A receipt needs an account to be kept in, so there are none here.
    case 'GET /export/receipts':
      return { receipts: [], next: null };

    case 'PATCH /me': {
      const pr = db.profile;
      if (typeof b.name === 'string') pr.name = b.name.trim();
      if (['light', 'dark', 'system'].includes(b.theme)) pr.theme = b.theme;
      if (typeof b.reminders === 'boolean') pr.reminders = b.reminders;
      if (typeof b.haptics === 'boolean') pr.haptics = b.haptics;
      if (typeof b.currency === 'string' && /^[A-Z]{3}$/.test(b.currency)) pr.currency = b.currency;
      if (b.avatar === null || (typeof b.avatar === 'string' && b.avatar.startsWith('data:image/'))) pr.avatar = b.avatar;
      if (typeof b.layout === 'string') pr.layout = b.layout.slice(0, 4000);
      if (b.reminderTime === null || (typeof b.reminderTime === 'string' && CLOCK.test(b.reminderTime))) pr.reminderTime = b.reminderTime;
      if (typeof b.reminderTz === 'string' && b.reminderTz.length < 64) pr.reminderTz = b.reminderTz;
      if (Array.isArray(b.claimedBadges)) pr.claimedBadges = b.claimedBadges.filter((x: unknown) => typeof x === 'string').slice(0, 200);
      if (typeof b.introDone === 'boolean') pr.introDone = b.introDone;
      if (typeof b.tourPhone === 'boolean') pr.tourPhone = b.tourPhone;
      Object.assign(pr, tipsAfter(pr, b));
      if (Number.isFinite(Number(b.textScale)) && b.textScale !== null) pr.textScale = Math.min(1.4, Math.max(0.85, Number(b.textScale)));
      if (typeof b.windDown === 'boolean') pr.windDown = b.windDown;
      if (typeof b.shareUsage === 'boolean') pr.shareUsage = b.shareUsage;
      if (typeof b.accent === 'string' && b.accent.length < 20) pr.accent = b.accent;
      if (typeof b.skin === 'string') pr.skin = b.skin;
      if (b.sections === null || Array.isArray(b.sections)) pr.sections = b.sections;
      if (typeof b.sectionLock === 'boolean') pr.sectionLock = b.sectionLock;
      if (b.fitness !== undefined) pr.fitness = cleanFitness(b.fitness) ?? pr.fitness;
      if (b.sleep !== undefined) {
        pr.sleep = cleanSleep(b.sleep) ?? pr.sleep;
        autoTickSleep(db, lately(db, now), true);
      }
      if (Array.isArray(b.modules)) pr.modules = b.modules.filter((x: unknown) => typeof x === 'string').slice(0, 20);
      else if (b.modules === null) pr.modules = null;
      return done();
    }

    case 'POST /reset': {
      // Every entry goes; the person's settings stay, as on the server.
      const fresh = freshGuestState(now);
      // The habit a workout ticked is gone with the rest.
      Object.assign(db, { ...fresh, profile: { ...db.profile, ...(db.profile.fitness ? { fitness: { ...db.profile.fitness, habitId: null } } : {}) }, healthIgnored: [], pageDocs: {} });
      return done();
    }

    // ---- Habits ----
    case 'POST /habits': {
      const steps = b.auto === 'steps';
      const sleep = b.auto === 'sleep';
      const name = str(b.name || (steps ? 'Steps' : sleep ? 'Sleep' : '')).trim();
      if (!name) fail('Name required');
      if ((steps && stepsHabitOf(db)) || (sleep && sleepHabitOf(db))) return done();
      db.habits.push({
        id: newId(db), name, color: str(b.color || (steps ? 'emerald' : sleep ? 'purple' : 'teal')), target: str(b.target || 'Daily'),
        locked: false, days: /^[01]{7}$/.test(b.days) ? b.days : '1111111', paused: false, archived: false,
        why: b.why ? str(b.why).slice(0, 300) : null, cue: text(b.cue, 120), reminderTime: CLOCK.test(b.reminderTime) ? b.reminderTime : null,
        auto: steps ? 'steps' : sleep ? 'sleep' : null, goal: steps ? stepGoal(b.goal) : null, since: dayKey(now), slot: steps || sleep ? null : b.slot ? str(b.slot) : null,
      });
      if (steps) {
        for (const s of (db.steps || []) as (StepDay & { ticked?: boolean })[]) if (s.day >= dayKey(now - 86_400_000)) s.ticked = false;
        autoTickSteps(db);
      }
      if (sleep) {
        const recent = lately(db, now);
        for (const n of recent) n.ticked = false;
        autoTickSleep(db, recent);
      }
      return done();
    }
    case 'PATCH /habits/order': {
      const ids: string[] = Array.isArray(b.ids) ? b.ids.map(String) : [];
      const at = (h: Habit) => (ids.includes(h.id) ? ids.indexOf(h.id) : Infinity);
      db.habits = [...db.habits].sort((x, y) => at(x) - at(y));
      return done();
    }
    case 'PATCH /habits/:id': {
      const name = str(b.name).trim();
      if (!name) fail('Name required');
      const h = find(db.habits, id, 'Habit not found');
      if (h.locked) fail('This habit is permanent and can’t be edited');
      if (h.auto === 'steps' && ((b.paused && !h.paused) || (b.archived && !h.archived))) fail('This habit is permanent and can’t be paused');
      Object.assign(h, {
        name, color: str(b.color || 'teal'), target: str(b.target || 'Daily'), days: /^[01]{7}$/.test(b.days) ? b.days : '1111111',
        why: b.why ? str(b.why).slice(0, 300) : null, reminderTime: CLOCK.test(b.reminderTime) ? b.reminderTime : null,
        paused: !!b.paused, archived: !!b.archived, cue: text(b.cue, 120),
        goal: h.auto === 'steps' ? (b.goal === undefined ? h.goal : stepGoal(b.goal)) : null,
        // An edit from before times of day leaves the habit where it was.
        slot: b.slot === undefined ? h.slot ?? null : b.slot ? str(b.slot) : null,
      });
      if (h.auto === 'steps') autoTickSteps(db);
      return done();
    }
    case 'DELETE /habits/:id': {
      if (db.habits.some((h) => h.id === id && isPinned(h))) fail('This habit is permanent and can’t be deleted');
      db.habits = db.habits.filter((h) => h.id !== id);
      db.checkins = db.checkins.filter((c) => c.habitId !== id);
      return done();
    }
    case 'POST /habits/:id/toggle': {
      find(db.habits, id, 'Habit not found');
      const day = DATE_ONLY.test(b.day) ? b.day : dayKey(now);
      const had = db.checkins.some((c) => c.habitId === id && c.day === day);
      // `done` sets the day; without it, a flip (as on the server).
      const want = typeof b.done === 'boolean' ? b.done : !had;
      if (want !== had) db.checkins = want ? [...db.checkins, { habitId: id, day }] : db.checkins.filter((c) => !(c.habitId === id && c.day === day));
      return done();
    }
    case 'POST /steps': {
      const rows: any[] = Array.isArray(b.days) ? b.days.slice(0, 62) : [];
      db.steps = db.steps || [];
      for (const r of rows) {
        const day = str(r?.day);
        const count = Math.round(Number(r?.count));
        if (!DATE_ONLY.test(day) || !Number.isFinite(count) || count < 0 || count > 200_000) continue;
        const source = r?.source ? str(r.source).slice(0, 40) : null;
        const have = db.steps.find((s) => s.day === day);
        if (have) Object.assign(have, { count, source: source ?? have.source });
        else db.steps.push({ day, count, source });
      }
      return done({ ticked: autoTickSteps(db) });
    }

    // ---- Workouts and sleep ----
    case 'DELETE /workouts/:id':
    case 'DELETE /nights/:id': {
      const key = p[0] as 'workouts' | 'nights';
      const gone = (db[key] as { id: string; ts: number; extId?: string; ticked?: boolean }[]).find((x) => x.id === id);
      if (gone?.extId) db.healthIgnored = [...(db.healthIgnored || []), gone.extId];
      // The tick a night earned goes with it.
      if (key === 'nights' && gone?.ticked) db.checkins = db.checkins.filter((c) => c.habitId !== sleepHabitOf(db)?.id || c.day !== dayKey(gone.ts));
      (db as any)[key] = (db[key] as { id: string }[]).filter((x) => x.id !== id);
      return done();
    }
    case 'POST /nights': {
      const hours = Number(b.hours);
      const quality = Math.round(Number(b.quality ?? 0));
      const ts = tsOf(b.ts, now);
      if (!(hours > 0 && hours <= 24)) fail('Hours must be between 0 and 24');
      if (!(quality >= 0 && quality <= 10)) fail('Quality must be between 0 and 10');
      if (ts > now + 10 * 60_000) fail('That night hasn’t ended yet');
      const bedH = clock(b.bedH);
      const nap = typeof b.nap === 'boolean' ? b.nap : isNap({ hours, bedH });
      const extId = str(b.extId) || null;
      if (extId) {
        db.healthIgnored = (db.healthIgnored || []).filter((x) => x !== extId);
        if (db.nights.some((x) => x.extId === extId)) return done();
      }
      const same = sameNight(db.nights, ts, nap);
      if (same && b.quick === true && same.source && isMeasured(same)) {
        if (quality) Object.assign(same, { quality, rated: true });
      } else {
        const night = {
          hours, quality, bedH, wakeH: clock(b.wakeH), ts, nap, stages: cleanStages(b.stages), source: b.source ? str(b.source).slice(0, 40) : (same?.source ?? null), extId: extId ?? same?.extId ?? null,
          asleep: typeof b.asleep === 'boolean' ? b.asleep : same?.source ? false : (same?.asleep ?? false), rated: typeof b.rated === 'boolean' ? b.rated : true,
        };
        if (same) Object.assign(same, night, { note: text(b.note) ?? same.note, edited: true });
        else db.nights.push({ id: newId(db), ...night, note: text(b.note) });
      }
      autoTickSleep(db, same ? [same] : db.nights.slice(-1));
      return done();
    }
    case 'PATCH /nights/:id': {
      const hours = Number(b.hours);
      const quality = Math.round(Number(b.quality));
      if (!Number.isFinite(hours) || hours < 0 || hours > 24) fail('Hours must be between 0 and 24');
      if (!Number.isFinite(quality) || quality < 0 || quality > 10) fail('Quality must be between 0 and 10');
      const n = find(db.nights as GuestNight[], id, 'That night is gone');
      const ts = b.ts != null ? tsOf(b.ts, n.ts) : n.ts;
      if (ts > now + 10 * 60_000) fail('That night hasn’t ended yet');
      const bedH = clock(b.bedH);
      const wakeH = clock(b.wakeH);
      const moved = Math.abs(hours - n.hours) > 0.005 || Math.abs((bedH ?? -9) - (n.bedH ?? -9)) > 0.01 || Math.abs((wakeH ?? -9) - (n.wakeH ?? -9)) > 0.01;
      Object.assign(n, {
        hours, quality, bedH, wakeH, note: text(b.note), ts, edited: n.edited || moved,
        nap: typeof b.nap === 'boolean' ? b.nap : n.nap, asleep: typeof b.asleep === 'boolean' ? b.asleep : n.asleep,
        rated: typeof b.rated === 'boolean' ? b.rated : quality !== n.quality ? true : n.rated,
      });
      autoTickSleep(db, [n]);
      return done();
    }
    case 'POST /health/import': {
      const ignored = new Set(db.healthIgnored || []);
      const out = { nights: 0, workouts: 0, skipped: 0 };
      const ext = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 200 && !ignored.has(v);
      const have = (list: { id: string; extId?: string | null }[], e: string) => list.some((x) => x.extId === e);
      const slept: GuestNight[] = [];
      for (const n of Array.isArray(b.nights) ? b.nights.slice(0, 400) : []) {
        const ts = Number(n.ts);
        const hours = Math.round(Number(n.hours) * 100) / 100;
        const quality = n.quality == null ? 0 : Math.round(Number(n.quality));
        if (!ext(n.extId) || !Number.isFinite(ts) || ts > now + 10 * 60_000 || !(hours > 0 && hours < 24) || !(quality >= (n.quality == null ? 0 : 1) && quality <= 10)) {
          out.skipped++;
          continue;
        }
        const bedH = clock(n.bedH);
        const nap = typeof n.nap === 'boolean' ? n.nap : isNap({ hours, bedH });
        const night = { hours, bedH, wakeH: clock(n.wakeH), ts, nap, asleep: n.asleep !== false, stages: cleanStages(n.stages) };
        const own = (db.nights as GuestNight[]).find((x) => x.extId === n.extId);
        if (own) {
          // Follows the device until its times are put right by hand (server/src/sleep.ts).
          if (own.edited === false && (hours > own.hours + 0.05 || ts > own.ts + 60_000 || (night.stages && !own.stages)))
            slept.push(Object.assign(own, night, { stages: night.stages ?? own.stages }, feelOf(own) ? {} : { quality }));
          continue;
        }
        const same = sameNight(db.nights as GuestNight[], ts, nap);
        const whose = { source: str(n.source || 'Health Connect').slice(0, 40), extId: n.extId, edited: false };
        if (!same) db.nights.push({ id: newId(db), ...night, ...whose, quality, rated: false, note: null } as GuestNight);
        else if (night.asleep && (!same.source || !isMeasured(same))) {
          const said = feelOf(same) != null;
          Object.assign(same, night, whose, { rated: said, quality: said ? same.quality : quality });
        } else {
          out.skipped++;
          continue;
        }
        slept.push(same ?? db.nights[db.nights.length - 1]);
        out.nights++;
      }
      autoTickSleep(db, slept);
      for (const w of Array.isArray(b.workouts) ? b.workouts.slice(0, 400) : []) {
        const ts = Number(w.ts);
        const dur = Math.round(Number(w.dur));
        const name = str(w.name).trim().slice(0, 60);
        // A workout logged by hand around the same time is the same session.
        if (!ext(w.extId) || have(db.workouts, w.extId) || !Number.isFinite(ts) || !(dur >= 1 && dur <= 1440) || !name || db.workouts.some((x) => x.ts >= ts - 45 * 60_000 && x.ts <= ts + (dur + 45) * 60_000)) {
          if (ext(w.extId) && !have(db.workouts, w.extId) && Number.isFinite(ts) && dur >= 1) db.workouts = joinWatch(db.workouts, { ts, dur, kcal: Number(w.kcal) || null, dist: w.dist ? str(w.dist).slice(0, 20) : null, extId: w.extId });
          out.skipped++;
          continue;
        }
        const kcal = w.kcal == null || !Number.isFinite(Number(w.kcal)) ? null : Math.max(0, Math.min(20000, Math.round(Number(w.kcal))));
        db.workouts.push({
          id: newId(db), name, catId: w.catId != null && db.wCats.some((c) => c.id === str(w.catId)) ? str(w.catId) : null, dur, dist: w.dist ? str(w.dist).slice(0, 20) : null,
          kcal, intensity: null, note: null, sets: null, source: str(w.source || 'Health Connect').slice(0, 40), ts, extId: w.extId,
        } as AppState['workouts'][number]);
        out.workouts++;
      }
      return done({ imported: out });
    }

    // ---- Money ----
    case 'POST /txns':
      db.txns.push({ id: newId(db), ...txnFields(db, b), photo: false, review: false, auto: false, ts: tsOf(b.ts, now) });
      return done();
    case 'PATCH /txns/:id': {
      const x = find(db.txns, id, 'Not found');
      Object.assign(x, txnFields(db, b, x), { review: false, auto: false, ts: tsOf(b.ts, x.ts) });
      return done();
    }
    case 'DELETE /txns/:id':
      db.txns = db.txns.filter((x) => x.id !== id);
      return done();
    case 'POST /txns/delete': {
      const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String));
      db.txns = db.txns.filter((x) => !ids.has(x.id));
      return done();
    }
    case 'POST /txns/reviewed':
    case 'POST /txns/recat': {
      const ids = new Set((Array.isArray(b.ids) ? b.ids : []).map(String));
      for (const x of db.txns) if (ids.has(x.id)) Object.assign(x, { review: false }, p[1] === 'recat' ? { cat: str(b.cat), auto: false } : {});
      return done();
    }
    case 'POST /accounts': {
      const name = str(b.name).trim();
      if (!name) fail('Name required');
      db.accounts.push({ id: newId(db), name, type: str(b.type || 'Bank'), color: str(b.color || 'blue'), opening: numOr(b.opening), smsLinks: [] });
      return done();
    }
    case 'PATCH /accounts/:id': {
      const name = str(b.name).trim();
      if (!name) fail('Name required');
      const a = find(db.accounts, id, 'Account not found');
      Object.assign(a, { name, type: str(b.type || 'Bank'), color: str(b.color || 'blue'), opening: numOr(b.opening) });
      // "It's 12,400 right now". The server keeps that as an anchor; here it
      // becomes the opening balance that gives the same figure today, which is
      // also the one thing the import (and so a later account) can carry.
      if (b.balanceNow != null && Number.isFinite(Number(b.balanceNow))) {
        a.smsBalance = null;
        a.smsBalanceTs = null;
        a.opening = Math.round((Number(b.balanceNow) - db.txns.reduce((sum, x) => sum + effectOn(a.id, x), 0)) * 100) / 100;
      }
      return done();
    }
    case 'POST /accounts/:id/merge': {
      const into = str(b.into);
      if (!into || into === id) fail('Pick another account');
      const src = find(db.accounts, id, 'Account not found');
      const dst = find(db.accounts, into, 'Account not found');
      db.txns = db.txns
        .filter((x) => !((x.accId === id && x.toAccId === into) || (x.accId === into && x.toAccId === id)))
        .map((x) => ({ ...x, accId: x.accId === id ? into : x.accId, toAccId: x.toAccId === id ? into : x.toAccId }));
      for (const r of db.recurring) if (r.accId === id) r.accId = into;
      for (const g of db.goals) if (g.accId === id) g.accId = into;
      dst.opening = (Number(src.opening) || 0) + (Number(dst.opening) || 0);
      db.accounts = db.accounts.filter((a) => a.id !== id);
      return done();
    }
    case 'POST /accounts/:id/unlink':
      return done();
    case 'DELETE /accounts/:id':
      // A transfer with one end gone would read as spending; ordinary entries keep their history.
      db.txns = db.txns.filter((x) => !(x.toAccId && (x.accId === id || x.toAccId === id))).map((x) => (x.accId === id ? { ...x, accId: null } : x));
      for (const r of db.recurring) if (r.accId === id) r.accId = null;
      for (const g of db.goals) if (g.accId === id) g.accId = null;
      db.accounts = db.accounts.filter((a) => a.id !== id);
      return done();
    case 'DELETE /categories/:id': {
      if (db.wCats.length <= 1) fail('Keep at least one category');
      const fallback = db.wCats.find((c) => c.id !== id)!.id;
      for (const w of db.workouts) if (w.catId === id) w.catId = fallback;
      for (const r of db.wTemplates) if (r.catId === id) r.catId = fallback;
      db.wCats = db.wCats.filter((c) => c.id !== id);
      return done();
    }
    case 'POST /recurring':
      db.recurring.push({ id: newId(db), ...(shape(db, 'recurring', b, now) as any), ...(dueFields(b, now) ?? { nextTs: now + 30 * 86_400_000, dueDay: null }) });
      return done();
    case 'PATCH /recurring/:id': {
      const r = db.recurring.find((x) => x.id === id);
      if (r) {
        const next = shape(db, 'recurring', b, now) as unknown as typeof r;
        // Another rhythm starts from the date it stands on; a date they picked is the day it aims for.
        Object.assign(r, next.freq === r.freq ? {} : { dueDay: null }, next, dueFields(b, now));
      }
      return done();
    }

    // Entries, budgets and bills hold the category's name, so they follow it.
    case 'POST /fcats':
    case 'PATCH /fcats/:id': {
      const f = shape(db, 'fcats', b, now) as unknown as AppState['fcats'][number];
      const was = method === 'PATCH' ? find(db.fcats, id, 'Not found') : null;
      if ((!was || was.name !== f.name || was.kind !== f.kind) && db.fcats.some((c) => c !== was && c.kind === f.kind && c.name.toLowerCase() === f.name.toLowerCase()))
        fail('You already have a category with that name');
      if (!was) {
        db.fcats.push({ ...f, id: newId(db) });
        return done();
      }
      if (f.name !== was.name) {
        const twin = db.fcats.some((c) => c !== was && c.name === was.name);
        const mine = (income: boolean) => !twin || income === (was.kind === 'income');
        for (const x of db.txns) if (x.cat === was.name && !x.toAccId && !x.adjust && mine(x.income)) x.cat = f.name;
        for (const r of db.recurring) if (r.cat === was.name && mine(!!r.income)) r.cat = f.name;
        if (mine(false)) for (const x of db.budgets) if (x.cat === was.name) x.cat = f.name;
      }
      Object.assign(was, f);
      return done();
    }

    // ---- Counters and tasks ----
    case 'POST /counters/:id/log': {
      const amount = Number(b.amount);
      if (!Number.isFinite(amount) || amount === 0) fail('Add an amount');
      find(db.counters, id, 'Counter not found');
      db.countLogs.push({ id: newId(db), counterId: id, amount, ts: tsOf(b.ts, now) });
      return done();
    }
    case 'DELETE /counters/:id':
      db.counters = db.counters.filter((c) => c.id !== id);
      db.countLogs = db.countLogs.filter((l) => l.counterId !== id);
      return done();
    case 'POST /todo-lists': {
      const name = str(b.name).trim().slice(0, 40);
      if (!name) fail('Name the list');
      if (db.todoLists.length >= 50) fail('That’s as many lists as Orpit keeps');
      db.todoLists.push({ id: newId(db), name, color: str(b.color || 'indigo').slice(0, 20), icon: str(b.icon || 'check').slice(0, 20) });
      return done();
    }
    case 'PATCH /todo-lists/order':
    case 'PATCH /todos/order': {
      const ids: string[] = Array.isArray(b.ids) ? b.ids.map(String) : [];
      if (p[0] === 'todos') for (const x of db.todos) x.sort = ids.includes(x.id) ? ids.indexOf(x.id) : x.sort;
      else db.todoLists = [...db.todoLists].sort((x, y) => (ids.includes(x.id) ? ids.indexOf(x.id) : Infinity) - (ids.includes(y.id) ? ids.indexOf(y.id) : Infinity));
      return done();
    }
    case 'PATCH /todo-lists/:id': {
      const name = str(b.name).trim().slice(0, 40);
      if (!name) fail('Name the list');
      Object.assign(find(db.todoLists, id, 'List not found'), { name, color: str(b.color || 'indigo').slice(0, 20), icon: str(b.icon || 'check').slice(0, 20) });
      return done();
    }
    case 'DELETE /todo-lists/:id/done':
      db.todos = db.todos.filter((x) => !(x.listId === id && x.doneTs != null));
      return done();
    case 'DELETE /todo-lists/:id':
      db.todoLists = db.todoLists.filter((l) => l.id !== id);
      db.todos = db.todos.filter((x) => x.listId !== id);
      return done();
    case 'POST /todos': {
      const title = str(b.title).trim().slice(0, 200);
      if (!title) fail('Write the task');
      const listId = str(b.listId);
      find(db.todoLists, listId, 'List not found');
      const due = b.due == null || b.due === '' ? null : str(b.due);
      if (due && !DATE_ONLY.test(due)) fail('Pick a date');
      if (db.todos.length >= 5000) fail('Clear some finished tasks first');
      const sort = Math.max(-1, ...db.todos.filter((x) => x.listId === listId).map((x) => x.sort)) + 1;
      db.todos.push({ id: newId(db), listId, title, note: text(b.note, 1000), due, doneTs: null, sort, ts: now });
      return done();
    }
    case 'PATCH /todos/:id': {
      const x = find(db.todos, id, 'Task not found');
      if ('title' in b) {
        const title = str(b.title).trim().slice(0, 200);
        if (!title) fail('Write the task');
        x.title = title;
      }
      if ('note' in b) x.note = text(b.note, 1000);
      if ('due' in b) {
        const due = b.due == null || b.due === '' ? null : str(b.due);
        if (due && !DATE_ONLY.test(due)) fail('Pick a date');
        x.due = due;
      }
      if ('listId' in b && str(b.listId) !== x.listId) {
        const to = find(db.todoLists, str(b.listId), 'List not found').id;
        x.sort = Math.max(-1, ...db.todos.filter((y) => y.listId === to).map((y) => y.sort)) + 1;
        x.listId = to;
      }
      return done();
    }
    case 'POST /todos/:id/done': {
      const x = find(db.todos, id, 'Task not found');
      x.doneTs = b.done !== false ? x.doneTs ?? now : null;
      return done();
    }
    case 'DELETE /todos/:id':
      db.todos = db.todos.filter((x) => x.id !== id);
      return done();

    // Usage counts go nowhere without an account; the app's own reminders
    // replace web push on the phone and there's nothing to unsubscribe.
    case 'POST /usage':
    case 'POST /push/unsubscribe-all':
      return { ok: true };
    // A currency rate needs the server: the composer falls back to its own table.
    case 'GET /fx':
      throw new GuestError(serverError('Rates unavailable'));
  }

  // The plain lists: add, edit, delete.
  const key = LISTS[p[0]];
  if (key) {
    const list = db[key] as unknown as { id: string }[];
    if (method === 'POST' && p.length === 1) {
      list.push({ id: newId(db), ...shape(db, key, b, now) });
      return done();
    }
    if (method === 'PATCH' && id) {
      const row = list.find((x) => x.id === id);
      if (row) Object.assign(row, shape(db, key, b, now));
      return done();
    }
    if (method === 'DELETE' && id) {
      (db as any)[key] = list.filter((x) => x.id !== id);
      return done();
    }
  }

  // The rest needs the server: receipts, bank messages, the partner,
  // feedback, web push, importing a file, account security.
  throw new AccountNeededError();
}

function stepGoal(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 500 && n <= 100_000 ? n : STEP_GOAL;
}
