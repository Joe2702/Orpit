import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addSet, aimAt, asDone, blankDraft, blockOf, carryOn, differs, editDraft, filled, fromItems, inUnits, liveMinutes, liveRecords, logDefaults, mapSet, momentOf, moveBlock, pairNext, restFor, routineDraft, savedDist, seal, startDraft,
  takeAim, tally, toItems, toSets, touched, typedSecs, unpair, updatedItems,
} from '../lib/gymDraft';
import { changeDraft, forgetDrafts, readDraft, restLeft, writeDraft, type Draft } from '../lib/gymStore';
import { historyOf } from '../lib/gym';
import { findExercise } from '../lib/exercises';
import type { RoutineItem, WTemplate, Workout, WorkoutSet } from '../types';

const KG = { unit: 'kg', dist: 'km' } as const;
const LB = { unit: 'lb', dist: 'mi' } as const;
const DAY = 86_400_000;
const NOW = new Date(2026, 11, 23, 18).getTime();
const lib = (id: string) => findExercise({ id, ex: '' })!;
const set = (id: string, weight: number | null, reps: number, more: Partial<WorkoutSet> = {}): WorkoutSet => ({ ex: lib(id).name, id, weight, reps, ...more });
const workout = (daysAgo: number, sets: WorkoutSet[], more: Partial<Workout> = {}): Workout => ({ id: `w${daysAgo}`, name: 'Push', catId: 'c1', dur: 60, dist: null, kcal: null, intensity: null, note: null, sets, ts: NOW - daysAgo * DAY, ...more }) as Workout;
const items: RoutineItem[] = [
  { ex: lib('bench').name, id: 'bench', rest: 150, note: 'Elbows in', sets: [{ reps: 10, weight: 40, k: 'w' }, { reps: 8, weight: 60 }, { reps: 8, weight: 60 }] },
  { ex: lib('plank').name, id: 'plank', rest: null, sets: [{ reps: null, weight: null, s: 60 }] },
];
const push = { id: 'r1', name: 'Push', catId: 'c1', dur: 60, intensity: null, items, plan: null, days: null, note: null } as unknown as WTemplate;
const last = workout(4, [set('bench', 45, 10, { b: 0, k: 'w' }), set('bench', 80, 8, { b: 0 }), set('bench', 80, 7, { b: 0 })]);
const history = historyOf([last]);
const live = () => startDraft({ routine: push }, KG, history, [], NOW);
const type = (d: Draft, b: number, s: number, v: Partial<Draft['blocks'][0]['sets'][0]>) => mapSet(d, d.blocks[b].uid, d.blocks[b].sets[s].uid, (x) => ({ ...x, ...v }));

describe('starting a routine', () => {
  it('puts last time beside every set, and aims at the weight last lifted for the plan’s reps', () => {
    const d = live();
    expect([d.name, d.catId, d.routineId]).toEqual(['Push', 'c1', 'r1']);
    expect(d.blocks[0].sets.map((s) => [s.last?.weight, s.aim?.weight, s.aim?.reps])).toEqual([[45, 45, 10], [80, 80, 8], [80, 80, 8]]);
    expect(d.blocks[1].sets[0]).toMatchObject({ last: null, aim: { s: 60 } });
  });
  it('goes on at the same weight when the plan has more sets than last time', () => {
    const four = { ...push, items: [{ ex: lib('bench').name, id: 'bench', rest: null, sets: Array(4).fill({ reps: 6, weight: null }) }] } as WTemplate;
    const [b] = startDraft({ routine: four }, KG, history, [], NOW).blocks;
    expect(b.sets.map((s) => [s.last?.weight, s.aim?.weight, s.aim?.reps])).toEqual([[80, 80, 6], [80, 80, 6], [undefined, 80, 6], [undefined, 80, 6]]);
  });
  it('ticks an empty set as planned, and never overwrites what was typed', () => {
    const [, s] = live().blocks[0].sets;
    expect(takeAim(s, 'weight', KG)).toMatchObject({ w: '80', r: '8' });
    expect(takeAim({ ...s, r: '6' }, 'weight', KG)).toMatchObject({ w: '80', r: '6' });
    expect(takeAim({ ...s, w: '85' }, 'weight', LB)).toMatchObject({ w: '85', r: '8' });
  });
  it('gives an exercise added on the way as many sets as last time, or three', () => {
    expect([blockOf(lib('bench'), history).sets.length, blockOf(lib('squat'), history).sets.length, blockOf(lib('run'), history).sets.length]).toEqual([3, 3, 1]);
  });
});

describe('going along', () => {
  it('carries a changed weight to the sets still to do, but not up a ladder', () => {
    const d = type(live(), 0, 1, { w: '85', r: '8', done: true });
    const b = carryOn(d.blocks[0], d.blocks[0].sets[1].uid, KG);
    expect(b.sets.map((s) => s.aim?.weight)).toEqual([45, 80, 85]);
    const ladder = { ...d.blocks[0], sets: d.blocks[0].sets.map((s, i) => (i === 2 ? { ...s, aim: { weight: 90, reps: 5 } } : s)) };
    expect(carryOn(ladder, ladder.sets[1].uid, KG).sets[2].aim?.weight).toBe(90);
  });
  it('aims every set left at a suggestion, and leaves warm-ups alone', () => {
    const d = type(live(), 0, 1, { done: true });
    expect(aimAt(d.blocks[0], 82.5, 8).sets.map((s) => s.aim?.weight)).toEqual([45, 80, 82.5]);
  });
  it('adds a set like the one before', () => {
    const d = type(live(), 0, 2, { w: '80', r: '8' });
    expect(addSet(d.blocks[0], KG, false).sets[3]).toMatchObject({ w: '', aim: { weight: 80, reps: 8 } });
    expect(addSet(d.blocks[0], KG, true).sets[3]).toMatchObject({ w: '80', r: '8' });
  });
  it('rests after a set for as long as the exercise says, and not inside a superset', () => {
    let d = live();
    const [a, b] = d.blocks.map((x) => x.uid);
    expect([restFor(d, a, 90), restFor(d, b, 90)]).toEqual([150, 90]);
    d = pairNext(d, a);
    expect(d.blocks.map((x) => x.ss)).toEqual([1, 1]);
    expect([restFor(d, a, 90), restFor(d, b, 90)]).toEqual([0, 90]);
    expect(unpair(d, a).blocks.map((x) => x.ss)).toEqual([undefined, undefined]);
  });
  it('takes a superset apart when its exercises are moved away from each other', () => {
    let d: Draft = { ...live(), blocks: [...live().blocks, blockOf(lib('squat'), history)] };
    d = pairNext(d, d.blocks[0].uid);
    d = moveBlock(d, d.blocks[2].uid, -1);
    expect(d.blocks.map((b) => b.ss)).toEqual([undefined, undefined, undefined]);
    expect(moveBlock(d, d.blocks[0].uid, -1)).toBe(d);
  });
  it('counts what’s ticked, leaving warm-ups out of the weight', () => {
    let d = type(live(), 0, 0, { w: '45', r: '10', done: true });
    d = type(d, 0, 1, { w: '80', r: '8', done: true });
    expect(tally(d, KG)).toEqual({ done: 2, total: 4, volume: 640 });
  });
  it('spots a record as it’s ticked, once', () => {
    let d = type(live(), 0, 1, { w: '82.5', r: '8', done: true });
    d = type(d, 0, 2, { w: '82.5', r: '8', done: true });
    const r = liveRecords(d, history, KG);
    expect([...r.keys()]).toEqual([d.blocks[0].sets[1].uid]);
    expect(liveRecords(type(live(), 1, 0, { s: '5:00', done: true }), history, KG).size).toBe(0);
  });
  it('doesn’t count the hours after the last set when finishing was forgotten', () => {
    const d = { ...live(), startedAt: NOW, lastTick: NOW + 50 * 60_000 };
    expect(liveMinutes(d, NOW + 55 * 60_000)).toBe(55);
    expect(liveMinutes(d, NOW + 9 * 3_600_000)).toBe(51);
    expect(liveMinutes(d, NOW + 1000)).toBe(1);
  });
});

describe('what’s saved', () => {
  it('is only the ticked sets of a live workout, with the note once', () => {
    let d = type(live(), 0, 1, { w: '82,5', r: '8', done: true, rpe: 9 });
    d = type(d, 0, 2, { w: '82.5', r: '7' });
    expect(toSets(d, KG, true)).toEqual([{ ex: lib('bench').name, id: 'bench', b: 0, weight: 82.5, reps: 8, rpe: 9, note: 'Elbows in' }]);
    expect(toSets(d, KG).length).toBe(2);
  });
  it('comes back the same from pounds and miles', () => {
    const w = workout(0, [set('bench', 102.0583, 5, { b: 0 }), set('run', null, 0, { b: 1, m: 5000, s: 1500 })]);
    const back = toSets(editDraft(w, LB), LB);
    expect(back[0].weight).toBeCloseTo(102.06, 1);
    expect(back[1].m! / 5000).toBeCloseTo(1, 2);
    expect(toSets(editDraft(w, KG), KG).map((s) => [s.weight, s.reps, s.m, s.s])).toEqual([[102.06, 5, undefined, undefined], [null, 0, 5000, 1500]]);
  });
  it('is the same routine after opening and saving it', () => {
    expect(toItems(routineDraft(push, KG), KG)).toEqual(items);
  });
  it('writes a routine down as done at last time’s weights', () => {
    expect(asDone(items, history, KG)[0].sets.map((s) => [s.w, s.r])).toEqual([['45', '10'], ['80', '8'], ['80', '8']]);
  });
  it('adds up its cardio when no distance was typed', () => {
    const sets = [set('run', null, 0, { m: 3000 }), set('run', null, 0, { m: 2000 })];
    expect([savedDist(blankDraft(KG), sets, KG), savedDist({ ...blankDraft(LB), far: '3' }, sets, LB), savedDist(blankDraft(KG), [], KG)]).toEqual(['5 km', '4.83 km', null]);
  });
  it('knows when a workout strayed from its routine, and updates it without losing its rests', () => {
    const same = [set('bench', 40, 10, { b: 0, k: 'w' }), set('bench', 80, 8, { b: 0 }), set('bench', 80, 8, { b: 0 }), set('plank', null, 0, { b: 1, s: 60 })];
    expect(differs(same, push)).toBe(false);
    expect(differs(same.slice(0, 3), push)).toBe(true);
    expect(updatedItems(same.slice(0, 3), push)).toMatchObject([{ id: 'bench', rest: 150, note: 'Elbows in', sets: [{ weight: 40 }, { weight: 80 }, { weight: 80 }] }]);
  });
});

describe('typing times and units', () => {
  it('reads one small box the way people fill it', () => {
    expect([typedSecs('90', 'time'), typedSecs('130', 'time'), typedSecs('1:30', 'time'), typedSecs('30', 'cardio'), typedSecs('25:30', 'cardio'), typedSecs('', 'time')]).toEqual([90, 90, 90, 1800, 1530, null]);
  });
  it('needs the part that makes a set', () => {
    const s = live().blocks[0].sets[1];
    expect([filled({ ...s, w: '80' }, 'weight', KG), filled({ ...s, r: '8' }, 'weight', KG), filled({ ...s, s: '0:40' }, 'time', KG), filled({ ...s, m: '5' }, 'cardio', KG)]).toEqual([false, true, true, true]);
  });
  it('converts what’s half typed when the units change', () => {
    const d = inUnits(type(live(), 0, 1, { w: '100' }), LB);
    expect([d.unit, d.blocks[0].sets[1].w]).toEqual(['lb', '220.5']);
    expect(inUnits(d, LB)).toBe(d);
  });
});

describe('writing one down', () => {
  it('starts from when it probably began', () => {
    const d = logDefaults([{ dur: 40, ts: 1 }, { dur: 60, ts: 2 }, { dur: 0, ts: 3 }, { dur: 70, ts: 4 }], NOW);
    expect(d).toEqual({ day: '2026-12-23', time: '17:00', dur: '60' });
    expect(logDefaults([], new Date(2026, 11, 23, 0, 10).getTime())).toEqual({ day: '2026-12-22', time: '23:25', dur: '45' });
    expect(momentOf('2026-12-23', '17:00')).toBe(new Date(2026, 11, 23, 17).getTime());
  });
  it('knows whether there’s anything to lose', () => {
    const d = seal(editDraft(last, KG));
    expect(touched(d)).toBe(false);
    expect(touched({ ...d, note: 'x' })).toBe(true);
    expect(touched(type(d, 0, 0, { w: '46' }))).toBe(true);
  });
  it('fills a preset in with nothing to do', () => {
    expect(fromItems([], KG)).toEqual([]);
  });
});

describe('kept on the phone', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), key: () => null, length: 0, clear: () => store.clear() });
    forgetDrafts();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is there again after the app closes', () => {
    writeDraft('live', live());
    changeDraft('live', (d) => ({ ...d, name: 'Chest' }));
    expect(JSON.parse(store.get('orbit_gym_live')!).draft.name).toBe('Chest');
    expect(readDraft('live')?.name).toBe('Chest');
    expect(readDraft('log')).toBeNull();
  });
  it('isn’t shown to whoever signs in next', () => {
    store.set('orbit_gym_live', JSON.stringify({ who: 'someone-else', draft: live() }));
    expect(readDraft('live')).toBeNull();
    store.set('orbit_gym_live', JSON.stringify({ who: 'guest', draft: live() }));
    expect(readDraft('live')?.name).toBe('Push');
    forgetDrafts();
    expect([readDraft('live'), store.size]).toEqual([null, 0]);
  });
  it('survives something broken where it was kept', () => {
    store.set('orbit_gym_live', '{"who":"none","draft":{');
    expect(readDraft('live')).toBeNull();
    changeDraft('live', () => { throw new Error('nothing to change'); });
  });
  it('counts a rest down to nothing', () => {
    const rest = { until: NOW + 30_000, total: 90, ex: 'Bench' };
    expect([restLeft({ rest }, NOW), restLeft({ rest }, NOW + 60_000), restLeft(null)]).toEqual([30, 0, 0]);
  });
});
