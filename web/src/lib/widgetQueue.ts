import { registerPlugin } from '@capacitor/core';
import { readAmount, type Payment } from './applePay';
import type { AppState } from '../types';

// What was done outside the app on an iPhone: a habit ticked in the Today
// widget, an expense or a task said to Siri or run from Shortcuts. The widget
// and the intents can't reach the server or the guest store, so they queue it
// in the App Group (ios/App/Shared/OrpitStore.swift), and the app applies the
// queue when it opens or comes back, through the same api calls as a tap in
// the app: a guest's entries go into the guest store, an account's to the
// server (or the offline queue).
//
// Nothing is applied twice:
// - every action has an id, the ids applied are remembered, and one seen
//   again is skipped;
// - a habit action carries the state to end in, and is sent as that state
//   (api.setHabit), never as a flip, so an out-of-date copy on the phone
//   can't undo a tick;
// - every request goes out under an op id made from the action's id, so the
//   server ignores one it has already applied (the app killed between
//   sending and hearing back);
// - an expense keeps the moment it was said, and one already logged at that
//   moment for that amount is skipped (the guest store has no op ids).
// An action stays in the App Group until it's applied (ack), and is kept on
// the phone too, so a request that fails, or the app closing halfway, loses
// nothing.

export type WidgetAction =
  | { id: string; at: number; kind: 'habit'; habitId: string; day: string; done: boolean }
  | { id: string; at: number; kind: 'expense'; amount: number; cat?: string; note?: string }
  | { id: string; at: number; kind: 'todo'; title: string }
  // A bank text passed on by the iPhone's Shortcuts automation ("Add bank message").
  | { id: string; at: number; kind: 'sms'; text: string; sender: string }
  // An Apple Pay payment, from the other automation ("Add Apple Pay payment").
  | { id: string; at: number; kind: 'pay'; amount: number; currency: string | null; merchant: string; card: string }
  // "Good night" and "I'm awake": Siri, Control Center, the Sleep widget, a Focus.
  | { id: string; at: number; kind: 'bed' }
  | { id: string; at: number; kind: 'wake' }
  // Apple Health had a new night while Orpit was closed: read it properly now.
  | { id: string; at: number; kind: 'health' };

/** Worked out from what's there already: whether it's ticked, whether the payment is in. */
const FROM_STATE = new Set<WidgetAction['kind']>(['habit', 'sms', 'pay']);

/** What applying one action takes. */
export type Step =
  | { do: 'skip' }
  | { do: 'toggle'; habitId: string; day: string; done: boolean }
  | {
      do: 'txn';
      body: { name: string; cat: string; amount: number; income: false; accId: string | null; note: string | null; ts: number };
    }
  | { do: 'todo'; title: string; listId: string | null }
  | { do: 'sms'; text: string; sender: string; ts: number }
  | { do: 'pay'; payment: Payment }
  | { do: 'bed'; at: number }
  | { do: 'wake'; at: number }
  | { do: 'health' };

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The queue as the native side wrote it, keeping only well-formed actions. */
export function parseActions(raw: unknown): WidgetAction[] {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const out: WidgetAction[] = [];
  for (const a of list) {
    if (!a || typeof a !== 'object' || !str(a.id) || typeof a.at !== 'number' || !Number.isFinite(a.at)) continue;
    if (a.kind === 'habit' && str(a.habitId) && str(a.day) && DAY.test(a.day) && typeof a.done === 'boolean') {
      out.push({ id: a.id, at: a.at, kind: 'habit', habitId: a.habitId, day: a.day, done: a.done });
    } else if (a.kind === 'expense' && typeof a.amount === 'number' && Number.isFinite(a.amount) && a.amount > 0) {
      out.push({ id: a.id, at: a.at, kind: 'expense', amount: Math.round(a.amount * 100) / 100, ...(str(a.cat) ? { cat: a.cat } : {}), ...(str(a.note) ? { note: a.note.slice(0, 200) } : {}) });
    } else if (a.kind === 'todo' && str(a.title) && a.title.trim()) {
      out.push({ id: a.id, at: a.at, kind: 'todo', title: a.title.trim().slice(0, 200) });
    } else if (a.kind === 'sms' && str(a.text) && a.text.trim()) {
      out.push({ id: a.id, at: a.at, kind: 'sms', text: a.text.trim().slice(0, 2000), sender: str(a.sender) ? a.sender.trim().slice(0, 60) : '' });
    } else if (a.kind === 'bed' || a.kind === 'wake' || a.kind === 'health') {
      out.push({ id: a.id, at: a.at, kind: a.kind });
    } else if (a.kind === 'pay') {
      // Kept without a figure too, as nothing: it has to be taken off the queue.
      const said = str(a.amount) ? readAmount(a.amount) : null;
      out.push({ id: a.id, at: a.at, kind: 'pay', amount: said?.amount ?? 0, currency: said?.currency ?? null, merchant: str(a.merchant) ? a.merchant.trim().slice(0, 120) : '', card: str(a.card) ? a.card.trim().slice(0, 60) : '' });
    }
  }
  return out;
}

/** What one action needs doing to the state as it is now; 'skip' when it's already true. */
export function planAction(s: AppState, a: WidgetAction): Step {
  if (a.kind === 'habit') {
    // Deleted since it was ticked: nothing to tick.
    if (!s.habits.some((h) => h.id === a.habitId)) return { do: 'skip' };
    const done = s.checkins.some((c) => c.habitId === a.habitId && c.day === a.day);
    return done === a.done ? { do: 'skip' } : { do: 'toggle', habitId: a.habitId, day: a.day, done: a.done };
  }
  if (a.kind === 'expense') {
    // Already in: sent before, and the app closed before it noted so.
    if (s.txns.some((x) => x.ts === a.at && !x.income && Math.abs(Math.abs(x.amount) - a.amount) < 0.005)) return { do: 'skip' };
    const expense = s.fcats.filter((c) => c.kind === 'expense');
    // The category said, if it still exists; otherwise the composer's own first choice.
    const cat = expense.find((c) => c.name === a.cat)?.name ?? expense[0]?.name ?? 'Food';
    return { do: 'txn', body: { name: cat, cat, amount: a.amount, income: false, accId: s.accounts[0]?.id ?? null, note: a.note ?? null, ts: a.at } };
  }
  if (a.kind === 'pay') {
    const { id, at: ts, amount, currency, merchant, card } = a;
    // A pass tapped at a gate, or already in as an ordinary entry.
    if (!(amount > 0) || s.txns.some((x) => x.ts === ts && !x.income)) return { do: 'skip' };
    return { do: 'pay', payment: { id, ts, amount, currency, merchant, card } };
  }
  if (a.kind === 'bed' || a.kind === 'wake') return { do: a.kind, at: a.at };
  if (a.kind === 'health') return { do: 'health' };
  if (a.kind === 'sms') return { do: 'sms', text: a.text, sender: a.sender, ts: a.at };
  return { do: 'todo', title: a.title, listId: s.todoLists[0]?.id ?? null };
}

// ---- Kept on the phone between taking and applying ----

const PENDING_KEY = 'orpit_widget_pending';
const APPLIED_KEY = 'orpit_widget_applied';
/** Enough to outlast any queue: the native side keeps at most 500, and an id is never reused. */
const REMEMBER = 600;
/** A failing action gets this many tries before it's dropped, so one bad entry can't block the rest for ever. */
export const MAX_TRIES = 5;

type Pending = WidgetAction & { tries?: number };

function read<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    return Array.isArray(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full: what's pending is tried again from memory next time */
  }
}

export interface ApplyDeps {
  /** The App Group queue, left as it is until ack. */
  take: () => Promise<unknown>;
  /** Remove applied (or given up) actions from the App Group. */
  ack?: (ids: string[]) => Promise<unknown>;
  /** The state as it is now (it changes as each action lands). */
  state: () => AppState | null;
  /**
   * False while that state is only the phone's cached copy, which may be out
   * of date (a habit ticked on the website since, a payment another phone
   * put in): habits and payments, planned from it, wait for the server's.
   */
  fresh?: () => boolean;
  /** Do a step, under `opId` (the same every time this action is tried); throws when it didn't happen. */
  run: (step: Exclude<Step, { do: 'skip' }>, opId: string) => Promise<void>;
}

/** The server's idempotency key for an action: the same on every try. */
export const opIdFor = (a: { id: string }): string => `widget-${a.id}`.slice(0, 64);

/**
 * What a failed step means. 'drop': the server says it can never work.
 * 'wait': nothing is wrong with it (offline, the server down or asleep,
 * signed out elsewhere, or not to be sent yet), so it keeps its tries and
 * everything waits. 'retry': it may be the entry, so it counts as a try.
 */
export function failureKind(e: unknown): 'drop' | 'wait' | 'retry' {
  const status = (e as { status?: unknown })?.status;
  if (typeof status !== 'number') return 'wait';
  if ([401, 403, 408, 429, 502, 503, 504].includes(status)) return 'wait';
  if (status >= 400 && status < 500) return 'drop';
  return 'retry';
}

/**
 * Take what's queued and apply it, oldest first. Returns the steps that
 * changed something. A step that fails stops the run, so the order holds;
 * it's tried again next time (see failureKind): dropped at once when the
 * server says it can never work, after MAX_TRIES when it might be the entry,
 * and never when it's only the connection or the session.
 */
export async function applyWidgetQueue(deps: ApplyDeps): Promise<Step[]> {
  let taken: WidgetAction[] = [];
  try {
    taken = parseActions(await deps.take());
  } catch {
    /* nothing taken: what's pending still goes */
  }
  const seen = new Set<string>();
  let pending: Pending[] = [...read<Pending[]>(PENDING_KEY, []), ...taken].filter((a) => !seen.has(a.id) && !!seen.add(a.id));
  write(PENDING_KEY, pending);
  const applied = read<string[]>(APPLIED_KEY, []);
  const done = (a: Pending) => {
    applied.push(a.id);
    write(APPLIED_KEY, applied.slice(-REMEMBER));
    pending = pending.filter((x) => x.id !== a.id);
    write(PENDING_KEY, pending);
    // Only now out of the App Group: had the app died before, it comes back
    // next launch, and the ids above (or the server's op id) skip it.
    deps.ack?.([a.id])?.catch(() => {});
  };

  const changed: Step[] = [];
  for (const a of [...pending]) {
    if (applied.includes(a.id)) {
      done(a);
      continue;
    }
    // Ticked and unticked again: only where it ended counts. (It also means
    // the state read below never has to show a tick this run just made.)
    const later = pending.slice(pending.findIndex((x) => x.id === a.id) + 1);
    if (a.kind === 'habit' && later.some((x) => x.kind === 'habit' && x.habitId === a.habitId && x.day === a.day)) {
      done(a);
      continue;
    }
    const s = deps.state();
    if (!s || (FROM_STATE.has(a.kind) && deps.fresh && !deps.fresh())) break;
    const step = planAction(s, a);
    if (step.do !== 'skip') {
      try {
        await deps.run(step, opIdFor(a));
      } catch (e) {
        const kind = failureKind(e);
        if (kind === 'wait') break;
        const tries = (a.tries ?? 0) + 1;
        if (kind === 'drop' || tries >= MAX_TRIES) {
          done(a);
          continue;
        }
        pending = pending.map((x) => (x.id === a.id ? { ...x, tries } : x));
        write(PENDING_KEY, pending);
        break;
      }
      changed.push(step);
    }
    done(a);
  }
  return changed;
}

// ---- The native side ----

/** ios/App/App/Plugins/OrbitWidgets.swift. Registered once, here; widget.ts writes through it too. */
export interface OrbitWidgetsPlugin {
  setData(o: { json: string }): Promise<{ ok: boolean }>;
  /** What's queued, as a JSON array; it stays queued until ack. */
  takeQueue(): Promise<{ queue: string }>;
  ack(o: { ids: string[] }): Promise<void>;
  /** Empty the queue and the widgets' data (signing out). */
  clear(): Promise<void>;
  addListener(event: 'queue', fn: () => void): Promise<{ remove: () => Promise<void> }>;
}
export const OrbitWidgets = registerPlugin<OrbitWidgetsPlugin>('OrbitWidgets');
const Native = OrbitWidgets;

/** The App Group queue, as a JSON string. */
export const takeNativeQueue = async (): Promise<string> => (await Native.takeQueue()).queue;
export const ackNativeQueue = (ids: string[]) => Native.ack({ ids });

/**
 * Signing out: nothing of this account's may reach the next one, or stay on
 * the Home Screen. What's waiting is dropped, and the widgets go back to
 * "Open Orpit". (The keys only exist on an iPhone; Android is untouched.)
 */
export function forgetWidgetQueue(ios: boolean): void {
  try {
    localStorage.removeItem(PENDING_KEY);
    localStorage.removeItem(APPLIED_KEY);
    localStorage.removeItem('orbit_sleeping'); // a good night of theirs (lib/bedtime.ts)
  } catch {
    /* private mode: nothing was kept */
  }
  if (ios) Native.clear().catch(() => {});
}

/** Called when something is queued while the app is open (Siri, with Orpit in the background). */
export function onNativeQueue(fn: () => void): () => void {
  let remove: (() => void) | undefined;
  let live = true;
  Native.addListener('queue', fn)
    .then((h) => {
      if (live) remove = () => void h.remove();
      else void h.remove();
    })
    .catch(() => {
      /* an app build without the plugin: launch and resume still apply it */
    });
  return () => {
    live = false;
    remove?.();
  };
}
