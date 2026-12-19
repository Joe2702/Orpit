import type { AppState, WorkoutSet, PartnerState, Page, PageLook, Stroke } from './types';
import type { SmsRow } from './lib/ledger';
import { track, type UsageName } from './lib/usage';
import { serverError } from './lib/serverError';

export interface AdminMetrics {
  active: { d1: number; d7: number; d30: number; users: number } | null;
  /** Share (%) of each signup week's users seen again; null until enough time has passed. */
  cohorts: { week: string; users: number; d1: number | null; w1: number | null; d30: number | null }[];
  features: { name: string; users: number; total: number }[];
}
import {
  enqueue,
  flush,
  isQueueable,
  isUnavailable,
  networkMessage,
  newOpId,
  noteReachable,
  OfflineQueuedError,
  serverMessage,
  type QueuedOp,
} from './lib/offline';
import { getLang, t } from './i18n';
import { guestRequest, isGuest } from './lib/guest';

// On the web the frontend is served by the same server as the API, so a
// relative path works. Inside a native (Capacitor) build the app runs from a
// local origin on the device, so it needs the absolute backend URL, supplied
// at build time via VITE_API_BASE (e.g. https://orbit.onrender.com).
export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

const TOKEN_KEY = 'orbit_token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string) {
  localStorage.setItem(TOKEN_KEY, t);
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/**
 * Which feature a request is, for the usage counts (see lib/usage). Counted
 * here, once per action, so no screen has to remember to; a queued request
 * replayed later (it carries an op id) isn't counted again.
 */
function usageOf(path: string, method: string): UsageName | null {
  if (method === 'PUT' && /^\/reflections\//.test(path)) return 'reflect_add';
  if (method !== 'POST') return null;
  if (/^\/habits\/[^/]+\/toggle$/.test(path)) return 'habit_check';
  if (path === '/workouts') return 'workout_add';
  if (path === '/nights') return 'sleep_add';
  if (path === '/txns') return 'txn_add';
  if (/^\/txns\/(?:reviewed|recat|[^/]+\/same|[^/]+\/pair)$/.test(path)) return 'review_answer';
  return null;
}

// `opId` is the key the server dedupes on, when the caller has one of its own (an
// action from the iPhone's widgets or Siri, which may be sent again after a
// crash). `replay` marks the offline queue sending what it holds: not counted
// again, and not queued a second time.
async function request<T>(path: string, opts: RequestInit = {}, opId?: string, replay = false): Promise<T> {
  const token = getToken();
  const method = (opts.method || 'GET').toUpperCase();
  // No account yet: the phone itself answers (lib/guest.ts). Signing in still
  // goes to the server, which is how the phone's copy finds its account. A
  // token always wins: once signed in, nothing stays on the phone by mistake.
  if (isGuest() && !token && !path.startsWith('/auth/')) {
    let body: unknown;
    try {
      body = typeof opts.body === 'string' ? JSON.parse(opts.body) : undefined;
    } catch {
      body = undefined;
    }
    return guestRequest(method, path, body) as T;
  }
  const use = replay ? null : usageOf(path, method);
  if (use) track(use);
  // Loggable mutations carry a stable id so the server can recognise a replay.
  // It's generated up front, not at queue time, so an op whose *response* was
  // lost replays under the same key it originally used.
  const id = opId || (isQueueable(path, method) ? newOpId() : undefined);

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api${path}`, {
      ...opts,
      headers: {
        'Content-Type': 'application/json',
        // So the server writes its emails in the app's language.
        'X-Orpit-Lang': getLang(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(id ? { 'x-orbit-op-id': id } : {}),
        ...(opts.headers || {}),
      },
    });
  } catch {
    // fetch only rejects on a network-level failure — exactly the case worth
    // deferring. This is also the most reliable connectivity signal there is.
    noteReachable(false);
    if (id && !replay) {
      enqueue({ id, path, method, body: typeof opts.body === 'string' ? opts.body : undefined, at: Date.now() });
      throw new OfflineQueuedError();
    }
    throw new Error(networkMessage());
  }

  if (isUnavailable(res.status)) {
    // A 503 that gives a reason is the server saying no on purpose, not the
    // server being down: a sign-in it can't offer yet (Apple not configured),
    // or email it can't send ("Email isn't set up on the server yet"). Say
    // the reason. Only its own "Starting up" while the database wakes, and a
    // gateway's page with nothing behind it, mean "waking up".
    try {
      const body = await res.clone().json();
      const reason = body?.error ? String(body.error) : '';
      if (reason && !/^Starting up/.test(reason)) throw new ApiError(res.status, serverError(reason));
    } catch (e) {
      if (e instanceof ApiError) throw e;
    }
  }
  if (isUnavailable(res.status)) {
    // Answered, but not serving: booting, the database waking, or a gateway
    // with nothing behind it. The request never reached the code that would act
    // on it, so a log is as safe to defer here as with no signal at all — and
    // far better than rolling it back with "try again".
    noteReachable(false);
    if (id && !replay) {
      enqueue({ id, path, method, body: typeof opts.body === 'string' ? opts.body : undefined, at: Date.now() });
      throw new OfflineQueuedError();
    }
    throw new ApiError(res.status, serverMessage(res.status));
  }

  noteReachable(true); // the server answered and is serving, whatever it said
  if (!res.ok) {
    let msg = serverMessage(res.status);
    if (res.status < 500) {
      msg = t('That didn’t work ({status})', { status: String(res.status) });
      try {
        const body = await res.json();
        if (body?.error) msg = serverError(String(body.error));
      } catch {
        /* ignore */
      }
    }
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

interface AuthResp {
  token: string;
  state: AppState;
}

export interface HabitBody {
  name: string;
  color: string;
  target: string;
  days: string;
  why?: string | null;
  cue?: string | null;
  reminderTime?: string | null;
  paused?: boolean;
  archived?: boolean;
  /** The Steps habit's daily goal; ignored for any other habit. */
  goal?: number;
  /** 'steps' brings the Steps habit back (there's only ever one). */
  auto?: 'steps';
  /** The time of day (a section id), or null for All day. Left out, an edit keeps what the habit had. */
  slot?: string | null;
}

export interface ClientErrorItem {
  id: string;
  message: string;
  stack: string;
  build: string;
  platform: string;
  createdAt: number;
  email: string;
}

export interface FeedbackItem {
  id: string;
  kind: string;
  message: string;
  createdAt: number;
  name: string;
  email: string;
}

/**
 * Is Orpit's server up and serving? Asks the health endpoint, which answers
 * without touching the database — so probing every few seconds while the
 * server is unreachable costs nothing and never keeps a metered database
 * awake. Records the answer either way.
 */
export async function probeServer(): Promise<boolean> {
  const ctl = typeof AbortController === 'undefined' ? null : new AbortController();
  const t = ctl ? setTimeout(() => ctl.abort(), 10_000) : undefined;
  try {
    const res = await fetch(`${API_BASE}/api/health`, { signal: ctl?.signal, cache: 'no-store' });
    const body = res.ok ? await res.json().catch(() => null) : null;
    // `schema` is false while the database is still waking: the server is up,
    // but every real request would get a 503.
    const ok = !!body?.ok && body?.schema !== false;
    noteReachable(ok);
    return ok;
  } catch {
    noteReachable(false);
    return false;
  } finally {
    if (t) clearTimeout(t);
  }
}

/**
 * Replay everything the offline queue is holding. Each op goes out under its
 * original id, so the server treats a second delivery of an already-applied
 * write as a no-op.
 */
export const flushQueue = () =>
  flush((op: QueuedOp) =>
    request<AppState>(op.path, { method: op.method, body: op.body }, op.id, true)
  );

export const api = {
  signup: (email: string, password: string, name: string, dob?: string) =>
    request<AuthResp>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name, dob }),
    }),
  login: (email: string, password: string) =>
    request<AuthResp>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  google: (credential: string) =>
    request<AuthResp>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),
  /** Sign in with Apple. `name` only comes with the very first sign-in, so it's passed along when there is one. */
  apple: (identityToken: string, name?: string | null) =>
    request<AuthResp>('/auth/apple', {
      method: 'POST',
      body: JSON.stringify({ identityToken, name: name || undefined }),
    }),
  requestReset: (email: string) =>
    request<{ ok: boolean }>('/auth/request-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: (token: string, password: string) =>
    request<AuthResp>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password }),
    }),
  getState: () => request<AppState>('/state'),
  /**
   * Complete history, not the windowed state bundle. Used only by "export my
   * data" — the one place that must never be truncated, since users are told to
   * export before deleting their account.
   */
  exportAll: () => request<Record<string, unknown>>('/export'),

  updateMe: (
    patch: Partial<
      Pick<
        AppState['profile'],
        | 'name'
        | 'email'
        | 'theme'
        | 'reminders'
        | 'haptics'
        | 'currency'
        | 'avatar'
        | 'layout'
        | 'reminderTime'
        | 'reminderTz'
        | 'claimedBadges'
        | 'introDone'
        | 'accent'
        | 'skin'
        | 'sections'
        | 'sectionLock'
        | 'modules'
        | 'textScale'
        | 'windDown'
        | 'shareUsage'
      >
    >
  ) => request<AppState>('/me', { method: 'PATCH', body: JSON.stringify(patch) }),
  pushKey: () => request<{ key: string }>('/push/key'),
  pushSubscribe: (sub: unknown) =>
    request<{ ok: boolean }>('/push/subscribe', { method: 'POST', body: JSON.stringify({ sub }) }),
  pushTest: () => request<{ ok: boolean; sent: number }>('/push/test', { method: 'POST' }),
  pushUnsubscribeAll: () => request<{ ok: boolean }>('/push/unsubscribe-all', { method: 'POST' }),
  adminFeedback: (password: string) =>
    request<{ items: FeedbackItem[] }>('/admin/feedback', { headers: { 'x-admin-password': password } }),

  addHabit: (b: HabitBody) => request<AppState>('/habits', { method: 'POST', body: JSON.stringify(b) }),
  editHabit: (id: string, b: HabitBody) =>
    request<AppState>(`/habits/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  sendFeedback: (kind: string, message: string) =>
    request<{ ok: boolean }>('/feedback', { method: 'POST', body: JSON.stringify({ kind, message }) }),
  deleteHabit: (id: string) => request<AppState>(`/habits/${id}`, { method: 'DELETE' }),
  reorderHabits: (ids: string[]) =>
    request<AppState>('/habits/order', { method: 'PATCH', body: JSON.stringify({ ids }) }),
  /**
   * `day` is required, and deliberately so. It used to be optional; the one
   * call site that omitted it fell through to the server's UTC clock, which
   * filed check-ins under the wrong date east of UTC after midnight and under
   * the *sync* date for anything queued offline. Making it mandatory means the
   * compiler catches the next omission.
   */
  toggleHabit: (id: string, day: string) =>
    request<AppState>(`/habits/${id}/toggle`, { method: 'POST', body: JSON.stringify({ day }) }),
  /** Set the day to done or not, rather than flip it (the iPhone's widgets and Siri). */
  setHabit: (id: string, day: string, done: boolean, opId?: string) =>
    request<AppState>(`/habits/${id}/toggle`, { method: 'POST', body: JSON.stringify({ day, done }) }, opId),

  addCategory: (b: { name: string; color: string }) =>
    request<AppState>('/categories', { method: 'POST', body: JSON.stringify(b) }),
  editCategory: (id: string, b: { name: string; color: string }) =>
    request<AppState>(`/categories/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteCategory: (id: string) => request<AppState>(`/categories/${id}`, { method: 'DELETE' }),

  addWorkout: (b: {
    catId: string;
    dur: number;
    dist?: string | null;
    kcal?: number | null;
    intensity?: string | null;
    note?: string | null;
    sets?: WorkoutSet[] | null;
    ts?: number;
  }) => request<AppState>('/workouts', { method: 'POST', body: JSON.stringify(b) }),
  editWorkout: (
    id: string,
    // Omit `sets` entirely to leave an existing set list untouched.
    b: { dur: number; catId: string; dist?: string | null; kcal?: number | null; sets?: WorkoutSet[] | null }
  ) => request<AppState>(`/workouts/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteWorkout: (id: string) => request<AppState>(`/workouts/${id}`, { method: 'DELETE' }),

  addNight: (b: { hours: number; quality: number; bedH: number | null; wakeH: number | null; note?: string | null; ts?: number }) =>
    request<AppState>('/nights', { method: 'POST', body: JSON.stringify(b) }),
  deleteNight: (id: string) => request<AppState>(`/nights/${id}`, { method: 'DELETE' }),
  editNight: (id: string, b: { hours: number; quality: number; bedH: number | null; wakeH: number | null; note?: string | null; ts?: number }) =>
    request<AppState>(`/nights/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),

  addTxn: (b: {
    name?: string;
    cat: string;
    amount: number;
    income: boolean;
    accId?: string | null;
    /** Set to make this a transfer into that account. */
    toAccId?: string | null;
    /** A balance correction: real money, but neither income nor spending. */
    adjust?: boolean;
    /** Money back for a purchase: positive, but not income. */
    refund?: boolean;
    note?: string | null;
    // A data URL attaches a receipt; null clears one; omit to leave it alone.
    photo?: string | null;
    ts?: number;
  }, opId?: string) => request<AppState>('/txns', { method: 'POST', body: JSON.stringify(b) }, opId),
  editTxn: (
    id: string,
    b: {
      name?: string;
      cat: string;
      amount: number;
      income: boolean;
      /** Money back for a purchase: positive, but not income. */
      refund?: boolean;
      accId?: string | null;
      toAccId?: string | null;
      note?: string | null;
      photo?: string | null;
      ts?: number;
    }
  ) => request<AppState>(`/txns/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteTxn: (id: string) => request<AppState>(`/txns/${id}`, { method: 'DELETE' }),
  /**
   * Import a batch of payments read from bank messages.
   *
   * Returns how many were new: the server drops repeats on a unique key, so a
   * batch can be re-sent after a failed connection without any of it landing
   * twice. The message text is not sent.
   */
  importSms: (items: SmsRow[]) =>
    request<AppState>('/txns/sms', { method: 'POST', body: JSON.stringify({ items }) }),
  /** Answer "is this the payment you typed in?" for an imported entry. */
  answerSame: (id: string, same: boolean) =>
    request<AppState>(`/txns/${id}/same`, { method: 'POST', body: JSON.stringify({ same }) }),
  /** Make two imported entries one transfer between the user's own accounts. */
  pairTxns: (id: string, withId: string) =>
    request<AppState>(`/txns/${id}/pair`, { method: 'POST', body: JSON.stringify({ with: withId }) }),
  /** A bank message format the reader couldn't read, masked, sent by choice. */
  shareSmsFormat: (b: { sender: string; text: string; reason: string }) =>
    request<{ ok: boolean }>('/sms-samples', { method: 'POST', body: JSON.stringify(b) }),
  adminSmsSamples: (password: string) =>
    request<{ items: { id: string; sender: string; text: string; reason: string; createdAt: string }[] }>('/admin/sms-samples', {
      headers: { 'x-admin-password': password },
    }),
  /** Feature counts for a day: names and numbers only (see lib/usage). */
  usage: (day: string, counts: Record<string, number>) =>
    request<{ ok: boolean }>('/usage', { method: 'POST', body: JSON.stringify({ day, counts }) }),
  /** Imported entries the user has looked at and is happy with. */
  markReviewed: (ids: string[]) => request<AppState>('/txns/reviewed', { method: 'POST', body: JSON.stringify({ ids }) }),
  /** One category for many entries: "everything from this shop". */
  recategorise: (ids: string[], cat: string) =>
    request<AppState>('/txns/recat', { method: 'POST', body: JSON.stringify({ ids, cat }) }),
  /** What one unit of each currency is worth in `base`. */
  fx: (base: string) => request<{ base: string; rates: Record<string, number>; at: number }>(`/fx?base=${encodeURIComponent(base)}`),
  /** Fetch a receipt on demand — images are never part of the state bundle. */
  txnPhoto: (id: string) => request<{ photo: string }>(`/txns/${id}/photo`),
  setTxnPhoto: (id: string, photo: string | null) =>
    request<AppState>(`/txns/${id}/photo`, { method: 'PUT', body: JSON.stringify({ photo }) }),

  // ---- Accountability partners ----
  // Deliberately outside the app state: this is another person's information,
  // it changes without anything happening on this device, and it must never be
  // served from the offline cache. Every read is a live read.
  partner: () => request<PartnerState>('/partner'),
  setPartnerIdentity: (b: { dob?: string; gender?: string | null }) =>
    request<{ ok: boolean }>('/partner/me', { method: 'PATCH', body: JSON.stringify(b) }),
  findPartner: (want: string) =>
    request<{ matched: boolean; queued: boolean }>('/partner/find', { method: 'POST', body: JSON.stringify({ want }) }),
  cancelPartnerSearch: () => request<{ ok: boolean }>('/partner/cancel', { method: 'POST' }),
  /** `module` is a tracker name, or 'chat' with `on` for the chat consent. */
  setPartnerShare: (b: { module: string; level?: number; on?: boolean }) =>
    request<{ ok: boolean }>('/partner/share', { method: 'PATCH', body: JSON.stringify(b) }),
  sendPartnerNote: (b: { module: string | null; body: string }) =>
    request<{ ok: boolean }>('/partner/note', { method: 'POST', body: JSON.stringify(b) }),
  markPartnerSeen: () => request<{ ok: boolean }>('/partner/seen', { method: 'POST' }),
  endPartnership: () => request<{ ok: boolean }>('/partner/end', { method: 'POST' }),
  reportPartner: (b: { reason: string; detail?: string }) =>
    request<{ ok: boolean }>('/partner/report', { method: 'POST', body: JSON.stringify(b) }),

  sendVerifyEmail: () => request<{ ok: boolean; already?: boolean }>('/verify/send', { method: 'POST' }),
  /** Confirm the account's address by signing in to the Google account that has it. */
  verifyWithGoogle: (credential: string) => request<AppState>('/verify/google', { method: 'POST', body: JSON.stringify({ credential }) }),
  confirmEmail: (token: string) =>
    request<{ ok: boolean }>('/verify/confirm', { method: 'POST', body: JSON.stringify({ token }) }),


  addMilestone: (b: { name: string; since: string; color: string; icon: string }) =>
    request<AppState>('/milestones', { method: 'POST', body: JSON.stringify(b) }),
  editMilestone: (id: string, b: { name: string; since: string; color: string; icon: string }) =>
    request<AppState>(`/milestones/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteMilestone: (id: string) => request<AppState>(`/milestones/${id}`, { method: 'DELETE' }),

  // Each day's steps from Health Connect; a day that reaches the goal ticks
  // the Steps habit (the days it ticked come back in `ticked`).
  syncSteps: (days: { day: string; count: number; source?: string | null }[]) =>
    request<AppState & { ticked?: string[] }>('/steps', { method: 'POST', body: JSON.stringify({ days }) }),

  // Sleep and workouts read from Health Connect, saved as Orpit entries.
  healthImport: (b: { nights: unknown[]; workouts: unknown[] }) =>
    request<AppState & { imported?: { nights: number; workouts: number; skipped: number } }>('/health/import', { method: 'POST', body: JSON.stringify(b) }),

  // Fitbit, read through Google by the server (server/src/fitbit.ts):
  // where to sign in, bring in what's new, and forget the link.
  fitbitConnect: (ret: 'app' | 'web') => request<{ url: string }>(`/fitbit/connect?ret=${ret}`),
  fitbitSync: () =>
    request<AppState & { imported?: { nights: number; workouts: number; steps: number } }>('/fitbit/sync', { method: 'POST' }),
  fitbitDisconnect: () => request<AppState>('/fitbit', { method: 'DELETE' }),

  // "Get better tomorrow": a day's reflection, saved whole. Both parts empty takes it back.
  saveReflection: (day: string, b: { summary: string | null; body: string | null }) =>
    request<AppState>(`/reflections/${day}`, { method: 'PUT', body: JSON.stringify(b) }),
  deleteReflection: (day: string) => request<AppState>(`/reflections/${day}`, { method: 'DELETE' }),

  // Notes: a day's page in full (the state only carries its outline), saved
  // whole. A page with nothing written or drawn on it isn't kept.
  page: (day: string) => request<Page>(`/pages/${day}`),
  savePage: (day: string, b: PageLook & { body: string; strokes: Stroke[] }) =>
    request<AppState>(`/pages/${day}`, { method: 'PUT', body: JSON.stringify(b) }),
  deletePage: (day: string) => request<AppState>(`/pages/${day}`, { method: 'DELETE' }),

  // To-do lists
  addTodoList: (b: { name: string; color: string; icon: string }) => request<AppState>('/todo-lists', { method: 'POST', body: JSON.stringify(b) }),
  editTodoList: (id: string, b: { name: string; color: string; icon: string }) =>
    request<AppState>(`/todo-lists/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  orderTodoLists: (ids: string[]) => request<AppState>('/todo-lists/order', { method: 'PATCH', body: JSON.stringify({ ids }) }),
  clearDoneTodos: (listId: string) => request<AppState>(`/todo-lists/${listId}/done`, { method: 'DELETE' }),
  deleteTodoList: (id: string) => request<AppState>(`/todo-lists/${id}`, { method: 'DELETE' }),
  addTodo: (b: { listId: string; title: string; note?: string | null; due?: string | null }, opId?: string) =>
    request<AppState>('/todos', { method: 'POST', body: JSON.stringify(b) }, opId),
  editTodo: (id: string, b: { title?: string; note?: string | null; due?: string | null; listId?: string }) =>
    request<AppState>(`/todos/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  setTodoDone: (id: string, done: boolean) => request<AppState>(`/todos/${id}/done`, { method: 'POST', body: JSON.stringify({ done }) }),
  orderTodos: (ids: string[]) => request<AppState>('/todos/order', { method: 'PATCH', body: JSON.stringify({ ids }) }),
  deleteTodo: (id: string) => request<AppState>(`/todos/${id}`, { method: 'DELETE' }),

  addAccount: (b: { name: string; type: string; color: string; opening: number }) =>
    request<AppState>('/accounts', { method: 'POST', body: JSON.stringify(b) }),
  editAccount: (id: string, b: { name: string; type: string; color: string; opening: number; balanceNow?: number }) =>
    request<AppState>(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  mergeAccount: (id: string, into: string) =>
    request<AppState>(`/accounts/${id}/merge`, { method: 'POST', body: JSON.stringify({ into }) }),
  unlinkAccount: (id: string, link: { sender: string; card: string | null }) =>
    request<AppState>(`/accounts/${id}/unlink`, { method: 'POST', body: JSON.stringify(link) }),
  deleteAccount: (id: string) => request<AppState>(`/accounts/${id}`, { method: 'DELETE' }),

  addFcat: (b: { name: string; icon: string; color: string; kind: string }) =>
    request<AppState>('/fcats', { method: 'POST', body: JSON.stringify(b) }),
  editFcat: (id: string, b: { name: string; icon: string; color: string; kind: string }) =>
    request<AppState>(`/fcats/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteFcat: (id: string) => request<AppState>(`/fcats/${id}`, { method: 'DELETE' }),

  addBudget: (b: { cat: string; limit: number; rollover?: boolean }) =>
    request<AppState>('/budgets', { method: 'POST', body: JSON.stringify(b) }),
  editBudget: (id: string, b: { cat: string; limit: number; rollover?: boolean }) =>
    request<AppState>(`/budgets/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteBudget: (id: string) => request<AppState>(`/budgets/${id}`, { method: 'DELETE' }),

  addGoal: (b: { name: string; target: number; current: number; color: string; dueTs: number | null; accId?: string | null }) =>
    request<AppState>('/goals', { method: 'POST', body: JSON.stringify(b) }),
  editGoal: (id: string, b: { name: string; target: number; current: number; color: string; dueTs: number | null; accId?: string | null }) =>
    request<AppState>(`/goals/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteGoal: (id: string) => request<AppState>(`/goals/${id}`, { method: 'DELETE' }),

  addRecurring: (b: { name: string; cat: string; accId: string | null; amount: number; freq: string; income?: boolean; nextTs?: number | null }) =>
    request<AppState>('/recurring', { method: 'POST', body: JSON.stringify(b) }),
  editRecurring: (id: string, b: { name: string; cat: string; accId: string | null; amount: number; freq: string; income?: boolean }) =>
    request<AppState>(`/recurring/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteRecurring: (id: string) => request<AppState>(`/recurring/${id}`, { method: 'DELETE' }),

  addCounter: (b: { name: string; unit: string; color: string; icon: string; step: number }) =>
    request<AppState>('/counters', { method: 'POST', body: JSON.stringify(b) }),
  editCounter: (id: string, b: { name: string; unit: string; color: string; icon: string; step: number }) =>
    request<AppState>(`/counters/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  deleteCounter: (id: string) => request<AppState>(`/counters/${id}`, { method: 'DELETE' }),
  // `ts` is required for the same reason as toggleHabit's `day`: without it the
  // server stamps its own clock, so anything logged offline lands on the day it
  // synced rather than the day it happened.
  logCounter: (id: string, amount: number, ts: number) =>
    request<AppState>(`/counters/${id}/log`, { method: 'POST', body: JSON.stringify({ amount, ts }) }),

  reset: () => request<AppState>('/reset', { method: 'POST' }),
  // Workout presets
  addTemplate: (b: { name: string; catId: string | null; dur: number; intensity: string | null }) =>
    request<AppState>('/wtemplates', { method: 'POST', body: JSON.stringify(b) }),
  deleteTemplate: (id: string) => request<AppState>(`/wtemplates/${id}`, { method: 'DELETE' }),
  // Account security
  changePassword: (current: string, next: string) =>
    request<{ ok: boolean }>('/me/password', { method: 'POST', body: JSON.stringify({ current, next }) }),
  signOutOthers: () => request<{ token: string }>('/me/signout-others', { method: 'POST' }),
  // Restore a previously exported file (additive — never deletes)
  importData: (data: unknown) =>
    request<{ added: number; skipped: number; failed: number; state: AppState }>('/import', { method: 'POST', body: JSON.stringify({ data }) }),
  // Deletes the whole user account (not a finance account — see deleteAccount).
  deleteMyAccount: (password: string) =>
    request<{ ok: boolean }>('/me', { method: 'DELETE', body: JSON.stringify({ password }) }),
  /** Retention and feature use, from the usage counts. */
  adminMetrics: (password: string) =>
    request<AdminMetrics>('/admin/metrics', { headers: { 'x-admin-password': password } }),
  adminErrors: (password: string) =>
    request<{ items: ClientErrorItem[] }>('/admin/errors', { headers: { 'x-admin-password': password } }),
};
