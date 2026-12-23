import { useMemo } from 'react';
import { useStore } from '../store';
import { api, type WorkoutBody } from '../api';
import { historyOf, type Session } from './gym';
import { fitnessOf } from './training';
import { usePastWorkouts } from './pastWorkouts';
import { readDraft, writeDraft, type Draft } from './gymStore';
import { blankDraft, startDraft, withLast } from './gymDraft';
import { ensureNotificationPermission } from './notify';
import { workoutLoggedMessage } from './endings';
import { t } from '../i18n';
import type { AppState, CustomExercise, FitnessPrefs, Workout, WTemplate } from '../types';

// What every Workouts page starts from: how the person trains, every workout
// there is, and each exercise's history, worked out once however many pages ask.

let memo: { workouts: Workout[]; custom: CustomExercise[] | undefined; history: Map<string, Session[]> } | null = null;
function sharedHistory(workouts: Workout[], custom: CustomExercise[] | undefined): Map<string, Session[]> {
  if (!memo || memo.workouts !== workouts || memo.custom !== custom) memo = { workouts, custom, history: historyOf(workouts, custom) };
  return memo.history;
}
let joined: { now: Workout[]; past: Workout[]; all: Workout[] } | null = null;
function together(now: Workout[], past: Workout[]): Workout[] {
  if (!past.length) return now;
  if (!joined || joined.now !== now || joined.past !== past) {
    const ids = new Set(now.map((w) => w.id));
    joined = { now, past, all: [...now, ...past.filter((w) => !ids.has(w.id))] };
  }
  return joined.all;
}

export function useGym() {
  const { state } = useStore();
  const past = usePastWorkouts(state);
  const f = useMemo(() => fitnessOf(state?.profile), [state?.profile]);
  const workouts = together(state?.workouts ?? [], past);
  const custom = state?.exercises;
  const history = sharedHistory(workouts, custom);
  return { state: state as AppState, f, workouts, custom, history };
}

export function useGymActions() {
  const { state, go, confirm, haptic, mutateOpt } = useStore();
  const { f, custom, history } = useGym();

  /** Begin a live workout, asking first if one is already going. */
  const start = async (from: { routine?: WTemplate; workout?: Workout } | null = null) => {
    const going = readDraft('live');
    if (going) {
      const sets = going.blocks.reduce((a, b) => a + b.sets.filter((s) => s.done).length, 0);
      if (!sets && !going.blocks.length) writeDraft('live', null);
      else if (!(await confirm({ title: t('Start a new workout?'), message: t('One is already going. Starting another throws it away.'), confirmLabel: t('Start new'), cancelLabel: t('Keep it') }))) {
        go('wlive');
        return;
      }
    }
    haptic(14);
    begin(from);
    go('wlive');
  };

  /** Put a new live workout in place, without moving to it. */
  const begin = (from: { routine?: WTemplate; workout?: Workout } | null) => {
    writeDraft('live', startDraft(from, f, history, custom));
    // So a rest can say it's over with the phone in a pocket. Asked once, by the phone itself.
    if (f.rest > 0) void ensureNotificationPermission();
  };

  /** Write one down that already happened, on the page for it: blank, or filled in from a routine or an earlier one. */
  const logPast = (draft?: Draft) => {
    if (draft) writeDraft('log', draft);
    go('wlog');
  };

  /** Save a new workout. It shows at once; the server's answer, or the queue with no signal, follows. */
  const saveNew = (b: WorkoutBody & { name: string; ts: number }, toast?: string): string => {
    const id = 'tmp_' + Date.now();
    const row: Workout = {
      id, name: b.name, catId: b.catId, dur: b.dur, dist: b.dist ?? null, kcal: b.kcal ?? null, intensity: b.intensity ?? null, note: b.note ?? null, sets: b.sets ?? null, source: null, routineId: b.routineId ?? null, ts: b.ts,
    };
    mutateOpt(
      (s) => ({ ...s, workouts: [row, ...s.workouts] }),
      () => api.addWorkout(b),
      toast ?? workoutLoggedMessage([...state!.workouts.map((w) => w.ts), b.ts], b.ts)
    ).catch(() => {});
    return id;
  };

  const saveFitness = (patch: FitnessPrefs) => {
    const next = { ...(state!.profile.fitness || {}), ...patch };
    mutateOpt((s) => ({ ...s, profile: { ...s.profile, fitness: next } }), () => api.updateMe({ fitness: next })).catch(() => {});
  };

  /** Put a draft's exercises beside what was lifted last time. */
  const refresh = (d: Draft): Draft => ({ ...d, blocks: d.blocks.map((b) => withLast(b, history, custom)) });

  return { start, begin, logPast, saveNew, saveFitness, refresh, blank: () => blankDraft(f) };
}
