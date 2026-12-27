// The website talks to the same server as the phone app, with the same sign-in
// token, so someone already signed in on this browser stays signed in.

import type { AppState, Night, Page, PageLook, Stroke, WorkoutSet } from '@core/types';
import { getLang } from './i18n';
import { dayKey } from '@core/lib/format';
import { friendCalls } from '@core/lib/friendCalls';
import { serverError } from '@core/lib/serverError';
import type { SavedEntry } from '@core/lib/journal';
import { networkMessage, serverMessage, sessionEnded, TOKEN_KEY as TOKEN } from '@core/lib/offline';

const BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');

export interface WorkoutBody {
  name?: string;
  catId: string | null;
  dur: number;
  dist?: string | null;
  kcal?: number | null;
  intensity?: string | null;
  note?: string | null;
  sets?: WorkoutSet[] | null;
  routineId?: string | null;
  ts?: number;
}

export const getToken = (): string | null => {
  try {
    return localStorage.getItem(TOKEN);
  } catch {
    return null;
  }
};
export const setToken = (v: string | null) => {
  try {
    if (v) localStorage.setItem(TOKEN, v);
    else localStorage.removeItem(TOKEN);
  } catch {
    /* private window */
  }
};

export class ApiError extends Error {
  /** `over`: this browser's sign-in no longer works. Not every 401 is that; a wrong password is one too. */
  constructor(public status: number, message: string, public over = false) {
    super(message);
  }
}

/** How long to wait for an answer: long enough for the server to wake, and for years of entries to move. */
const patience = (path: string) => (/^\/(export|import)\b/.test(path) ? 300_000 : 75_000);

async function req<T = AppState>(path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  let data: any = null;
  // A server that has stopped answering would otherwise leave the page waiting for minutes.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), patience(path));
  try {
    res = await fetch(`${BASE}/api${path}`, {
      method,
      signal: ctl.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Orpit-Lang': getLang(),
        // The day it is here: a habit made at 1 a.m. starts today, not on the server's yesterday.
        'X-Orpit-Day': dayKey(),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    data = await res.json().catch(() => {
      if (ctl.signal.aborted) throw new Error('timed out');
      return null;
    });
  } catch {
    throw new ApiError(0, networkMessage());
  } finally {
    clearTimeout(timer);
  }
  // A sign-in in regular use is renewed before it runs out. Only if it's still
  // the one this request went out with: they may have signed out since.
  const current = getToken() === token;
  const renewed = res.headers.get('X-Orpit-Token');
  if (renewed && token && current) setToken(renewed);
  if (!res.ok) {
    const over = !!token && current && sessionEnded(res.status, data?.error);
    // A reason the server gave is written for people, except when it's about the server itself.
    const said = data?.error && !(res.status >= 500 && /^(Starting up|Server error)/.test(String(data.error)));
    throw new ApiError(res.status, said ? serverError(String(data.error)) : serverMessage(res.status), over);
  }
  return data as T;
}

export interface Auth {
  token: string;
  state: AppState;
}
type Id = string;
export type HabitBody = { name: string; color: string; target: string; days: string; why?: string | null; cue?: string | null; reminderTime?: string | null; paused?: boolean; archived?: boolean; goal?: number; auto?: 'steps' | 'sleep' };
export type TxnBody = { name: string; cat: string; amount: number; income: boolean; refund?: boolean; accId?: string | null; toAccId?: string | null; adjust?: boolean; note?: string | null; ts?: number };

export interface AdminMetrics {
  active: { d1: number; d7: number; d30: number; users: number } | null;
  cohorts: { week: string; users: number; d1: number | null; w1: number | null; d30: number | null }[];
  features: { name: string; users: number; total: number }[];
  /** The last 30 days, oldest first. */
  daily?: { day: string; people: number; opens: number; signups: number }[];
}

export const api = {
  // Friends, the accountability partner and shared notes: the phone app's own calls.
  ...friendCalls(req),
  // Session
  login: (email: string, password: string) => req<Auth>('/auth/login', 'POST', { email, password }),
  signup: (email: string, password: string, name: string) => req<Auth>('/auth/signup', 'POST', { email, password, name }),
  google: (credential: string) => req<Auth>('/auth/google', 'POST', { credential }),
  requestReset: (email: string) => req<{ ok: boolean }>('/auth/request-reset', 'POST', { email }),
  resetPassword: (token: string, password: string) => req<Auth>('/auth/reset-password', 'POST', { token, password }),
  confirmEmail: (token: string) => req<{ ok: boolean }>('/verify/confirm', 'POST', { token }),
  sendVerify: () => req<{ ok: boolean; already?: boolean }>('/verify/send', 'POST'),
  state: () => req('/state'),
  exportAll: () => req<Record<string, unknown>>('/export'),
  exportReceipts: (after: string) => req<{ receipts: { txnId: string; data: string }[]; next: string | null }>(`/export/receipts?after=${after}`),
  /** The developer's numbers (orpitapp.com/admin), behind the admin password. */
  adminMetrics: (password: string) => req<AdminMetrics>('/admin/metrics', 'GET', undefined, { 'x-admin-password': password }),
  /** One more visit today, for the active-people numbers; the server drops it if they've turned usage counts off. */
  countOpen: (day: string) => req<{ ok: boolean }>('/usage', 'POST', { day, counts: { open: 1 } }),
  /** Something done on the website that the phone counts too (web/src/lib/usage.ts). */
  countUse: (day: string, name: 'page_write' | 'reflect_add' | 'report_view' | 'recap_share' | 'friends_open' | 'partner_open' | 'friend_add' | 'note_share') => req<{ ok: boolean }>('/usage', 'POST', { day, counts: { [name]: 1 } }),
  importData: (data: unknown) => req<{ added: number; skipped: number; failed: number; state: AppState }>('/import', 'POST', { data }),

  // Profile
  updateMe: (patch: Partial<AppState['profile']>) => req('/me', 'PATCH', patch),
  /** Signs every other device out; the token is this browser's new sign-in. */
  changePassword: (current: string, next: string) => req<{ ok: boolean; token?: string }>('/me/password', 'POST', { current, next }),
  signOutOthers: () => req<{ token: string }>('/me/signout-others', 'POST'),
  deleteMe: (password: string) => req<{ ok: boolean }>('/me', 'DELETE', { password }),

  // Habits
  addHabit: (b: HabitBody) => req('/habits', 'POST', b),
  editHabit: (id: Id, b: HabitBody) => req(`/habits/${id}`, 'PATCH', b),
  deleteHabit: (id: Id) => req(`/habits/${id}`, 'DELETE'),
  orderHabits: (ids: Id[]) => req('/habits/order', 'PATCH', { ids }),
  toggleHabit: (id: Id, day: string) => req(`/habits/${id}/toggle`, 'POST', { day }),

  // Training and sleep
  addWorkout: (b: WorkoutBody) => req('/workouts', 'POST', b),
  editWorkout: (id: Id, b: Partial<WorkoutBody>) => req(`/workouts/${id}`, 'PATCH', b),
  deleteWorkout: (id: Id) => req(`/workouts/${id}`, 'DELETE'),
  addWCat: (b: { name: string; color: string }) => req('/categories', 'POST', b),
  editWCat: (id: Id, b: { name: string; color: string }) => req(`/categories/${id}`, 'PATCH', b),
  deleteWCat: (id: Id) => req(`/categories/${id}`, 'DELETE'),
  addNight: (b: Partial<Night> & { quick?: boolean }) => req('/nights', 'POST', b),
  deleteNight: (id: Id) => req(`/nights/${id}`, 'DELETE'),
  editNight: (id: Id, b: Partial<Night>) => req(`/nights/${id}`, 'PATCH', b),

  // Money
  addTxn: (b: TxnBody) => req('/txns', 'POST', b),
  editTxn: (id: Id, b: TxnBody) => req(`/txns/${id}`, 'PATCH', b),
  deleteTxn: (id: Id) => req(`/txns/${id}`, 'DELETE'),
  deleteTxns: (ids: Id[]) => req('/txns/delete', 'POST', { ids }),
  markReviewed: (ids: Id[]) => req('/txns/reviewed', 'POST', { ids }),
  recategorise: (ids: Id[], cat: string) => req('/txns/recat', 'POST', { ids, cat }),
  answerSame: (id: Id, same: boolean) => req(`/txns/${id}/same`, 'POST', { same }),
  addAccount: (b: { name: string; type: string; color: string; opening: number }) => req('/accounts', 'POST', b),
  editAccount: (id: Id, b: { name: string; type: string; color: string; opening: number; balanceNow?: number }) => req(`/accounts/${id}`, 'PATCH', b),
  deleteAccount: (id: Id) => req(`/accounts/${id}`, 'DELETE'),
  addFcat: (b: { name: string; icon: string; color: string; kind: string }) => req('/fcats', 'POST', b),
  editFcat: (id: Id, b: { name: string; icon: string; color: string; kind: string }) => req(`/fcats/${id}`, 'PATCH', b),
  deleteFcat: (id: Id) => req(`/fcats/${id}`, 'DELETE'),
  addBudget: (b: { cat: string; limit: number; rollover?: boolean }) => req('/budgets', 'POST', b),
  editBudget: (id: Id, b: { cat: string; limit: number; rollover?: boolean }) => req(`/budgets/${id}`, 'PATCH', b),
  deleteBudget: (id: Id) => req(`/budgets/${id}`, 'DELETE'),
  addGoal: (b: { name: string; target: number; current: number; color: string; dueTs: number | null; accId?: string | null }) => req('/goals', 'POST', b),
  editGoal: (id: Id, b: { name: string; target: number; current: number; color: string; dueTs: number | null; accId?: string | null }) => req(`/goals/${id}`, 'PATCH', b),
  deleteGoal: (id: Id) => req(`/goals/${id}`, 'DELETE'),
  addBill: (b: { name: string; cat: string; accId: string | null; amount: number; freq: string; income?: boolean; nextTs?: number | null }) => req('/recurring', 'POST', b),
  editBill: (id: Id, b: { name: string; cat: string; accId: string | null; amount: number; freq: string; income?: boolean; nextTs?: number }) => req(`/recurring/${id}`, 'PATCH', b),
  deleteBill: (id: Id) => req(`/recurring/${id}`, 'DELETE'),

  // Counters
  addCounter: (b: { name: string; unit: string; color: string; icon: string; step: number }) => req('/counters', 'POST', b),
  editCounter: (id: Id, b: { name: string; unit: string; color: string; icon: string; step: number }) => req(`/counters/${id}`, 'PATCH', b),
  deleteCounter: (id: Id) => req(`/counters/${id}`, 'DELETE'),
  logCounter: (id: Id, amount: number, ts: number) => req(`/counters/${id}/log`, 'POST', { amount, ts }),

  // Tasks
  addList: (b: { name: string; color: string; icon: string }) => req('/todo-lists', 'POST', b),
  editList: (id: Id, b: { name: string; color: string; icon: string }) => req(`/todo-lists/${id}`, 'PATCH', b),
  deleteList: (id: Id) => req(`/todo-lists/${id}`, 'DELETE'),
  clearDone: (listId: Id) => req(`/todo-lists/${listId}/done`, 'DELETE'),
  addTodo: (b: { listId: string; title: string; note?: string | null; due?: string | null }) => req('/todos', 'POST', b),
  editTodo: (id: Id, b: { title?: string; note?: string | null; due?: string | null; listId?: string }) => req(`/todos/${id}`, 'PATCH', b),
  setTodoDone: (id: Id, done: boolean) => req(`/todos/${id}/done`, 'POST', { done }),
  deleteTodo: (id: Id) => req(`/todos/${id}`, 'DELETE'),

  // Journal. The state has only each page's outline; the page is fetched when it's opened.
  saveReflection: (day: string, b: SavedEntry) => req(`/reflections/${day}`, 'PUT', b),
  page: (day: string) => req<Page>(`/pages/${day}`),
  savePage: (day: string, b: PageLook & { body: string; strokes: Stroke[] }) => req(`/pages/${day}`, 'PUT', b),
};
