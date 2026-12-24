import { registerPlugin } from '@capacitor/core';
import { changeDraft, readDraft, type Fit } from './gymStore';
import { isIOS } from './platform';
import type { CustomExercise } from '../types';

// Keeps the Lock Screen, the Dynamic Island and the watch in step with the
// workout (ios/App/App/Plugins/OrbitLive.swift). What they're told, and what
// comes back, is lib/liveWorkout.ts's business; it knows every exercise, so
// it's fetched only when there's a workout.

interface OrbitLivePlugin {
  /** Show this workout, or bring what's shown up to date. */
  set(o: { json: string }): Promise<void>;
  /** The workout is over: nothing stays on the Lock Screen. */
  end(): Promise<void>;
  take(): Promise<{ actions: string }>;
  ack(o: { ids: string[] }): Promise<void>;
  addListener(event: 'live', fn: () => void): Promise<{ remove: () => Promise<void> }>;
}
const Native = registerPlugin<OrbitLivePlugin>('OrbitLive');

const words = () => import('./liveWorkout');

let shown: string | null | undefined;
let turn: Promise<void> = Promise.resolve();
const queued = (fn: () => Promise<void>): Promise<void> => (turn = turn.then(fn).catch(() => {}));

/** What was ticked or skipped outside, into the workout. Always before showing it again, or an older one would undo it. */
async function drain(f: Fit): Promise<void> {
  const raw = (await Native.take()).actions;
  if (!raw || raw === '[]') return;
  const { applyLive, parseLive } = await words();
  const actions = parseLive(raw);
  if (readDraft('live')) changeDraft('live', (d) => actions.reduce((x, a) => applyLive(x, a, f), d));
  await Native.ack({ ids: actions.map((a) => a.id) });
  // The phone moved along by itself: show it what the page makes of it.
  shown = undefined;
}

/** Keep the Lock Screen and the watch in step with the workout. */
export function syncLive(f: Fit, custom?: CustomExercise[]): Promise<void> {
  if (!isIOS()) return Promise.resolve();
  return queued(async () => {
    await drain(f);
    const d = readDraft('live');
    const json = d ? JSON.stringify((await words()).liveShape(d, f, custom)) : null;
    if (json === shown) return;
    shown = json;
    if (json) await Native.set({ json });
    else await Native.end();
  });
}

/** Signed out: nothing of this account's stays on the Lock Screen or the watch. */
export function forgetLive(): void {
  if (!isIOS()) return;
  shown = undefined;
  void queued(() => Native.end());
}

/** Called when something is ticked outside while the app is awake. */
export function onLive(fn: () => void): () => void {
  if (!isIOS()) return () => {};
  const h = Native.addListener('live', fn);
  h.catch(() => {});
  return () => void h.then((x) => x.remove()).catch(() => {});
}
