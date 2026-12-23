import { useSyncExternalStore } from 'react';
import { account } from './offline';
import { isGuest } from './guest';
import type { FitnessPrefs } from '../types';

// The workout being done, the one being written down and the routine being
// edited, kept on this phone as they're typed. Closing the app, a phone call
// or a stray swipe back never loses a set: the page opens again as it was.
//
// Each belongs to the account it was started in. What's in one is lib/gymDraft.ts's
// business; this file stays light because the app shell uses it on every screen.

export interface DraftSet {
  uid: string;
  /** As typed, in the draft's units: weight, reps, time, distance. */
  w: string;
  r: string;
  s: string;
  m: string;
  k?: 'w' | 'd' | 'f';
  rpe?: number;
  done?: boolean;
  /** What to aim for, in kilograms and so on: shown faintly, and taken when a set is ticked empty. */
  aim?: { weight: number | null; reps: number | null; s?: number; m?: number };
  /** The same set last time. */
  last?: { weight: number | null; reps: number; s?: number; m?: number } | null;
}
export interface DraftBlock {
  uid: string;
  ex: string;
  id?: string;
  kind: 'weight' | 'body' | 'time' | 'cardio';
  ss?: number;
  /** Seconds between sets; null for the usual. */
  rest: number | null;
  note: string;
  sets: DraftSet[];
}
export interface Draft {
  name: string;
  catId: string | null;
  blocks: DraftBlock[];
  note: string;
  intensity: string | null;
  routineId: string | null;
  unit: 'kg' | 'lb';
  dist: 'km' | 'mi';
  /** When a live workout began. */
  startedAt: number;
  /** When the last set was ticked, for a workout nobody remembered to finish. */
  lastTick?: number;
  rest?: { until: number; total: number; ex: string } | null;
  /** The workout or routine being changed; null for a new one. */
  editId?: string | null;
  /** Writing one down: the day, the time it started, how long, how far, calories. */
  day?: string;
  time?: string;
  dur?: string;
  far?: string;
  kcal?: string;
  days?: string;
  plan?: string | null;
  /** What it held when it was opened, to tell whether anything was typed (lib/gymDraft essence). */
  was?: string;
}

export type Slot = 'live' | 'log' | 'edit' | 'routine';
const KEY = (s: Slot) => `orbit_gym_${s}`;
const who = () => (isGuest() ? 'guest' : account() ?? 'none');

const mem = new Map<Slot, { raw: string | null; draft: Draft | null }>();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function load(slot: Slot): Draft | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY(slot));
  } catch {
    return mem.get(slot)?.draft ?? null;
  }
  const had = mem.get(slot);
  if (had && had.raw === raw) return had.draft;
  let draft: Draft | null = null;
  try {
    const v = raw ? JSON.parse(raw) : null;
    // One begun without an account carries on in the account just made on this phone.
    if (v?.draft && Array.isArray(v.draft.blocks) && (v.who === who() || v.who === 'guest')) draft = v.draft;
  } catch {
    draft = null;
  }
  mem.set(slot, { raw, draft });
  return draft;
}

export const readDraft = (slot: Slot): Draft | null => load(slot);

export function writeDraft(slot: Slot, draft: Draft | null): void {
  const raw = draft ? JSON.stringify({ who: who(), draft }) : null;
  try {
    if (raw) localStorage.setItem(KEY(slot), raw);
    else localStorage.removeItem(KEY(slot));
    mem.set(slot, { raw, draft });
  } catch {
    // A full phone: it still works until the app closes.
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(KEY(slot));
    } catch {
      /* storage is off altogether */
    }
    mem.set(slot, { raw: kept, draft });
  }
  emit();
}

/** Change a draft in place of the one it was. Nothing happens when there is none. */
export function changeDraft(slot: Slot, fn: (d: Draft) => Draft): void {
  const cur = load(slot);
  if (cur) writeDraft(slot, fn(cur));
}

export function useDraft(slot: Slot): Draft | null {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => load(slot),
    () => null
  );
}

/** Whether a workout is going and whether it's resting, without waking up for every set typed. */
export function useGoing(): { on: boolean; resting: boolean } {
  const v = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => {
      const d = load('live');
      return d ? (d.rest ? 2 : 1) : 0;
    },
    () => 0
  );
  return { on: v > 0, resting: v === 2 };
}

/** Signed out: nothing half-typed stays for whoever signs in next. */
export function forgetDrafts(): void {
  for (const s of ['live', 'log', 'edit', 'routine'] as Slot[]) {
    try {
      localStorage.removeItem(KEY(s));
    } catch {
      /* nothing kept */
    }
    mem.delete(s);
  }
  emit();
}

/** Seconds of rest left, or 0. */
export const restLeft = (d: Pick<Draft, 'rest'> | null, now = Date.now()): number => (d?.rest ? Math.max(0, Math.ceil((d.rest.until - now) / 1000)) : 0);

export type Fit = Required<FitnessPrefs>;
