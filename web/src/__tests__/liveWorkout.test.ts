import { describe, expect, it } from 'vitest';
import { applyLive, inOrder, liveShape, parseLive, type LiveAction } from '../lib/liveWorkout';
import { mapSet, startDraft, tickSet } from '../lib/gymDraft';
import { historyOf } from '../lib/gym';
import { findExercise } from '../lib/exercises';
import type { Draft } from '../lib/gymStore';
import type { RoutineItem, WTemplate, Workout } from '../types';

// The workout as the Lock Screen, the Dynamic Island and the watch have it,
// and what's ticked there coming back.

const FIT = { unit: 'kg', dist: 'km', rest: 90 } as Parameters<typeof liveShape>[1];
const NOW = new Date(2026, 11, 23, 18).getTime();
const lib = (id: string) => findExercise({ id, ex: '' })!;
const item = (id: string, sets: RoutineItem['sets'], more: Partial<RoutineItem> = {}): RoutineItem => ({ ex: lib(id).name, id, rest: null, sets, ...more });
const draftOf = (items: RoutineItem[]): Draft =>
  startDraft({ routine: { id: 'r1', name: 'Push', catId: 'c1', dur: 60, intensity: null, items, plan: null, days: null, note: null } as unknown as WTemplate }, FIT, historyOf([] as Workout[]), [], NOW);
const push = () => draftOf([item('bench', [{ reps: 10, weight: 40, k: 'w' }, { reps: 8, weight: 60 }, { reps: 8, weight: 60 }], { rest: 150 }), item('squat', [{ reps: 5, weight: 100 }])]);
const uid = (d: Draft, b: number, s: number) => d.blocks[b].sets[s].uid;
const tick = (set: string, at = NOW): LiveAction => ({ id: `a${set}`, at, kind: 'set', set });

describe('what the phone is told', () => {
  it('has every set still to do, worded, with its rest after it', () => {
    const w = liveShape(push(), FIT);
    expect([w.name, w.done, w.total, w.startedAt]).toEqual(['Push', 0, 4, NOW]);
    expect(w.steps.map((s) => s.line)).toEqual(['Warm-up', 'Set 1 of 2', 'Set 2 of 2', 'Set 1 of 1']);
    expect(w.steps[1]).toMatchObject({ ex: lib('bench').name, ready: true, rest: 150 });
    expect(w.steps[1].aim).toMatch(/60 kg/);
    // Nothing to rest for after the last set of all.
    expect(w.steps[3].rest).toBe(0);
  });

  it('leaves out what’s done, and says which sets have to be typed', () => {
    let d = push();
    d = tickSet(d, uid(d, 0, 0), FIT, NOW)!;
    d = mapSet(d, d.blocks[1].uid, uid(d, 1, 0), (s) => ({ ...s, aim: undefined, last: null }) as typeof s);
    const w = liveShape(d, FIT);
    expect([w.done, w.steps.length]).toEqual([1, 3]);
    expect(w.steps[2]).toMatchObject({ ready: false, aim: '' });
    expect(w.rest?.until).toBeGreaterThan(NOW);
  });

  it('takes turns in a superset', () => {
    const d = push();
    d.blocks[0].ss = d.blocks[1].ss = 7;
    expect(inOrder(d.blocks).map(({ b }) => d.blocks.indexOf(b))).toEqual([0, 1, 0, 0]);
  });
});

describe('what comes back', () => {
  it('ticks the set as planned, and starts its rest from when it was ticked', () => {
    const d = push();
    const next = applyLive(d, tick(uid(d, 0, 1), NOW), FIT, NOW + 60_000);
    expect(next.blocks[0].sets[1]).toMatchObject({ done: true, w: '60', r: '8' });
    expect(next.rest?.until).toBe(NOW + 150_000);
  });

  it('doesn’t start a rest that’s already over', () => {
    const d = push();
    const next = applyLive(d, tick(uid(d, 0, 1), NOW), FIT, NOW + 600_000);
    expect(next.blocks[0].sets[1].done).toBe(true);
    expect(next.rest).toBeNull();
  });

  it('changes nothing for a set ticked twice, or gone since', () => {
    const d = push();
    const once = applyLive(d, tick(uid(d, 0, 1)), FIT, NOW);
    expect(applyLive(once, tick(uid(d, 0, 1)), FIT, NOW)).toBe(once);
    expect(applyLive(d, tick('gone'), FIT, NOW)).toBe(d);
  });

  it('makes a rest longer or skips it, but only the one it was about', () => {
    const d = push();
    const resting = applyLive(d, tick(uid(d, 0, 1)), FIT, NOW);
    const more: LiveAction = { id: 'r', at: NOW + 10_000, kind: 'rest', until: NOW + 165_000, total: 165 };
    expect(applyLive(resting, more, FIT, NOW + 10_000).rest).toMatchObject({ until: NOW + 165_000, total: 165 });
    expect(applyLive(resting, { ...more, until: null, total: 0 }, FIT, NOW + 10_000).rest).toBeNull();
    // A set ticked in the app since then has a rest of its own.
    const later = applyLive(resting, tick(uid(d, 0, 2), NOW + 20_000), FIT, NOW + 20_000);
    expect(applyLive(later, { ...more, until: null, total: 0 }, FIT, NOW + 21_000)).toBe(later);
  });

  it('drops anything that isn’t one of its own', () => {
    expect(parseLive('not json')).toEqual([]);
    expect(parseLive('{"id":"a"}')).toEqual([]);
    const good = [tick('s1'), { id: 'r', at: 1, kind: 'rest', until: null, total: 0 }];
    expect(parseLive(JSON.stringify([...good, null, { id: 'x', at: 'soon', kind: 'set', set: 's' }, { id: 'y', at: 1, kind: 'rest', until: 'later', total: 1 }, { id: 'z', at: 1, kind: 'wipe' }]))).toEqual(good);
  });
});
