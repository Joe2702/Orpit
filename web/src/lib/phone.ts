import { registerPlugin } from '@capacitor/core';
import { daysLabel, money, moneySign } from './format';
import { enabled, setFocus } from './modules';
import { isIOS } from './platform';
import { lockEnabled } from './appLock';
import type { AppState } from '../types';
import { date, t, tData } from '../i18n';

// Orpit on the iPhone's own Home Screen: what holding its icon offers, and
// what the phone's search finds (ios/App/App/Plugins/OrbitPhone.swift). Every
// one of them is a link back into the app (lib/shortcuts.ts).
//
// The search index stays on the phone. With App lock on, nothing is put in it:
// a lock that a swipe down on the Home Screen walks around isn't one.

export interface QuickItem {
  link: string;
  title: string;
  /** The name of one of Apple's symbols. */
  icon: string;
}
export interface FoundItem {
  link: string;
  title: string;
  text: string;
  words?: string[];
  at?: number;
}
export type FoundKind = 'habit' | 'todo' | 'note' | 'txn';

/** What holding the icon offers, of what they track. The phone shows four at most. */
export function quickItems(s: AppState): QuickItem[] {
  return [
    enabled(s, 'finances') && { link: 'orbit://log/expense', title: t('Add expense'), icon: 'creditcard' },
    enabled(s, 'workouts') && { link: 'orbit://start/workout', title: t('Start a workout'), icon: 'dumbbell' },
    enabled(s, 'sleep') && { link: 'orbit://log/sleep', title: t('Log sleep'), icon: 'moon' },
    enabled(s, 'todos') && { link: 'orbit://log/todo', title: t('Add a task'), icon: 'checklist' },
    { link: 'orbit://log/note', title: t('Write a note'), icon: 'square.and.pencil' },
  ].filter((x): x is QuickItem => !!x).slice(0, 4);
}

/** The newest payments, enough for well over a year of most people's. */
const MAX_TXNS = 1000;
const line = (parts: (string | null | undefined | false)[]): string => parts.filter(Boolean).join(' · ');
const link = (kind: FoundKind, id: string) => `orbit://item/${kind}/${encodeURIComponent(id)}`;
const dayOf = (day: string) => date(new Date(`${day}T12:00:00`), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

/** Everything the phone's search may find, by kind. */
export function foundItems(s: AppState): Record<FoundKind, FoundItem[]> {
  const lists = new Map(s.todoLists.map((l) => [l.id, l.name]));
  return {
    habit: !enabled(s, 'habits') ? [] : s.habits.filter((h) => !h.archived).map((h) => ({ link: link('habit', h.id), title: tData(h.name), text: line([t('Habit'), daysLabel(h.days)]), words: h.why ? [h.why] : undefined })),
    todo: !enabled(s, 'todos') ? [] : s.todos.filter((x) => !x.doneTs).map((x) => ({ link: link('todo', x.id), title: x.title, text: line([tData(lists.get(x.listId) ?? t('To-do')), x.due && dayOf(x.due), x.note]) })),
    note: (s.pages ?? []).filter((p) => p.preview).map((p) => ({ link: link('note', p.day), title: dayOf(p.day), text: p.preview, words: [t('Note')], at: p.ts })),
    txn: !enabled(s, 'finances')
      ? []
      : [...s.txns]
          .sort((a, b) => b.ts - a.ts)
          .slice(0, MAX_TXNS)
          .map((x) => ({
            link: link('txn', x.id),
            title: tData(x.name),
            text: line([x.toAccId ? t('Transfer') : tData(x.cat), moneySign(x.toAccId ? '' : x.amount < 0 ? '−' : '+') + money(x.amount), date(x.ts, { year: 'numeric', month: 'short', day: 'numeric' }), x.note]),
            at: x.ts,
          })),
  };
}

// ---- Whether to ----

const OFF_KEY = 'orbit_no_phone_search';
/** A setting of this phone, like the lock. On until it's turned off. */
export function phoneSearchOn(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) !== '1';
  } catch {
    return true;
  }
}
export function setPhoneSearch(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, '1');
  } catch {
    /* without storage there's nothing to remember it in */
  }
}

// ---- The phone's side ----

interface OrbitPhonePlugin {
  link(): Promise<{ url?: string }>;
  quick(o: { items: QuickItem[] }): Promise<void>;
  index(o: { kind: FoundKind; items: FoundItem[] }): Promise<void>;
  focus(): Promise<{ hidden?: string[] }>;
  forget(): Promise<void>;
}
const Native = registerPlugin<OrbitPhonePlugin>('OrbitPhone');

/** What each part was last told, so only what changed is sent again. */
let told: Record<string, string> = {};
let turn: Promise<unknown> = Promise.resolve();
const send = (key: string, value: unknown, go: () => Promise<void>) => {
  const json = JSON.stringify(value);
  if (told[key] === json) return;
  told[key] = json;
  turn = turn.then(go).catch(() => {
    // An app build without it, or the index was busy: the next change tries again.
    delete told[key];
  });
};

/**
 * The links that open Orpit somewhere in it, as they come: a widget, Control
 * Center, the icon, the phone's search. The phone keeps each until it's taken,
 * so one that arrives before the page is up, or while it's asleep, isn't lost.
 */
export function onLink(fn: (url: string) => void): () => void {
  let live = true;
  const take = () => {
    if (!live || document.visibilityState === 'hidden') return;
    Native.link().then(({ url }) => url && fn(url)).catch(() => {});
  };
  window.addEventListener('orpitlink', take);
  document.addEventListener('visibilitychange', take);
  take();
  return () => {
    live = false;
    window.removeEventListener('orpitlink', take);
    document.removeEventListener('visibilitychange', take);
  };
}

/** Follow what the phone's Focus hides ("Hide Money" in Work), now and as it changes. */
export function followFocus(): () => void {
  if (!isIOS()) return () => {};
  const take = () => {
    if (document.visibilityState !== 'hidden') Native.focus().then(({ hidden }) => setFocus(hidden ?? [])).catch(() => {});
  };
  window.addEventListener('orpitfocus', take);
  document.addEventListener('visibilitychange', take);
  take();
  return () => {
    window.removeEventListener('orpitfocus', take);
    document.removeEventListener('visibilitychange', take);
  };
}

/** Bring the icon's choices and the phone's search up to date. */
export function syncPhone(s: AppState | null): void {
  if (!s || !isIOS()) return;
  const quick = quickItems(s);
  send('quick', quick, () => Native.quick({ items: quick }));
  const show = phoneSearchOn() && !lockEnabled();
  const found = show ? foundItems(s) : null;
  for (const kind of ['habit', 'todo', 'note', 'txn'] as FoundKind[]) {
    const items = found?.[kind] ?? [];
    send(kind, items, () => Native.index({ kind, items }));
  }
}

/** Signed out: nothing of this account's stays in the phone's search. */
export function forgetPhone(): void {
  if (!isIOS()) return;
  told = {};
  turn = turn.then(() => Native.forget()).catch(() => {});
}
