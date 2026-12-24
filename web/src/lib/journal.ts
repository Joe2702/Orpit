import type { AppState, Reflection } from '../types';
import { OfflineQueuedError, account, clearCachedState } from './offline';
import { dayKey, hm, listSep, minutes, money0 } from './format';
import { enabled } from './modules';
import { habitFrom } from './derive';
import { spendBetween } from './money';
import { lastNight } from './today';
import { REFLECTION_MAX, SUMMARY_MAX, dayPlus } from './reflection';
import { num, t, tData, tk, tn } from '../i18n';

// Writing the evening journal, and never losing a word of it.
//
// Every keystroke is written down on the phone before anything else happens
// (the draft), and sent a moment after the typing pauses, on leaving the page
// and on leaving the app. The draft goes only once the words are safe twice
// over: the server has them, or the queue that waits for a connection does
// (lib/offline.ts), and so does the phone's own copy of the account. An app
// killed between any two of those opens again with the words on the page.

// ---- What's on the page -------------------------------------------------------

/** A day's entry as it's typed: empty text for a part not written. */
export interface Entry {
  /** 1 (rough) to 5 (great), or not said. */
  mood: number | null;
  summary: string;
  good: string;
  body: string;
}

/** A day's entry as it's saved: null for a part not written. */
export interface SavedEntry {
  mood: number | null;
  summary: string | null;
  good: string | null;
  body: string | null;
}

/** How a day can feel, worst first: its name and the colour of its face. */
export const MOODS = [
  { mood: 1, name: tk('Rough'), color: 'rose' },
  { mood: 2, name: tk('Low'), color: 'coral' },
  { mood: 3, name: tk('Okay'), color: 'amber' },
  { mood: 4, name: tk('Good'), color: 'teal' },
  { mood: 5, name: tk('Great'), color: 'emerald' },
] as const;
export const moodOf = (mood: number | null | undefined) => MOODS.find((m) => m.mood === mood) ?? null;

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const moodIn = (v: unknown): number | null => (moodOf(v as number) ? (v as number) : null);

/** The page for what's kept of a day, or a blank one. */
export const entryOf = (r: Partial<Reflection> | null | undefined): Entry => ({ mood: moodIn(r?.mood), summary: str(r?.summary), good: str(r?.good), body: str(r?.body) });

/** An entry as it's saved, by the server's rules (server/src/journal.ts): the summary on one line, each part cut to length. */
export function savedEntry(e: Entry): SavedEntry {
  const text = (v: string, max: number) => v.replace(/\r\n?/g, '\n').trim().slice(0, max) || null;
  return { mood: e.mood, summary: text(e.summary.replace(/\s*\n\s*/g, ' '), SUMMARY_MAX), good: text(e.good, REFLECTION_MAX), body: text(e.body, REFLECTION_MAX) };
}

export const sameEntry = (a: Entry, b: Entry): boolean => a.mood === b.mood && a.summary === b.summary && a.good === b.good && a.body === b.body;

/** Whether there's anything to keep: a day with nothing in it is a day not written. */
export const hasEntry = (e: SavedEntry | Entry): boolean => !!(e.mood || e.summary?.trim() || e.good?.trim() || e.body?.trim());

/** The account with a day's entry as it now is. */
export function withEntry(s: AppState, day: string, e: Entry, now: number = Date.now()): AppState {
  const kept = savedEntry(e);
  return {
    ...s,
    reflections: [...(hasEntry(kept) ? [{ day, ...kept, ts: now }] : []), ...(s.reflections || []).filter((r) => r.day !== day)].sort((a, b) => (a.day < b.day ? 1 : -1)),
  };
}

// ---- The draft ------------------------------------------------------------------

/** { "account day": entry }, for every day typed in and not yet safe. */
const DRAFTS = 'orbit_journal_drafts';
const keyOf = (day: string, who = account()) => `${who ?? 'phone'} ${day}`;

function drafts(): Record<string, Entry> {
  try {
    const v = JSON.parse(localStorage.getItem(DRAFTS) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function keepDrafts(all: Record<string, Entry>): void {
  const text = JSON.stringify(all);
  try {
    if (Object.keys(all).length) localStorage.setItem(DRAFTS, text);
    else localStorage.removeItem(DRAFTS);
  } catch {
    // Full. The copy of the account comes back with the next answer; these
    // words exist nowhere else.
    try {
      clearCachedState();
      localStorage.setItem(DRAFTS, text);
    } catch {
      /* the page still has them, and sends them in a moment */
    }
  }
}

/** What was being typed for a day when the app went away, if it isn't safe yet. */
export function draftOf(day: string): Entry | null {
  const d = drafts()[keyOf(day)];
  return d ? entryOf(d) : null;
}
export const keepDraft = (day: string, e: Entry, who = account()): void => keepDrafts({ ...drafts(), [keyOf(day, who)]: e });
/** `e` is safe: its draft goes, unless something newer has been typed over it. */
export function dropDraft(day: string, e: Entry, who = account()): void {
  const { [keyOf(day, who)]: kept, ...rest } = drafts();
  if (kept && sameEntry(entryOf(kept), e)) keepDrafts(rest);
}

/** This account's days left half typed when the app went away. */
export function leftDrafts(): { day: string; entry: Entry }[] {
  const mine = keyOf('');
  return Object.entries(drafts())
    .filter(([k]) => k.startsWith(mine))
    .map(([k, e]) => ({ day: k.slice(mine.length), entry: entryOf(e) }));
}

/** At sign-out: nothing half typed stays for whoever signs in next. */
export function forgetJournal(): void {
  try {
    localStorage.removeItem(DRAFTS);
  } catch {
    /* nothing kept */
  }
}

// ---- Saving ---------------------------------------------------------------------

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'queued' | 'error';

/** How long after the last keystroke an entry is sent. */
export const PAUSE_MS = 900;
/** How long until a save the server turned away is tried again, longer each time. */
const RETRY_MS = [4_000, 10_000, 30_000, 60_000];

export interface EntrySaver {
  /** Something was typed or picked: on the phone now, sent in a moment. */
  change(e: Entry): void;
  /** Send what's waiting now: the app is being left with the page still open. */
  flush(): void;
  /**
   * The page is being left: the newest words go now, after whatever is already
   * on its way, so nothing older can land on top of them. The server's answer.
   */
  leave(): Promise<AppState>;
  /** The phone's own copy of the account now has what was last typed. */
  kept(): void;
  /** What was last typed here, or null when nothing was. */
  latest(): Entry | null;
}

/** Saves one day's page: one request at a time, always the newest words. */
export function entrySaver(day: string, send: (e: SavedEntry) => Promise<AppState>, onStatus: (s: SaveStatus) => void): EntrySaver {
  // Whose words these are, whoever is signed in by the time they're sent.
  const who = account();
  let latest: Entry | null = null;
  let pending = false;
  let flying: Promise<void> | null = null;
  let left = false;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** The entries the server (or the queue) and the phone's copy were last given. */
  let sent: Entry | null = null;
  let copied: Entry | null = null;

  const tidy = () => {
    if (latest && sent === latest && copied === latest) dropDraft(day, latest, who);
  };
  const run = (): void => {
    clearTimeout(timer);
    if (!pending || flying || !latest || account() !== who) return;
    pending = false;
    flying = post(latest);
  };
  const post = async (e: Entry): Promise<void> => {
    onStatus('saving');
    let again = 300;
    try {
      await send(savedEntry(e));
      sent = e;
      tries = 0;
      if (!pending) onStatus('saved');
    } catch (err) {
      if (err instanceof OfflineQueuedError) {
        // On the phone, in the queue: it goes by itself once there's a connection.
        sent = e;
        if (!pending) onStatus('queued');
      } else {
        // Refused or broken by the server. The draft keeps the words, and it's tried again.
        onStatus('error');
        if (tries < RETRY_MS.length) {
          pending = true;
          again = RETRY_MS[tries++];
        }
      }
    } finally {
      flying = null;
      tidy();
      if (pending && !left) timer = setTimeout(run, again);
    }
  };

  return {
    change(e) {
      latest = e;
      pending = true;
      tries = 0;
      keepDraft(day, e, who);
      clearTimeout(timer);
      timer = setTimeout(run, PAUSE_MS);
    },
    flush: run,
    async leave() {
      left = true;
      clearTimeout(timer);
      const e = latest;
      await flying;
      if (!e || account() !== who) throw new Error(t('Something went wrong'));
      // By now the phone's copy of the account has them too (the page puts them there as it goes).
      copied = e;
      try {
        const s = await send(savedEntry(e));
        sent = e;
        return s;
      } catch (err) {
        if (err instanceof OfflineQueuedError) sent = e;
        throw err;
      } finally {
        tidy();
      }
    },
    kept() {
      copied = latest;
      tidy();
    },
    latest: () => latest,
  };
}

// ---- What the day held ------------------------------------------------------------

export interface DayFact {
  key: 'habits' | 'workout' | 'sleep' | 'steps' | 'spent' | 'todos';
  text: string;
}

/**
 * What Orpit already knows of a day, in a few words each, to jog the memory
 * while writing about it. Only what there is: a day with no workout doesn't
 * say so.
 */
export function dayFacts(s: AppState, day: string): DayFact[] {
  const out: DayFact[] = [];
  const noon = new Date(`${day}T12:00:00`);
  const start = new Date(`${day}T00:00:00`).getTime();
  const end = new Date(`${dayPlus(day, 1)}T00:00:00`).getTime();
  const on = (ts: number) => ts >= start && ts < end;

  if (enabled(s, 'workouts')) {
    const done = s.workouts.filter((w) => on(w.ts));
    if (done.length) out.push({ key: 'workout', text: `${done.map((w) => tData(w.name)).join(listSep())} · ${minutes(done.reduce((a, w) => a + w.dur, 0))}` });
  }
  if (enabled(s, 'habits')) {
    const ticked = new Set(s.checkins.filter((c) => c.day === day).map((c) => c.habitId));
    const planned = s.habits.filter((h) => {
      if (ticked.has(h.id)) return true;
      const from = habitFrom(h, []);
      return !h.archived && !h.paused && (from == null || from <= noon.getTime()) && (/^[01]{7}$/.test(h.days || '') ? h.days : '1111111')[noon.getDay()] === '1';
    });
    if (ticked.size) out.push({ key: 'habits', text: t('{done} of {total} habits', { done: num(planned.filter((h) => ticked.has(h.id)).length), total: num(planned.length) }) });
  }
  if (enabled(s, 'todos')) {
    const n = s.todos.filter((x) => x.doneTs != null && on(x.doneTs)).length;
    if (n) out.push({ key: 'todos', text: tn(n, 'One task done', '{n} tasks done') });
  }
  const steps = s.steps?.find((x) => x.day === day)?.count ?? 0;
  if (steps > 0) out.push({ key: 'steps', text: tn(steps, 'One step', '{n} steps') });
  if (enabled(s, 'sleep')) {
    const night = lastNight(s, noon.getTime());
    if (night) out.push({ key: 'sleep', text: t('{time} of sleep', { time: hm(night.hours) }) });
  }
  if (enabled(s, 'finances')) {
    const spent = spendBetween(s.txns, start, end).total;
    if (spent > 0) out.push({ key: 'spent', text: t('{amount} spent', { amount: money0(spent) }) });
  }
  return out;
}

/** What they wrote the evening before about making this day better, while it's this day they're writing. */
export const lastNightsWords = (s: Pick<AppState, 'reflections'>, day: string): string | null => (s.reflections || []).find((r) => r.day === dayPlus(day, -1))?.body?.trim() || null;

/** Whether a day can be written: not still to come, and not from before they had Orpit. */
export const canWrite = (s: Pick<AppState, 'profile'>, day: string, now: number = Date.now()): boolean => day <= dayKey(now) && day >= dayKey(s.profile.createdAt || now);
