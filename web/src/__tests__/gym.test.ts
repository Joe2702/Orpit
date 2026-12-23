import { afterEach, describe, expect, it } from 'vitest';
import { blocksOf, clock, distSaved, fitnessOf, fromKg, guessCategory, historyOf, measureKept, measureShown, muscleSets, myBar, newRecords, nextRoutine, oneRepMax, paceText, parseClockSecs, parseDist, parseNum, plates, recordsOf, routineFrom, routineMinutes, sleepStrength, stepUp, suggest, toKg, volume, warmups, weekCount, weekDays, weekStreak, workSets } from '../lib/gym';
import { LIBRARY, exerciseKey, exerciseName, findExercise, normName, searchExercises, setName } from '../lib/exercises';
import { PLANS, planItems, planRoutines } from '../lib/plans';
import { __setLangForTest } from '../i18n';
import { AR_DATA } from '../i18n/ar';
import type { CustomExercise, WTemplate, Workout, WorkoutSet } from '../types';

afterEach(() => __setLangForTest('en'));

const DAY = 86_400_000;
// A Wednesday.
const NOW = new Date(2026, 11, 23, 18).getTime();
const set = (id: string, weight: number | null, reps: number, more: Partial<WorkoutSet> = {}): WorkoutSet => ({ ex: findExercise({ id, ex: '' })?.name ?? id, id, weight, reps, ...more });
let n = 0;
const workout = (daysAgo: number, sets: WorkoutSet[] | null = null, more: Partial<Workout> = {}): Workout =>
  ({ id: `w${++n}`, name: 'Workout', catId: null, dur: 60, dist: null, kcal: null, intensity: null, note: null, sets, ts: NOW - daysAgo * DAY, ...more }) as Workout;
const routine = (name: string, more: Partial<WTemplate> = {}): WTemplate =>
  ({ id: `r-${name}`, name, catId: null, dur: 45, intensity: null, items: [{ ex: 'Squat', id: 'squat', rest: null, sets: [{ reps: 5, weight: 100 }] }], plan: null, days: null, note: null, ...more }) as WTemplate;

describe('typing a number', () => {
  it('keeps the decimal, whichever mark it was typed with', () => {
    expect(['22.5', '22,5', '٢٢٫٥', ' 22.5 kg', '۲۲.۵'].map(parseNum)).toEqual([22.5, 22.5, 22.5, 22.5, 22.5]);
    expect(['', 'heavy', '.', '-'].map(parseNum)).toEqual([null, null, null, null]);
    expect(parseNum('1.2.5')).toBe(1.25);
  });
  it('reads a time', () => {
    expect(['1:30', '90', '1:02:05', '٢:١٥'].map(parseClockSecs)).toEqual([90, 90, 3725, 135]);
    expect(parseClockSecs('soon')).toBeNull();
    expect([clock(90), clock(5), clock(3725)]).toEqual(['1:30', '0:05', '1:02:05']);
  });
  it('reads the distances workouts were saved with before', () => {
    expect(['5.2 km', '3 mi', '800 m', '5', '5,5 كم', '400م'].map(parseDist)).toEqual([5200, 4828, 800, 5000, 5500, 400]);
    expect([parseDist(''), parseDist('far'), parseDist(null)]).toEqual([null, null, null]);
    expect([distSaved(5200), distSaved(0), distSaved(null)]).toEqual(['5.2 km', null, null]);
  });
});

describe('units', () => {
  it('shows pounds as they were typed, though kilograms are kept', () => {
    for (let lb = 2.5; lb <= 700; lb += 2.5) expect(fromKg(toKg(lb, 'lb'), 'lb')).toBe(lb);
    for (let kg = 0.25; kg <= 300; kg += 0.25) expect(fromKg(toKg(kg, 'kg'), 'kg')).toBe(kg);
  });
  it('does the same for measurements', () => {
    for (const v of [30, 33.5, 41.2]) expect(measureShown('waist', measureKept('waist', v, 'lb'), 'lb')).toBe(v);
    expect(measureShown('fat', 18.4, 'lb')).toBe(18.4);
  });
  it('fills in what someone hasn’t chosen', () => {
    expect(fitnessOf({ fitness: { unit: 'lb', goal: null as unknown as number } })).toMatchObject({ unit: 'lb', goal: 3, rest: 90 });
    expect(fitnessOf(null).unit).toBe('kg');
  });
  it('gives a pace for a kilometre or a mile', () => {
    expect([paceText(5000, 1500, 'km'), paceText(1609, 480, 'mi'), paceText(0, 100, 'km'), paceText(10, 3600, 'km')]).toEqual(['5:00 /km', '8:00 /mi', null, null]);
  });
});

describe('the exercise library', () => {
  it('has every exercise once, whole, in both languages', () => {
    expect(new Set(LIBRARY.map((e) => e.id)).size).toBe(LIBRARY.length);
    expect(new Set(LIBRARY.map((e) => normName(e.name))).size).toBe(LIBRARY.length);
    expect(new Set(LIBRARY.map((e) => e.ar)).size).toBe(LIBRARY.length);
    for (const e of LIBRARY) {
      expect(e.tip.length, e.id).toBeGreaterThan(10);
      expect(/[\u0600-\u06ff]/.test(e.ar) && /[\u0600-\u06ff]/.test(e.tipAr), e.id).toBe(true);
      expect(e.also.includes(e.muscle), e.id).toBe(false);
    }
  });
  it('finds one by what people call it', () => {
    const first = (q: string) => searchExercises(LIBRARY, q)[0]?.id;
    expect(first('bench press')).toBe('bench');
    expect(searchExercises(LIBRARY, 'rdl').some((e) => e.id === 'rdl')).toBe(true);
    expect(searchExercises(LIBRARY, 'سكوات').length).toBeGreaterThan(1);
    // A treadmill before a crunch.
    expect(searchExercises(LIBRARY, 'run').slice(0, 2).map((e) => e.id)).toEqual(['run', 'treadmill']);
    expect(first('dumbbell curl')).toBe('curl-db');
    expect(searchExercises(LIBRARY, 'zzzz')).toEqual([]);
  });
  it('knows an exercise written by name before it had an id', () => {
    const bench = findExercise({ id: 'bench', ex: '' })!;
    expect(exerciseKey({ ex: ` ${bench.name.toUpperCase()} ` })).toBe('bench');
    expect(exerciseKey({ ex: 'Something of mine' })).toBe(exerciseKey({ ex: 'something  of mine' }));
  });
  it('is named in the language the app is in, and the person’s own as they wrote them', () => {
    __setLangForTest('ar');
    const mine: CustomExercise = { id: 'x-1', name: 'Tyre flip', muscle: 'glutes', also: [], equip: 'other', kind: 'weight', note: null };
    expect(exerciseName(findExercise({ id: 'bench', ex: '' })!)).toMatch(/[\u0600-\u06ff]/);
    expect(setName({ id: 'x-1', ex: 'Tyre' }, [mine])).toBe('Tyre flip');
    expect(setName({ id: 'x-gone', ex: 'Tyre' }, [])).toBe('Tyre');
  });
});

describe('what a workout holds', () => {
  const sets = [set('bench', 40, 10, { b: 0, k: 'w' }), set('bench', 80, 8, { b: 0 }), set('row-bb', 60, 10, { b: 1 }), set('bench', 60, 12, { b: 2 })];
  it('keeps the same exercise done twice as two, and two next to each other apart', () => {
    expect(blocksOf(sets).map((b) => [b.key, b.sets.length])).toEqual([['bench', 2], ['row-bb', 1], ['bench', 1]]);
  });
  it('counts working sets and leaves warm-ups out', () => {
    expect([volume(sets), workSets(sets), volume(null)]).toEqual([80 * 8 + 600 + 720, 3, 0]);
  });
  it('estimates a one-rep max only from sets short enough to tell', () => {
    expect(oneRepMax(100, 1)).toBe(100);
    expect(oneRepMax(100, 5)).toBeCloseTo(116.67, 1);
    expect([oneRepMax(null, 5), oneRepMax(100, 0)]).toEqual([0, 0]);
  });
  it('counts a set for its muscle and half for the ones that help', () => {
    const m = muscleSets([{ sets }]);
    expect(m.chest).toBe(2);
    expect(m.triceps).toBeGreaterThan(0);
    expect(m.triceps).toBeLessThan(m.chest);
  });
  it('becomes a routine with the same exercises and sets', () => {
    expect(routineFrom(sets).map((i) => [i.id, i.sets.length])).toEqual([['bench', 2], ['row-bb', 1], ['bench', 1]]);
  });
});

describe('records', () => {
  const old = workout(7, [set('bench', 80, 8)]);
  it('are the best ever, and the first to reach a figure keeps it', () => {
    const again = workout(3, [set('bench', 80, 8)]);
    const r = recordsOf(historyOf([again, old]).get('bench')!, 'weight');
    expect(r.find((x) => x.kind === 'weight')).toMatchObject({ value: 80, workout: { id: old.id } });
  });
  it('are set by beating them, not by matching them or by a warm-up', () => {
    const news = (w: Workout) => newRecords(w, historyOf([old, w])).map((r) => [r.key, r.kind, r.was]);
    expect(news(workout(0, [set('bench', 82.5, 5)]))).toEqual([['bench', 'weight', 80]]);
    expect(news(workout(0, [set('bench', 80, 8)]))).toEqual([]);
    expect(news(workout(0, [set('bench', 100, 5, { k: 'w' })]))).toEqual([]);
  });
  it('aren’t handed out for an exercise’s first time', () => {
    const first = workout(0, [set('squat', 200, 5)]);
    expect(newRecords(first, historyOf([old, first]))).toEqual([]);
  });
  it('don’t count more help from an assisted machine as progress', () => {
    const list = historyOf([workout(5, [set('pullup-assisted', 40, 8)]), workout(1, [set('pullup-assisted', 60, 8)])]).get('pullup-assisted')!;
    expect(recordsOf(list, 'weight', 'pullup-assisted').map((r) => r.kind)).toEqual(['reps']);
  });
});

describe('what to lift next', () => {
  const last = (...sets: WorkoutSet[]) => historyOf([workout(4, sets)]).values().next().value![0];
  it('goes up when every set reached the target, by the step that exercise can take', () => {
    expect(suggest(last(set('bench', 80, 8), set('bench', 80, 8)), 8, 'bench', [], 'kg')).toEqual({ weight: 82.5, reps: 8, kind: 'up' });
    expect(suggest(last(set('squat', 100, 5), set('squat', 100, 5)), 5, 'squat', [], 'kg')).toMatchObject({ weight: 105, kind: 'up' });
  });
  it('asks for one more rep when it didn’t', () => {
    expect(suggest(last(set('bench', 80, 8), set('bench', 80, 6)), 8, 'bench', [], 'kg')).toEqual({ weight: 80, reps: 7, kind: 'reps' });
  });
  it('says nothing with nothing to go on', () => {
    expect([suggest(undefined, 8, 'bench', [], 'kg'), suggest(last(set('pushup', null, 20)), 20, 'pushup', [], 'kg'), suggest(last(set('pullup-assisted', 40, 8)), 8, 'pullup-assisted', [], 'kg')]).toEqual([null, null, null]);
  });
  it('steps by one on light dumbbells and in whole pounds', () => {
    expect([stepUp('curl-db', [], 'kg', 8), stepUp('curl-db', [], 'kg', 20)]).toEqual([1, 2]);
    expect(fromKg(100 + stepUp('squat', [], 'lb'), 'lb') - fromKg(100, 'lb')).toBeCloseTo(10, 5);
  });
});

describe('plates and warm-ups', () => {
  it('loads each side, heaviest first, and says what can’t be made', () => {
    // The same bar in either unit, never a 44.1 lb one.
    expect([myBar({ bar: 20, unit: 'kg' }), myBar({ bar: 20, unit: 'lb' }), myBar({ bar: 15, unit: 'lb' })]).toEqual([20, 45, 35]);
    expect(plates(100, 20, 'kg')).toEqual({ side: [25, 15], left: 0 });
    expect(plates(22.5, 20, 'kg')).toEqual({ side: [1.25], left: 0 });
    expect(plates(101, 20, 'kg').left).toBe(1);
    expect(plates(225, 45, 'lb')).toEqual({ side: [45, 45], left: 0 });
    expect(plates(15, 20, 'kg')).toEqual({ side: [], left: -5 });
  });
  it('always adds up to the weight asked for', () => {
    for (let w = 20; w <= 300; w += 0.5) {
      const p = plates(w, 20, 'kg');
      expect(20 + p.side.reduce((a, b) => a + b, 0) * 2 + p.left).toBeCloseTo(w, 5);
    }
  });
  it('warms up in rising steps that stop short of the working weight', () => {
    expect(warmups(100, 20, 'kg')).toEqual([{ weight: 20, reps: 10 }, { weight: 40, reps: 8 }, { weight: 60, reps: 5 }, { weight: 80, reps: 3 }]);
    expect(warmups(20, 20, 'kg')).toEqual([]);
    for (const w of [22.5, 30, 45, 62.5, 140]) {
      const s = warmups(w, 20, 'kg').map((x) => x.weight);
      expect(s.every((x, i) => x < w && (!i || x > s[i - 1])), String(w)).toBe(true);
    }
  });
});

describe('the week', () => {
  it('counts workouts, and days trained once each', () => {
    const list = [workout(0), workout(0, null, { ts: NOW - 6 * 3_600_000 }), workout(1), workout(30)];
    expect([weekCount(list, NOW), weekDays(list, NOW).length]).toEqual([3, 2]);
  });
  it('keeps a streak of weeks through rest days, and through the one still under way', () => {
    const weeks = (perWeek: number[]) => perWeek.flatMap((k, i) => Array.from({ length: k }, (_, j) => workout(i * 7, null, { ts: NOW - i * 7 * DAY - j * 3_600_000 })));
    expect(weekStreak(weeks([1, 3, 3, 4, 0, 3]), 3, NOW)).toBe(3);
    expect(weekStreak(weeks([3, 3, 3]), 3, NOW)).toBe(3);
    expect(weekStreak(weeks([0, 2, 3]), 3, NOW)).toBe(0);
    expect(weekStreak([], 3, NOW)).toBe(0);
    expect(weekStreak(weeks([1, 1]), 0, NOW)).toBe(2);
  });
});

describe('the routine to do next', () => {
  const [push, pull, legs] = ['Push', 'Pull', 'Legs'].map((x) => routine(x, { plan: 'PPL' }));
  const did = (r: WTemplate, daysAgo: number) => workout(daysAgo, null, { name: r.name, routineId: r.id });
  const next = (wTemplates: WTemplate[], workouts: Workout[]) => {
    const x = nextRoutine({ wTemplates, workouts }, NOW);
    return x && [x.routine.name, x.planned];
  };
  it('goes round in order', () => {
    expect(next([push, pull, legs], [])).toEqual(['Push', false]);
    expect(next([push, pull, legs], [did(push, 2)])).toEqual(['Pull', false]);
    expect(next([push, pull, legs], [did(push, 5), did(pull, 3), did(legs, 1)])).toEqual(['Push', false]);
  });
  it('stays inside a plan, and moves on from a routine that’s on its own', () => {
    const own = routine('Own');
    expect(next([own, push, pull, legs], [did(legs, 1)])).toEqual(['Push', false]);
    expect(next([own, push, pull, legs], [did(own, 1)])).toEqual(['Push', false]);
    expect(next([own], [did(own, 1)])).toEqual(['Own', false]);
  });
  it('is the one planned for today, until it’s done', () => {
    const wednesday = { ...legs, days: '0001000' };
    expect(next([push, pull, wednesday], [did(push, 2)])).toEqual(['Legs', true]);
    expect(next([push, pull, wednesday], [did(wednesday, 0)])).toEqual(['Push', false]);
  });
  it('is never a quick preset, which has no exercises', () => {
    expect(next([routine('Stretch', { items: null })], [])).toBeNull();
  });
  it('takes as long as it usually does, or as its sets and rests add up to', () => {
    expect(routineMinutes(push, [70, 65, 2, 68, 66].map((dur, i) => ({ ...did(push, i), dur })), 90)).toBe(66);
    expect(routineMinutes(routine('New', { items: [{ ex: 'Squat', rest: 180, sets: Array(5).fill({ reps: 5, weight: 100 }) }] }), [], 90)).toBe(20);
  });
});

describe('ready-made plans', () => {
  it('only use exercises that are in the library, with something to do in each', () => {
    for (const p of PLANS)
      for (const r of p.routines) {
        const items = planItems(r);
        expect(items.length, r.name).toBeGreaterThan(0);
        for (const i of items) {
          expect(findExercise({ id: i.id, ex: '' })?.name, `${r.name}: ${i.id}`).toBe(i.ex);
          expect(i.sets.length > 0 && i.sets.every((s) => s.reps || s.s || s.m), `${r.name}: ${i.id}`).toBe(true);
        }
      }
  });
  it('have Arabic names', () => {
    expect(PLANS.flatMap((p) => [p.name, ...p.routines.map((r) => r.name)]).filter((x) => !AR_DATA[x])).toEqual([]);
  });
  it('go under the person’s own workout types', () => {
    const cats = ['Push', 'Pull', 'Legs', 'Run'].map((name) => ({ id: name.toLowerCase(), name }));
    const ppl = PLANS.find((p) => p.name === 'Push pull legs')!;
    expect(planRoutines(ppl, cats).map((r) => r.catId)).toEqual(['push', 'pull', 'legs']);
    expect(guessCategory([{ ex: '', id: 'run' }], cats)).toBe('run');
    expect(guessCategory([{ ex: '', id: 'bench' }], [{ id: 'g', name: 'Gym' }])).toBe('g');
    expect(guessCategory([{ ex: '', id: 'bench' }], [{ id: 'y', name: 'Yoga' }])).toBeNull();
  });
});

describe('sleep and strength', () => {
  const nights = (hours: (i: number) => number) => Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, hours: hours(i), quality: 7, bedH: null, wakeH: null, note: null, ts: NOW - i * 3 * DAY - 9 * 3_600_000 }));
  const lifts = (w: (i: number) => number) => Array.from({ length: 12 }, (_, i) => workout(i * 3, [set('bench', w(i), 5)]));
  it('compares workouts after a full night with the rest', () => {
    const good = (i: number) => i % 2 === 0;
    const r = sleepStrength({ workouts: lifts((i) => (good(i) ? 105 : 100)), nights: nights((i) => (good(i) ? 8 : 5)), exercises: [] })!;
    expect(r).toMatchObject({ good: 6, short: 6 });
    expect(r.pct).toBeGreaterThanOrEqual(5);
  });
  it('waits until there’s enough to say anything', () => {
    expect(sleepStrength({ workouts: lifts(() => 100), nights: nights(() => 8), exercises: [] })).toBeNull();
  });
});
