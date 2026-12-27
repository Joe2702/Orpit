import { getLang, num, t, tk, tn } from '../i18n';
import { ago, dayKey, hm, minutes } from './format';
import type { PartnerCard, Page } from '../types';

// Friends, the leaderboard, accountability partners and shared notes: the
// shapes the server sends (server/src/friends.ts, partner.ts, sharedNotes.ts)
// and the words both apps put to them. The phone app and the website draw
// their own pages from this.
//
// None of it is part of the app's state or its offline copy: it's other
// people's information, so it's asked for fresh and kept only while the app is
// open (lib/live.ts).

// ---- What can be shown to friends ----

export const AREAS = ['habits', 'workouts', 'steps', 'sleep'] as const;
export type Area = (typeof AREAS)[number];

/** Each area's name, its picture (lib/appIcons) and its colour, the same as on Trends. */
export const AREA: Record<Area, { label: string; icon: 'sprout' | 'dumbbell' | 'shoe' | 'bed'; color: string; seen: string }> = {
  habits: { label: tk('Habits'), icon: 'sprout', color: 'var(--area-habits)', seen: tk('How many of your check-ins you did') },
  workouts: { label: tk('Workouts'), icon: 'dumbbell', color: 'var(--area-workouts)', seen: tk('How many workouts, and for how long') },
  steps: { label: tk('Steps'), icon: 'shoe', color: 'var(--area-counters)', seen: tk('Your steps a day, against your goal') },
  sleep: { label: tk('Sleep'), icon: 'bed', color: 'var(--area-sleep)', seen: tk('How long you sleep, against your goal') },
};

/** What can be shown to a partner: the same, and two that never go to all friends. */
export const TRACKER: Record<PartnerCard['module'], { label: string; icon: 'sprout' | 'dumbbell' | 'shoe' | 'bed' | 'tally' | 'wallet'; color: string }> = {
  ...AREA,
  counters: { label: tk('Counters'), icon: 'tally', color: 'var(--area-counters)' },
  finances: { label: tk('Money'), icon: 'wallet', color: 'var(--area-money)' },
};

/** What someone new to it starts with. Steps and sleep say more about a day, so they wait to be asked for. */
export const FIRST_SHOWS: Area[] = ['habits', 'workouts'];

export interface Face {
  id: string;
  name: string;
  avatar: string | null;
}
export interface Friend extends Face {
  since: number;
  /** The accountability partner, too. */
  partner: boolean;
}
export interface Asking extends Face {
  ts: number;
}
export interface FriendsInfo {
  /** Whether they've chosen what friends see yet. */
  started: boolean;
  shows: Area[];
  findEmail: boolean;
  /** The last three digits of the number they can be found by. */
  phoneHint: string | null;
  code: string;
  /** Their email address is confirmed, so it can be found by. */
  emailOk: boolean;
  friends: Friend[];
  asks: Asking[];
  asked: Asking[];
  cheers: { id: string; name: string; ts: number; fresh: boolean }[];
}
export interface News {
  friends: number;
  asks: number;
  partnerAsks: number;
  cheers: number;
  joined: number;
  notes: number;
  messages: number;
}
/** What's waiting on the Friends page. Shared notes have a count of their own. */
export const newsCount = (n: News | null | undefined): number => (n ? n.asks + n.partnerAsks + n.cheers + n.joined + n.messages : 0);

/** One area of someone's plan: how much of it was kept, day by day, and the figures behind it. */
export interface Part {
  pct: number;
  /** The last seven days, oldest first, 0 to 1; null where there was nothing to do. */
  week: (number | null)[];
  n: Record<string, number>;
}
export interface BoardRow {
  id: string;
  me: boolean;
  score: number | null;
  streak: number;
  parts: Partial<Record<Area, Part | null>>;
  cheered: boolean;
}
export interface Board {
  days: 7 | 30;
  rows: BoardRow[];
}
export type BoardBy = 'all' | Area;

export interface Match {
  /** The number or address that found them. */
  via: string;
  name: string;
  avatar: string | null;
  state: 'new' | 'friend' | 'asked' | 'asks';
  /** Lets this phone ask this one person, for an hour. */
  pass: string;
}

export interface SharedNote {
  id: string;
  mine: boolean;
  ownerId: string;
  ownerName: string;
  ownerAvatar: string | null;
  /** The journal page it's a copy of; null when it was written in the box. */
  day: string | null;
  title: string | null;
  preview: string;
  marks: number;
  typeface: string;
  ink: string;
  paper: string;
  ts: number;
  fresh: boolean;
  replies: number;
  /** Who it's shared with; only its owner is told. */
  people: { id: string; name: string; seen: boolean }[] | null;
}
export interface SharedNoteFull extends SharedNote, Pick<Page, 'body' | 'size' | 'strokes'> {
  thread: { id: string; mine: boolean; name: string; body: string; ts: number }[];
}

// ---- Words ----

export const firstName = (name: string): string => name.trim().split(/\s+/)[0] || t('Someone');

/** The figure for one area, in words: "18 of 21 check-ins". */
export function partLine(a: Area, p: Part): string {
  const n = p.n;
  if (a === 'habits') return t('{done} of {planned} check-ins', { done: n.done, planned: n.planned });
  if (a === 'workouts') return n.mins ? `${tn(n.sessions, 'One workout', '{n} workouts')} · ${minutes(n.mins)}` : tn(n.sessions, 'One workout', '{n} workouts');
  if (a === 'steps') return t('{n} steps a day', { n: num(n.avg) });
  return t('{time} a night', { time: hm(n.avg / 60) });
}
/** And what it's measured against: "Goal 4 a week". */
export function goalLine(a: Area, p: Part): string {
  const n = p.n;
  if (a === 'workouts') return t('Goal {n} a week', { n: n.goal });
  if (a === 'steps') return t('Goal {n} a day', { n: num(n.goal) });
  if (a === 'sleep') return tn(n.days, 'Goal reached {done} of {n} night', 'Goal reached {done} of {n} nights', { done: n.reached });
  return '';
}

/**
 * The board, ranked by one area or by everything. Someone who shows nothing
 * for it (or has nothing yet) is at the end with no place; people level with
 * each other share one.
 */
export function ranked(rows: BoardRow[], by: BoardBy): { row: BoardRow; pct: number | null; place: number | null }[] {
  const of = (r: BoardRow) => (by === 'all' ? r.score : r.parts[by]?.pct ?? null);
  const list = rows
    .map((row, i) => ({ row, pct: of(row), i }))
    .sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1) || b.row.streak - a.row.streak || a.i - b.i);
  return list.map(({ row, pct }) => ({ row, pct, place: pct == null ? null : 1 + list.filter((x) => x.pct != null && x.pct > pct).length }));
}

/** What a partner's card says in figures (server/src/partner.ts nums), in the reader's language. */
export function cardFigures(c: PartnerCard): { label: string; value: string }[] {
  const n = c.nums as Record<string, any> | undefined;
  if (!n) return c.stats ?? [];
  switch (c.module) {
    case 'habits':
      return [{ label: t('Today'), value: t('{done} of {total}', { done: n.done, total: n.total }) }, { label: t('This week'), value: tn(n.week, 'One check-in', '{n} check-ins') }];
    case 'workouts':
      return [{ label: t('This week'), value: tn(n.sessions, 'One workout', '{n} workouts') }, { label: t('Time'), value: minutes(n.mins) }];
    case 'steps':
      return [{ label: t('Today'), value: num(n.today) }, { label: t('Average'), value: num(n.avg) }, { label: t('Goal'), value: num(n.goal) }];
    case 'sleep':
      return n.nights ? [{ label: t('Average'), value: hm(n.avg / 60) }, { label: t('Goal reached'), value: t('{done} of {total}', { done: n.reached, total: n.nights }) }] : [];
    case 'counters':
      return [{ label: t('This week'), value: tn(n.logs, 'One entry', '{n} entries') }];
    default:
      return [{ label: t('Spent this week'), value: `${num(Math.round(n.spent))} ${n.currency}` }, { label: t('Logged'), value: tn(n.entries, 'One entry', '{n} entries') }];
  }
}

/** A shared note's first line, for a list: its title, else how it starts, else that it's drawn. */
export const noteTitle = (n: Pick<SharedNote, 'title' | 'preview' | 'marks'>): string => n.title || n.preview.trim().split('\n')[0].slice(0, 80) || (n.marks ? t('A drawing') : t('Note'));
/** "From Sara · 2 hours ago", or who it went to. */
export function noteFrom(n: SharedNote): string {
  const who = !n.mine
    ? t('From {name}', { name: firstName(n.ownerName) })
    : !n.people?.length
      ? t('Only you now')
      : n.people.length <= 2
        ? t('With {names}', { names: n.people.map((p) => firstName(p.name)).join(getLang() === 'ar' ? ' و' : ' and ') })
        : tn(n.people.length, 'With one friend', 'With {n} friends');
  return `${who} · ${ago(n.ts)}`;
}

/** The last seven days' letters, oldest first, for under a week's bars. */
export function weekDays(now = Date.now()): Date[] {
  const today = new Date(`${dayKey(now)}T12:00:00`);
  return Array.from({ length: 7 }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + i, 12));
}

// ---- Invites ----

const SITE = 'https://orpitapp.com';
export const inviteLink = (code: string): string => `${SITE}/add/${code}`;
export const inviteText = (code: string): string => t('I’m using Orpit to keep up my habits. Join me and we can keep each other going: {link}', { link: inviteLink(code) });
/** A code in two halves, easier to read out. */
export const showCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

const CODE = /^[2-9A-HJ-NP-Z]{8}$/;
/** The code in whatever was typed or pasted: the code itself, a link, or a whole message with one in it. */
export function readInvite(text: string | null | undefined): string | null {
  const s = (text || '').trim();
  const link = /\/add\/([0-9a-z-]{8,11})/i.exec(s);
  const c = (link ? link[1] : s).replace(/[\s-]/g, '').toUpperCase();
  return CODE.test(c) ? c : null;
}

/** An invite link opened before signing in, or before Friends was turned on: kept for this visit. */
const WAITING = 'orpit_invite';
export function keepInvite(code: string | null): void {
  try {
    if (code) sessionStorage.setItem(WAITING, code);
    else sessionStorage.removeItem(WAITING);
  } catch {
    /* private window: the link can be opened again */
  }
}
export function waitingInvite(): string | null {
  try {
    return readInvite(sessionStorage.getItem(WAITING));
  } catch {
    return null;
  }
}
