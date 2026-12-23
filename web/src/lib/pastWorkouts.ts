import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../api';
import type { AppState, Workout } from '../types';
import { account } from './offline';

// The state holds four hundred days of workouts. Records are of all time, so
// the Workouts pages ask for the older ones once, when there are any, and keep
// them until the app closes. Without signal the pages simply show what they have.

const NONE: Workout[] = [];
let list: Workout[] = NONE;
let loadedFor: string | null = null;
let busy = false;
const subs = new Set<() => void>();
const set = (next: Workout[]) => {
  list = next;
  subs.forEach((f) => f());
};

/** Something older changed (an import): ask again next time. */
export function forgetPast(): void {
  loadedFor = null;
  if (list.length) set(NONE);
}

export function usePastWorkouts(state: AppState | null): Workout[] {
  const older = state?.archive?.workouts ?? 0;
  useEffect(() => {
    const key = `${account() ?? ''}:${older}`;
    if (!older) {
      if (list.length) set(NONE);
      return;
    }
    if (busy || loadedFor === key) return;
    busy = true;
    api
      .workoutArchive()
      .then((r) => {
        loadedFor = key;
        set(r.workouts || NONE);
      })
      .catch(() => {})
      .finally(() => (busy = false));
  }, [older]);
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => list,
    () => NONE
  );
}
