import type { AppState, Page, Profile } from '../types';
import type { api } from '../api';

// Moving what someone logged before signing up into their account.
//
// The phone's copy (lib/guest.ts) goes up through the server's own restore,
// POST /api/import (server/src/backup.ts): additive, matched by name, and safe
// to repeat, so a failed or half-finished upload can simply be sent again
// without anything landing twice. toBackup() writes the state in exactly the
// export format (BACKUP_VERSION 2) that restore reads.

/** server/src/backup.ts BACKUP_VERSION. */
export const BACKUP_VERSION = 2;

/** The phone's state as an Orpit export file. */
export function toBackup(s: AppState, now = Date.now()) {
  const p = s.profile;
  return {
    version: BACKUP_VERSION,
    profile: { name: p.name, email: p.email, sections: p.sections ?? null, sectionLock: !!p.sectionLock, fitness: p.fitness ?? null, sleep: p.sleep ?? null, createdAt: p.createdAt },
    habits: s.habits.map((h) => ({
      id: h.id, name: h.name, color: h.color, target: h.target, days: h.days, why: h.why ?? null, cue: h.cue ?? null,
      reminderTime: h.reminderTime ?? null, paused: !!h.paused, archived: !!h.archived, locked: !!h.locked, auto: h.auto ?? null,
      goal: h.goal ?? null, slot: h.slot ?? null, since: h.since ?? null,
      // The day it was added, at midday, so it isn't scored before then in any timezone.
      createdAt: h.since ? new Date(`${h.since}T12:00:00`).getTime() : null,
    })),
    checkins: s.checkins.map((c) => ({ habitId: c.habitId, day: c.day })),
    wCats: s.wCats.map((c) => ({ id: c.id, name: c.name, color: c.color })),
    workouts: s.workouts.map((w) => ({
      id: w.id, name: w.name, catId: w.catId, dur: w.dur, dist: w.dist, kcal: w.kcal, intensity: w.intensity, note: w.note,
      sets: w.sets, source: w.source ?? null, extId: (w as { extId?: string }).extId ?? null, routineId: w.routineId ?? null, ts: w.ts,
    })),
    nights: s.nights.map((n) => ({
      id: n.id, hours: n.hours, quality: n.quality, bedH: n.bedH, wakeH: n.wakeH, note: n.note, source: n.source ?? null,
      extId: n.extId ?? null, nap: n.nap ?? null, asleep: n.asleep ?? null, rated: n.rated ?? null, stages: n.stages ?? null, ts: n.ts,
    })),
    txns: s.txns.map((x) => ({
      id: x.id, name: x.name, cat: x.cat, amount: x.amount, income: x.income, accId: x.accId, toAccId: x.toAccId,
      adjust: !!x.adjust, note: x.note, review: !!x.review, recurringId: x.recurringId ?? null, ts: x.ts,
    })),
    // A balance someone typed ("it's 12,400 now") travels as the opening
    // balance that gives the same figure: restore only knows openings.
    accounts: s.accounts.map((a) => ({ id: a.id, name: a.name, type: a.type, color: a.color, opening: openingFor(a, s) })),
    fcats: s.fcats.map((f) => ({ id: f.id, name: f.name, icon: f.icon, color: f.color, kind: f.kind })),
    budgets: s.budgets.map((b) => ({ id: b.id, cat: b.cat, limit: b.limit, rollover: !!b.rollover })),
    goals: s.goals.map((g) => ({ id: g.id, name: g.name, target: g.target, current: g.current, color: g.color, accId: g.accId ?? null, dueTs: g.dueTs })),
    recurring: s.recurring.map((r) => ({ id: r.id, name: r.name, cat: r.cat, accId: r.accId, amount: r.amount, freq: r.freq, income: !!r.income, nextTs: r.nextTs, dueDay: r.dueDay ?? null })),
    counters: s.counters.map((c) => ({ id: c.id, name: c.name, unit: c.unit, color: c.color, icon: c.icon, step: c.step })),
    countLogs: s.countLogs.map((l) => ({ id: l.id, counterId: l.counterId, amount: l.amount, ts: l.ts })),
    milestones: s.milestones.map((m) => ({ id: m.id, name: m.name, since: m.since, color: m.color, icon: m.icon })),
    todoLists: s.todoLists.map((l) => ({ id: l.id, name: l.name, color: l.color, icon: l.icon })),
    todos: s.todos.map((x) => ({
      id: x.id, listId: x.listId, title: x.title, note: x.note, due: x.due, doneAt: x.doneTs != null ? new Date(x.doneTs).toISOString() : null, ts: x.ts,
    })),
    wTemplates: s.wTemplates.map((w) => ({
      id: w.id, name: w.name, catId: w.catId, dur: w.dur, intensity: w.intensity, items: w.items ?? null, plan: w.plan ?? null, days: w.days ?? null, note: w.note ?? null,
    })),
    exercises: (s.exercises || []).map((e) => ({ id: e.id, name: e.name, muscle: e.muscle, also: e.also, equip: e.equip, kind: e.kind, note: e.note })),
    body: (s.body || []).map((x) => ({ day: x.day, m: x.m })),
    assistantBriefs: [],
    steps: (s.steps || []).map((d) => ({ day: d.day, count: d.count, source: d.source ?? null })),
    reflections: (s.reflections || []).map((r) => ({ day: r.day, summary: r.summary, body: r.body, good: r.good ?? null, mood: r.mood ?? null })),
    // The guest copy keeps each page whole beside the state (lib/guest.ts).
    pages: Object.values((s as AppState & { pageDocs?: Record<string, Page> }).pageDocs || {}).map((p) => ({
      day: p.day, body: p.body, typeface: p.typeface, size: p.size, ink: p.ink, paper: p.paper, strokes: p.strokes,
    })),
    // Sleep and workouts from the health app that were deleted here stay deleted.
    ignored: ((s as AppState & { healthIgnored?: string[] }).healthIgnored || []).map((key) => ({ kind: 'health', key })),
    // Friends need an account, so there are no notes shared with any.
    sharedNotes: [],
    exportedAt: new Date(now).toISOString(),
  };
}

function openingFor(a: AppState['accounts'][number], s: AppState): number {
  if (a.smsBalance == null || a.smsBalanceTs == null) return a.opening || 0;
  // balance now = anchor + what came after it = opening + everything.
  const effect = (x: AppState['txns'][number]) => (x.accId === a.id ? x.amount : 0) + (x.toAccId === a.id ? Math.abs(x.amount) : 0);
  const upTo = s.txns.filter((x) => x.ts <= a.smsBalanceTs!).reduce((sum, x) => sum + effect(x), 0);
  return Math.round((Number(a.smsBalance) - upTo - (s.archive?.accSums?.[a.id] || 0)) * 100) / 100;
}

// What every new account starts with (server/src/seed.ts): having only these
// is having nothing of one's own yet.
const SEED = {
  habits: ['Daily Check-In', 'Steps', 'Drink water', 'Walk', 'Train', 'Read'],
  wCats: ['Push', 'Pull', 'Legs', 'Run'],
  accounts: ['Cash'],
  fcats: ['Food', 'Transport', 'Housing', 'Fun', 'Health', 'Shopping', 'Salary', 'Freelance', 'Other'],
};
const beyond = (rows: { name: string }[], seed: string[]) => rows.some((r) => !seed.includes(r.name));

/** Whether a state holds anything the person made: an entry, a list, a habit, an account of their own. */
export function hasEntries(s: AppState): boolean {
  const a = s.archive;
  return (
    s.checkins.length + s.workouts.length + s.nights.length + s.txns.length + s.countLogs.length + s.todos.length + s.todoLists.length +
      s.milestones.length + s.counters.length + s.budgets.length + s.goals.length + s.recurring.length + s.wTemplates.length + (s.steps?.length ?? 0) +
      (s.reflections?.length ?? 0) + (s.pages?.length ?? 0) + (s.exercises?.length ?? 0) + (s.body?.length ?? 0) >
      0 ||
    (!!a && a.workouts + a.nights + a.txns + a.countLogs + a.checkins > 0) ||
    beyond(s.habits, SEED.habits) ||
    beyond(s.wCats, SEED.wCats) ||
    beyond(s.accounts, SEED.accounts) ||
    beyond(s.fcats, SEED.fcats) ||
    s.accounts.some((x) => x.opening)
  );
}

export interface ImportPlan {
  /** none: nothing to add. quiet: an empty account, so just add it. ask: the account has its own, so ask first. */
  upload: 'none' | 'quiet' | 'ask';
  /** Bring the phone's settings (look, currency, trackers) too: only into an account that has nothing yet. */
  prefs: boolean;
}

/** What to do with the phone's copy when someone signs in. */
export function importPlan(account: AppState, phone: AppState | null): ImportPlan {
  if (!phone) return { upload: 'none', prefs: false };
  const empty = !hasEntries(account);
  return { upload: !hasEntries(phone) ? 'none' : empty ? 'quiet' : 'ask', prefs: empty };
}

type ProfilePatch = Parameters<typeof api.updateMe>[0];

/** The phone's settings, for an account that has none of its own yet. Never overwrites a name or photo. */
export function guestPrefs(phone: Profile, account: Profile): ProfilePatch {
  const out: ProfilePatch = {
    theme: phone.theme,
    skin: phone.skin,
    currency: phone.currency,
    modules: phone.modules,
    haptics: phone.haptics,
    reminders: phone.reminders,
    reminderTime: phone.reminderTime,
    textScale: phone.textScale,
    windDown: phone.windDown,
    accent: phone.accent,
    shareUsage: phone.shareUsage,
    layout: phone.layout ?? undefined,
    sectionLock: phone.sectionLock,
    claimedBadges: Array.from(new Set([...(account.claimedBadges || []), ...(phone.claimedBadges || [])])),
    // The intro and the quick tour were seen on this phone already.
    introDone: account.introDone || phone.introDone,
    tourPhone: !!(account.tourPhone || phone.tourPhone),
    tipsSeen: phone.tipsSeen ?? [],
  };
  // Only off is carried over: turning tips on starts them afresh.
  if (phone.tipsOn === false) out.tipsOn = false;
  if (phone.reminderTz) out.reminderTz = phone.reminderTz;
  if (phone.sections !== undefined) out.sections = phone.sections;
  if (!account.name && phone.name) out.name = phone.name;
  if (!account.avatar && phone.avatar) out.avatar = phone.avatar;
  return out;
}

/**
 * The account as it looks once the phone's settings are in: shown at sign-in,
 * before the upload has answered, so the intro and the look don't flash back
 * to a new account's defaults while it runs.
 */
export function withGuestPrefs(account: AppState, phone: AppState): AppState {
  const patch = Object.fromEntries(Object.entries(guestPrefs(phone.profile, account.profile)).filter(([, v]) => v !== undefined));
  return { ...account, profile: { ...account.profile, ...patch } };
}

/**
 * Send the phone's copy up. Resolves to the account as it is afterwards and how
 * many entries the server couldn't read (kept on the phone, so nothing is
 * lost). Throws if any part failed; everything is safe to send again. `server`
 * is api.ts's api (passed in, so this file stays free of it and testable).
 */
export async function uploadGuest(
  phone: AppState,
  account: AppState,
  prefs: boolean,
  server: Pick<typeof api, 'importData' | 'updateMe'>
): Promise<{ state: AppState; failed: number }> {
  // Settings first: the intro being done and the look land even if the import
  // then fails, so a new account never shows the intro a second time.
  if (prefs) await server.updateMe(guestPrefs(phone.profile, account.profile));
  const r = await server.importData(toBackup(phone));
  return { state: r.state, failed: r.failed || 0 };
}
