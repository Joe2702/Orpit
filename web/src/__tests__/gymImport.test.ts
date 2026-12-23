import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchName, parseCsv, readDate, readDuration, readExport } from '../lib/gymImport';
import { findExercise } from '../lib/exercises';

// The files Hevy and Strong give people when they leave.

const KG = { unit: 'kg', dist: 'km' } as const;
const at = (...a: [number, number, number, number, number]) => new Date(a[0], a[1] - 1, a[2], a[3], a[4]).getTime();

const HEVY = `"title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"
"Push, heavy","1 May 2024, 18:03","1 May 2024, 19:15","Felt ""great""","Bench Press (Barbell)","","Pause",0,"warmup",40,10,,,
"Push, heavy","1 May 2024, 18:03","1 May 2024, 19:15","Felt ""great""","Bench Press (Barbell)","","Pause",1,"normal",82.5,8,,,8.5
"Push, heavy","1 May 2024, 18:03","1 May 2024, 19:15","Felt ""great""","Lateral Raise (Dumbbell)",0,"",0,"normal",10,15,,,
"Push, heavy","1 May 2024, 18:03","1 May 2024, 19:15","Felt ""great""","Zottman Curl (Dumbbell)",0,"",0,"failure",12,12,,,
"Run","3 May 2024, 07:00","3 May 2024, 07:31","","Running","","",0,"normal",,,5.2,1840,
`;

describe('a Hevy file', () => {
  const r = readExport(HEVY, KG)!;
  it('brings each workout with its day, length and note', () => {
    expect(r.from).toBe('Hevy');
    expect(r.workouts.map((w) => [w.name, w.ts, w.dur, w.note, w.dist])).toEqual([
      ['Push, heavy', at(2024, 5, 1, 18, 3), 72, 'Felt "great"', null],
      ['Run', at(2024, 5, 3, 7, 0), 31, null, '5.2 km'],
    ]);
  });
  it('brings every set: warm-ups, effort, supersets, notes, distance and time', () => {
    expect(r.workouts[0].sets).toMatchObject([
      { id: 'bench', b: 0, k: 'w', weight: 40, reps: 10, note: 'Pause' },
      { id: 'bench', b: 0, weight: 82.5, reps: 8, rpe: 8.5 },
      { id: 'lateral-raise', b: 1, ss: 1, weight: 10, reps: 15 },
      { b: 2, ss: 1, k: 'f', weight: 12, reps: 12 },
    ]);
    expect(r.workouts[1].sets).toMatchObject([{ id: 'run', m: 5200, s: 1840, reps: 0, weight: null }]);
  });
  it('adds what the library doesn’t have as the person’s own, the same one every time', () => {
    expect(r.exercises).toMatchObject([{ name: 'Zottman Curl (Dumbbell)', muscle: 'biceps', equip: 'dumbbell', kind: 'weight' }]);
    expect(readExport(HEVY, KG)!.exercises[0].id).toBe(r.exercises[0].id);
    expect(r.workouts[0].sets![3].id).toBe(r.exercises[0].id);
    expect(readExport(HEVY, KG, r.exercises)!.exercises).toEqual([]);
  });
  it('guesses the muscle by whole words', () => {
    const muscle = (name: string) => readExport(HEVY.replaceAll('Zottman Curl (Dumbbell)', name), KG)!.exercises[0]?.muscle;
    // "chin" is in "machine", and a leg curl isn't a biceps one.
    expect(['Wide Chest Thing (Machine)', 'High Row Thing (Machine)', 'Nordic Hamstring Curls', 'Kneeling Leg Curl Thing', 'Reverse Wrist Curl Thing', 'Captain Chair Leg Raise Thing', 'Weighted Chin Up Thing', 'Belt Squat Thing (Machine)'].map(muscle))
      .toEqual(['chest', 'upperback', 'hamstrings', 'hamstrings', 'forearms', 'abs', 'lats', 'quads']);
  });
  it('reads pounds and miles', () => {
    const lb = readExport(HEVY.replace('weight_kg', 'weight_lbs').replace('distance_km', 'distance_miles'), KG)!;
    expect(lb.workouts[0].sets![1].weight).toBeCloseTo(37.42, 2);
    expect(lb.workouts[1].sets![0].m).toBe(8369);
  });
});

describe('a Strong file', () => {
  it('in its older shape, in the units the person says', () => {
    const csv = `Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
2024-05-01 18:03:22,"Leg Day",1h 12m,"Squat (Barbell)",W,95,8,0,0,"","",
2024-05-01 18:03:22,"Leg Day",1h 12m,"Squat (Barbell)",1,225,5,0,0,"","",9
2024-05-01 18:03:22,"Leg Day",1h 12m,"Squat (Barbell)",Rest Timer,0,0,0,180,"","",
2024-05-01 18:03:22,"Leg Day",1h 12m,"Plank",1,0,0,0,60,"","",`;
    const r = readExport(csv, { unit: 'lb', dist: 'mi' })!;
    expect([r.from, r.workouts.length, r.workouts[0].dur]).toEqual(['Strong', 1, 72]);
    expect(r.workouts[0].sets!.map((s) => [s.id, s.k, Math.round(s.weight || 0), s.reps, s.s])).toEqual([['squat', 'w', 43, 8, undefined], ['squat', undefined, 102, 5, undefined], ['plank', undefined, 0, 0, 60]]);
  });
  it('in its newer one, with semicolons, decimal commas and the units in the headings', () => {
    const csv = 'Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes\r\n1;2024-05-01 18:03:22;Push;3600;Bench Press (Barbell);1;82,5;8;;;0;;\r\n';
    const r = readExport(csv, { unit: 'lb', dist: 'mi' })!;
    expect(r.workouts[0]).toMatchObject({ dur: 60, sets: [{ id: 'bench', weight: 82.5, reps: 8 }] });
  });
});

describe('any other file', () => {
  it('is turned away, not half read', () => {
    expect([readExport('', KG), readExport('a,b\n1,2', KG), readExport('{"json":true}', KG), readExport(HEVY.split('\n')[0], KG)]).toEqual([null, null, null, null]);
  });
  it('skips lines that make no sense and keeps the rest', () => {
    const r = readExport(`${HEVY}"Broken","someday","","","Bench Press (Barbell)","","",0,"normal",50,5,,,\n"x"\n`, KG)!;
    expect(r.workouts.length).toBe(2);
  });
});

describe('reading a file', () => {
  it('keeps commas, quotes and new lines inside quotes', () => {
    expect(parseCsv('a,"b, ""c""\nd",e\r\n1,,3', ',')).toEqual([['a', 'b, "c"\nd', 'e'], ['1', '', '3']]);
  });
  it('reads the ways a date is written', () => {
    expect(['2024-05-01 18:03:22', '1 May 2024, 18:03', 'May 1, 2024, 6:03 PM', '1 May 2024 at 18:03'].map((x) => new Date(readDate(x)!).getHours() * 60 + new Date(readDate(x)!).getMinutes())).toEqual([1083, 1083, 1083, 1083]);
    expect([readDate('May 1, 2024, 12:05 AM'), readDate('')]).toEqual([at(2024, 5, 1, 0, 5), null]);
  });
  it('reads the ways a length is written', () => {
    expect(['1h 12m', '45m', '3600', '01:12:00', ''].map(readDuration)).toEqual([72, 45, 60, 72, 0]);
  });
});

it('every name it translates leads to an exercise that exists', () => {
  const src = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/gymImport.ts'), 'utf8');
  const table = src.slice(src.indexOf('const SAME'), src.indexOf('const EQUIP'));
  const pairs = [...table.matchAll(/'([^']+)': '([^']+)'/g)];
  expect(pairs.length).toBeGreaterThan(100);
  expect(pairs.filter(([, , id]) => !findExercise({ id, ex: '' })).map(([, name]) => name)).toEqual([]);
  expect(pairs.filter(([, name]) => !matchName(name)).map(([, name]) => name)).toEqual([]);
});
