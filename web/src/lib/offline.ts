import type { AppState } from '../types';
import { t } from '../i18n';

// Offline logging.
//
// The goal is narrow and deliberate: *logging* keeps working with no signal —
// workouts, sleep, transactions, habit check-ins, counter logs. Setup work
// (creating categories, budgets, accounts, changing settings) still needs a
// connection, because those are rare, deliberate actions where failing loudly
// is better than silently deferring.
//
// Two pieces make it work:
//   1. A cached copy of the last known state, so opening the app with no
//      network shows your data instead of a spinner.
//   2. A persisted FIFO queue of mutations, replayed in order on reconnect.
//      Every queued op carries a stable id which the server uses as an
//      idempotency key, so a replay after a lost response can't duplicate an
//      entry or silently un-toggle a habit.
//
// A log is written to the queue *before* it is sent and taken out when the
// server has answered. Queueing it only once the request had failed lost it
// whenever the app was closed first, and a server that has stopped answering
// can take minutes to fail.

const QUEUE_KEY = 'orbit_offline_queue';
const STATE_KEY = 'orbit_state_cache';
/** Where the sign-in is kept (the website reads the same one). */
export const TOKEN_KEY = 'orbit_token';

/**
 * Whose sign-in this phone holds, from the token itself, or null when nobody is
 * signed in. Every queued op carries it, so an entry waiting when a sign-in ran
 * out goes to the account it was logged in, whoever signs in next.
 */
export function account(): string | null {
  try {
    const part = (localStorage.getItem(TOKEN_KEY) || '').split('.')[1];
    const uid = part ? JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/'))).uid : null;
    return uid == null ? null : String(uid);
  } catch {
    return null;
  }
}

/** Thrown instead of a network error when a mutation was safely queued. */
export class OfflineQueuedError extends Error {
  constructor() {
    super(queuedMessage());
    this.name = 'OfflineQueuedError';
  }
}

export interface QueuedOp {
  id: string;
  path: string;
  method: string;
  body?: string;
  at: number;
  /**
   * How many times the *server* has refused this op with an error it might
   * recover from. Network failures don't count: being offline says nothing
   * about whether the op is sound, and counting them would discard a perfectly
   * good entry just for being logged on a plane.
   */
  tries?: number;
  /** Why it last failed, so a stuck queue can say something useful. */
  lastError?: string;
  /** The account it was logged in (see account()). Missing on ops queued by an older version, which belong to whoever is signed in. */
  who?: string;
  /** Being sent right now, by the run of the app named here. A mark left by an earlier run means that run never heard back. */
  sending?: string;
}

/** This run of the app, for `sending`. */
const RUN = Math.random().toString(36).slice(2);
/** How long an unsent entry is kept. The server remembers what it has already saved for as long. */
const KEEP_MS = 90 * 86_400_000;

/**
 * How many server-side failures an op gets before it is given up on.
 *
 * A queue that retries forever is not resilient, it is stuck: one op the server
 * cannot accept blocks every entry behind it, invisibly, for as long as the app
 * is installed. Six attempts is far more than any transient outage needs, and
 * far less than forever.
 */
export const MAX_TRIES = 6;

/**
 * Endpoints safe to defer. Everything here either creates a new entry or
 * toggles one, and each is covered by the server's idempotency check — so
 * replaying one twice is a no-op rather than a duplicate.
 */
const QUEUEABLE: RegExp[] = [
  // Not /workouts/import, which is a file being read, with its own progress.
  /^\/workouts(\/(?!import$|archive$)[^/]+)?$/,
  // A routine, an exercise of one's own and a day's measurements: a gym is
  // where they're made, and a basement is where gyms are.
  /^\/wtemplates(\/\d+)?$/,
  /^\/exercises\/[\w-]+$/,
  /^\/body\/\d{4}-\d{2}-\d{2}$/,
  /^\/nights(\/[^/]+)?$/,
  /^\/txns(\/[^/]+)?$/,
  /^\/habits\/[^/]+\/toggle$/,
  /^\/counters\/[^/]+\/log$/,
  // Tasks: added, edited, ticked off and deleted with no signal like any log.
  // Not /todos/order, which isn't idempotent-safe to replay out of order.
  /^\/todos(\/\d+)?$/,
  /^\/todos\/\d+\/done$/,
  // A day's reflection and its page, each saved whole (PUT) or taken back.
  /^\/reflections\/\d{4}-\d{2}-\d{2}$/,
  /^\/pages\/\d{4}-\d{2}-\d{2}$/,
];

export function isQueueable(path: string, method: string): boolean {
  if (method === 'GET') return false;
  return QUEUEABLE.some((re) => re.test(path));
}

// ---- listeners ----------------------------------------------------------

const subs = new Set<() => void>();
export function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => subs.delete(fn);
}
const emit = () => subs.forEach((f) => f());

// ---- queue --------------------------------------------------------------

function read(): QueuedOp[] {
  try {
    const v = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** False when the phone wouldn't keep it. */
function write(q: QueuedOp[]): boolean {
  const text = JSON.stringify(q);
  let kept = true;
  try {
    localStorage.setItem(QUEUE_KEY, text);
  } catch {
    // Full. The copy of the account is only for opening offline and comes back
    // with the next answer; an entry that hasn't been sent exists nowhere else.
    try {
      localStorage.removeItem(STATE_KEY);
      localStorage.setItem(QUEUE_KEY, text);
    } catch {
      kept = false;
    }
  }
  emit();
  return kept;
}

const mine = (op: QueuedOp, who: string | null): boolean => !op.who || op.who === who;
/** Waiting to be sent: this account's, and not on its way already. */
const waiting = (q: QueuedOp[]): QueuedOp[] => {
  const who = account();
  return q.filter((x) => mine(x, who) && x.sending !== RUN);
};

export const pending = (): number => waiting(read()).length;
export const queuedOps = (): QueuedOp[] => waiting(read());

export function newOpId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Keep an op until the server has it. False when this phone couldn't (its storage is full). */
export function enqueue(op: QueuedOp): boolean {
  const now = Date.now();
  // The same op once, however often it's sent (a widget's tick, after a crash).
  let q = read().filter((x) => x.id !== op.id && now - x.at < KEEP_MS);
  // A hard cap stops a device that's been offline for weeks from growing an
  // unbounded queue; the oldest entries go first.
  if (q.length >= 500) q.shift();
  const who = op.who ?? account() ?? undefined;
  // A PUT saves something whole (a day's page, typed into offline and saved
  // every few seconds), so only the newest copy needs to go: the older ones
  // would be replaced the moment they landed, and a page's copies add up.
  if (op.method === 'PUT') q = q.filter((x) => !(x.method === 'PUT' && x.path === op.path && x.who === who));
  q.push(who ? { ...op, who } : op);
  return write(q);
}

/** Write an op down as it's sent. It isn't counted as waiting unless this run of the app ends, or release() says it failed. */
export const hold = (op: QueuedOp): boolean => enqueue({ ...op, sending: RUN });

/** It didn't get through: let it wait its turn. */
export function release(id: string): void {
  write(read().map((x) => (x.id === id ? { ...x, sending: undefined } : x)));
}

/** The server has answered for it. */
export function settled(id: string): void {
  const q = read();
  if (q.some((x) => x.id === id)) write(q.filter((x) => x.id !== id));
}

/** Drop what this account has waiting, and anything of nobody's; another account's stays for them. */
export function clearQueue(): void {
  const who = account();
  write(read().filter((x) => !mine(x, who)));
}

// ---- cached state -------------------------------------------------------

export function cacheState(s: AppState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(s));
  } catch {
    /* over quota — the app still works, it just won't open offline */
  }
}

export function readCachedState(): AppState | null {
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
    return v && typeof v === 'object' && v.profile ? (v as AppState) : null;
  } catch {
    return null;
  }
}

/** At sign-out, before the sign-in is forgotten: this account's copy and whatever it had waiting. */
export function clearCache(): void {
  localStorage.removeItem(STATE_KEY);
  clearQueue();
}

/** A sign-in that ran out: the copy goes, the unsent entries stay for the same person to sign in again. */
export function clearCachedState(): void {
  localStorage.removeItem(STATE_KEY);
}

// ---- connectivity -------------------------------------------------------

// Connectivity, as two separate facts.
//
// "Is this phone connected?" and "is Orpit's server answering?" are different
// questions, and the app used to merge them into one flag. The merge had two
// visible consequences:
//
//   * A single failed request — the WebView waking after the app is reopened, a
//     cold start on the host, a deploy restarting the server — marked the app
//     "Offline" while the phone was plainly online.
//   * Nothing ever cleared it. Only a successful request set the flag back, but
//     the retry timer ran `isOnline() && sync()`, so once offline it never made
//     one. The pill sat on "Offline" until the user happened to do something.
//
// Now the device's radio state comes from the native Network plugin, the
// server's state comes from what actually happened on the wire, and while the
// server is unreachable the store probes a cheap health endpoint until it
// answers. Inside the Android WebView `navigator.onLine` is effectively always
// true, so it is only a fallback for the browser build.
let deviceOnline: boolean | null = null;
let serverOk = true;

export type Connectivity = 'online' | 'offline' | 'unreachable';

export function connectivity(): Connectivity {
  const device = deviceOnline ?? (typeof navigator === 'undefined' ? true : navigator.onLine !== false);
  if (!device) return 'offline';
  return serverOk ? 'online' : 'unreachable';
}

export const isOnline = (): boolean => connectivity() === 'online';

/** Record what actually happened on the wire; the truest signal available. */
export function noteReachable(ok: boolean): void {
  if (serverOk === ok) return;
  serverOk = ok;
  emit();
}

/** Record the device's own connection state, from the OS. */
export function noteDevice(connected: boolean): void {
  if (deviceOnline === connected) return;
  deviceOnline = connected;
  emit();
}

let nativeNetwork = false;

/**
 * The browser's own online/offline events. Ignored once the native plugin is
 * attached: inside the WebView they lag the OS, or never fire at all.
 */
export function noteBrowserOnline(connected: boolean): void {
  if (!nativeNetwork) noteDevice(connected);
}

/** Subscribe to the native connectivity status. No-op off-device. */
export function watchConnectivity(): void {
  import('@capacitor/network')
    .then(async ({ Network }) => {
      const status = await Network.getStatus();
      nativeNetwork = true;
      noteDevice(status.connected);
      Network.addListener('networkStatusChange', (st) => noteDevice(st.connected));
    })
    .catch(() => {
      /* not native — navigator.onLine and request outcomes carry it */
    });
}

/**
 * An entry the server hasn't seen yet. Optimistic creates carry a `tmp_` id
 * until the real state comes back, so the prefix is the marker for "this exists
 * only on this device so far" — which is what gates editing it and what the
 * unsynced dot is drawn from.
 */
export const isUnsynced = (id: string): boolean => id.startsWith('tmp_');

/** What to tell someone who tried to act on an entry that hasn't synced yet. */
export const unsyncedMessage = (): string =>
  connectivity() === 'offline'
    ? t("Waiting to sync. You can change this once you're back online.")
    : t('Still saving. Try again in a moment.');

/** What to say when a mutation was queued rather than sent. */
export const queuedMessage = (): string =>
  connectivity() === 'offline'
    ? t('Saved on this phone. It will sync when you’re back online.')
    : t('Saved on this phone. Syncing in a moment.');

/**
 * Server failures, in words a person would use.
 *
 * A 5xx carries whatever the server said about itself ("Server error",
 * "Starting up — the database is still waking…"), and a failed fetch carries
 * the browser's ("Failed to fetch", "Load failed"). Neither belongs on a phone
 * screen. A 4xx keeps the server's own message, because those are written for
 * people — "That password is incorrect" is the right thing to show.
 */
export function serverMessage(status: number): string {
  if (status === 502 || status === 503 || status === 504) return t('Orpit is waking up. Try again in a few seconds.');
  return t('Something went wrong on our side. Please try again.');
}

export const networkMessage = (): string =>
  connectivity() === 'offline'
    ? t('No connection. Try again when you’re back online.')
    : t('Couldn’t reach Orpit. Please try again in a moment.');

/** What the server says of a sign-in that no longer works; any other 401 is a wrong password. */
const SESSION_OVER = new Set(['Missing token', 'Invalid token', 'Session ended on this device']);
export const sessionEnded = (status: number, error: unknown): boolean => status === 401 && SESSION_OVER.has(String(error));

/** Status codes that mean "not serving yet", not "your request was wrong". */
export const isUnavailable = (status: number): boolean => status === 502 || status === 503 || status === 504;

/**
 * Replay the queue in order. Stops at the first op that fails for a reason
 * worth retrying (still offline, server asleep) and leaves the rest queued.
 * An op the server actively rejects is dropped — retrying a 400 forever would
 * wedge everything behind it.
 *
 * `send` is injected to avoid a circular import with the api module.
 */
export async function flush(
  send: (op: QueuedOp) => Promise<AppState>
): Promise<{ synced: number; failed: number; state: AppState | null; gaveUp: QueuedOp[] }> {
  const who = account();
  let synced = 0;
  let failed = 0;
  let last: AppState | null = null;
  // Ops abandoned this pass, so the caller can say so out loud instead of
  // letting entries disappear without a word.
  const giveUp: QueuedOp[] = [];

  const drop = (id: string) => write(read().filter((x) => x.id !== id));
  const bump = (id: string, why: string) =>
    write(read().map((x) => (x.id === id ? { ...x, tries: (x.tries || 0) + 1, lastError: why } : x)));

  // Work against a snapshot; ops added while flushing stay for the next pass.
  for (const op of waiting(read())) {
    // Signed out, or someone else signed in, while this was running.
    if (account() !== who) break;
    // Replaced by a newer copy of the same page since the snapshot.
    if (!read().some((x) => x.id === op.id)) continue;
    try {
      last = await send(op);
      synced++;
      drop(op.id);
    } catch (e) {
      const status = (e as { status?: number })?.status;
      const msg = (e as Error)?.message || 'Unknown error';

      if (typeof status !== 'number') {
        // No response at all: the connection failed. Nothing is wrong with the
        // op, so it keeps its attempts and everything waits for a signal.
        break;
      }
      if (isUnavailable(status)) {
        // The server is reachable but not serving: still booting, its database
        // asleep, or a gateway in front of it with nothing behind. The request
        // never reached the code that would act on it, so the entry is no more
        // suspect than it was a moment ago.
        //
        // This must not burn an attempt. An outage lasting longer than
        // MAX_TRIES app-opens would otherwise discard every queued entry one by
        // one — and a database being down for a day is exactly when somebody's
        // logged workouts matter most. Wait it out instead; the queue drains
        // when the server comes back.
        break;
      }
      // The sign-in ran out, which says nothing about the entry. It waits for
      // the same person to sign in again.
      if (status === 401) break;
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        // Permanently rejected (deleted parent, validation): drop it rather
        // than block every later entry behind something that can never apply.
        failed++;
        drop(op.id);
        continue;
      }
      // The server answered, badly. That may be a passing outage — or an op it
      // will never accept, which used to wedge the whole queue for good.
      const tries = (op.tries || 0) + 1;
      if (tries >= MAX_TRIES) {
        failed++;
        giveUp.push({ ...op, tries, lastError: msg });
        drop(op.id);
        continue; // let everything behind it through
      }
      bump(op.id, msg);
      break; // transient — keep this op and everything after it
    }
  }
  return { synced, failed, state: last, gaveUp: giveUp };
}
