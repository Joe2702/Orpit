import { describe, it, expect } from 'vitest';
import { healthHub, nightFrom, nightsFromStages, workoutFrom, estimateQuality, sourceLabel, bySource, IMPORT_NAMES } from '../lib/health';
import { AR_DATA } from '../i18n/ar';
import type { HealthSample, Workout } from '@capgo/capacitor-health';

const at = (h: number, m = 0, day = 31) => new Date(2026, 9, day, h, m).toISOString();
const stage = (stage: string, startDate: string, endDate: string, durationMinutes: number) => ({ stage, startDate, endDate, durationMinutes }) as never;

describe('sleep from Health Connect', () => {
  const sample = (over: Partial<HealthSample> = {}): HealthSample => ({
    dataType: 'sleep',
    value: 480,
    unit: 'minute',
    startDate: at(23, 30, 30),
    endDate: at(7, 30),
    sourceName: 'com.fitbit.FitbitMobile',
    platformId: 'abc-123',
    ...over,
  });

  it('becomes a night: time asleep, bed and wake times, and the tracker’s name', () => {
    const n = nightFrom(
      sample({
        stages: [
          stage('light', at(23, 30, 30), at(2, 0), 150),
          stage('deep', at(2, 0), at(3, 30), 90),
          stage('awake', at(3, 30), at(4, 0), 30),
          stage('rem', at(4, 0), at(5, 30), 90),
          stage('light', at(5, 30), at(7, 30), 120),
        ],
      })
    )!;
    expect(n).toMatchObject({ extId: 'hc:abc-123', source: 'Fitbit', hours: 7.5, bedH: 23.5, wakeH: 7.5 });
    expect(n.ts).toBe(Date.parse(at(7, 30)));
    expect(n.quality).toBeGreaterThanOrEqual(8);
  });

  it('uses the whole session when there are no stages, and calls a short one in the daytime a nap', () => {
    expect(nightFrom(sample())!.hours).toBe(8);
    expect(nightFrom(sample({ startDate: at(14), endDate: at(15, 30) }))).toMatchObject({ nap: true, hours: 1.5, asleep: true, stages: null });
    expect(nightFrom(sample())!.nap).toBe(false);
    // Too short to be either: a doze, and a piece of a broken night.
    expect(nightFrom(sample({ startDate: at(14), endDate: at(14, 15) }))).toBeNull();
    expect(nightFrom(sample({ startDate: at(23), endDate: at(1) }))).toBeNull();
    expect(nightFrom(sample({ platformId: undefined }))).toBeNull();
  });

  it('rates a short, broken night lower than a long, settled one', () => {
    const settled = estimateQuality(480, [stage('light', '', '', 240), stage('deep', '', '', 100), stage('rem', '', '', 120), stage('awake', '', '', 20)]);
    const broken = estimateQuality(300, [stage('light', '', '', 250), stage('deep', '', '', 20), stage('rem', '', '', 30), stage('awake', '', '', 110)]);
    expect(settled).toBeGreaterThan(broken);
    for (const q of [settled, broken, estimateQuality(120), estimateQuality(900)]) {
      expect(q).toBeGreaterThanOrEqual(1);
      expect(q).toBeLessThanOrEqual(10);
    }
  });
});

describe('workouts from Health Connect', () => {
  const w = (over: Partial<Workout> = {}): Workout => ({
    workoutType: 'running',
    duration: 2520,
    totalDistance: 6100,
    totalEnergyBurned: 410.4,
    startDate: at(18),
    endDate: at(18, 42),
    sourceName: 'com.fitbit.FitbitMobile',
    platformId: 'run-1',
    ...over,
  });
  const cats = [
    { id: 'c1', name: 'Push' },
    { id: 'c2', name: 'Run' },
    { id: 'c3', name: 'Football with friends' },
  ];

  it('becomes a workout, in the person’s own category when one fits', () => {
    expect(workoutFrom(w(), cats)).toEqual({ extId: 'hc:run-1', source: 'Fitbit', name: 'Run', catId: 'c2', dur: 42, dist: '6.1 km', kcal: 410, ts: Date.parse(at(18)) });
    expect(workoutFrom(w({ workoutType: 'soccer', platformId: 'f' }), cats)!.catId).toBe('c3');
    const lift = workoutFrom(w({ workoutType: 'traditionalStrengthTraining', totalDistance: 0, totalEnergyBurned: undefined, platformId: 'l' }), cats)!;
    expect([lift.name, lift.catId, lift.dist, lift.kcal]).toEqual(['Strength training', null, null, null]);
    expect(workoutFrom(w({ workoutType: 'fishing', platformId: 'x' }), cats)!.name).toBe('Workout');
  });

  it('leaves out sessions too short to count', () => {
    expect(workoutFrom(w({ duration: 200 }), cats)).toBeNull();
  });
});

describe('where it came from', () => {
  it('names the app, and puts Fitbit first when two apps saved the same thing', () => {
    expect(sourceLabel('com.fitbit.FitbitMobile')).toBe('Fitbit');
    expect(sourceLabel('com.sec.android.app.shealth')).toBe('Samsung Health');
    expect(sourceLabel('com.example.unknown')).toBe('Health Connect');
    const items = [
      { source: 'Google Fit', ts: 1 },
      { source: 'Fitbit', ts: 2 },
    ];
    expect(items.sort(bySource)[0].source).toBe('Fitbit');
  });

  it('has an Arabic name for every kind of imported workout', () => {
    expect(IMPORT_NAMES.filter((n) => !(n in AR_DATA))).toEqual([]);
  });
});

// HealthKit has no sleep sessions, only stretches of each stage, which the
// iPhone app puts back together into nights.
describe('sleep from Apple Health', () => {
  const watch = 'Youssef’s Apple Watch';
  const st = (sleepState: string, startDate: string, endDate: string, sourceName = watch): HealthSample =>
    ({ dataType: 'sleep', value: 0, unit: 'minute', startDate, endDate, sourceName, sleepState, platformId: `${sourceName}${startDate}` }) as HealthSample;
  const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString();

  const night = [
    st('inBed', at(23, 0, 30), at(7, 15)),
    st('light', at(23, 20, 30), at(1, 30)),
    st('deep', at(1, 30), at(2, 30)),
    st('awake', at(2, 30), at(2, 45)),
    st('rem', at(2, 45), at(4, 0)),
    st('light', at(4, 0), at(7, 0)),
  ];

  it('puts a watch’s stages together into one night, asleep time from the asleep stages', () => {
    const [n, ...rest] = nightsFromStages(night);
    expect(rest).toHaveLength(0);
    // 2h10 + 1h + 1h15 + 3h asleep; the 15 minutes awake and the time in bed don't count.
    expect(n).toMatchObject({ source: 'Apple Watch', hours: 7.42, bedH: 23, wakeH: 7.25 });
    expect(n.ts).toBe(Date.parse(at(7, 15)));
  });

  it('names a night by the app and its morning, so the same week synced again is the same night', () => {
    const [a] = nightsFromStages(night);
    const [b] = nightsFromStages([...night].reverse());
    expect(a.extId).toBe(b.extId);
    expect(a.extId).toMatch(/^hk:/);
  });

  it('starts another night after a long gap, with a nap as its own', () => {
    const nextNight = [st('light', at(23, 0, 31), at(6, 30, 32))];
    const nap = [st('light', at(14, 0), at(15, 0))];
    const out = nightsFromStages([...night, ...nap, ...nextNight]);
    expect(out.map((n) => [n.ts, n.nap])).toEqual([[Date.parse(at(7, 15)), false], [Date.parse(at(15)), true], [Date.parse(at(6, 30, 32)), false]]);
    expect(new Set(out.map((n) => n.extId)).size).toBe(3);
  });

  it('keeps a night in its stages: minutes, times awake, and their order', () => {
    const [n] = nightsFromStages(night);
    expect(n.asleep).toBe(true);
    // Counted from bedtime, 23:00; in bed isn't a stage.
    expect(n.stages).toEqual({ deep: 60, rem: 75, light: 310, awake: 15, wakes: 1, segs: [[20, 130, 'l'], [150, 60, 'd'], [210, 15, 'a'], [225, 75, 'r'], [300, 180, 'l']] });
    // A watch cuts one stretch into many.
    const cut = [st('deep', at(23, 0, 30), at(23, 20, 30)), st('deep', at(23, 20, 30), at(1, 0)), st('rem', at(1, 0), at(6, 0))];
    expect(nightsFromStages(cut)[0].stages!.segs).toEqual([[0, 120, 'd'], [120, 300, 'r']]);
  });

  it('puts a night broken by three hours up back together, with the gap as awake', () => {
    const broken = [st('light', at(22, 0, 30), at(0, 30)), st('deep', at(3, 30), at(4, 30)), st('light', at(4, 30), at(7, 0))];
    const out = nightsFromStages(broken);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ hours: 6, bedH: 22, wakeH: 7, nap: false });
    expect(out[0].stages).toMatchObject({ awake: 180, wakes: 1 });
  });

  it('counts an iPhone’s bedtime alone (in bed, no stages) as the night, and keeps each app apart', () => {
    const phone = [st('inBed', at(23, 30, 30), at(7, 0), 'iPhone')];
    const out = nightsFromStages(phone).sort(bySource);
    // The phone itself: 'Apple Health' on an iPhone (the tests run as the web).
    expect(out.map((n) => [n.source, n.hours, n.asleep])).toEqual([[healthHub(), 7.5, false]]);
    // Lying down after lunch isn't a nap.
    expect(nightsFromStages([st('inBed', at(14), at(15), 'iPhone')])).toEqual([]);
    // Another app's night on another date is its own.
    const other = [st('light', at(23, 0, 27), at(6, 0, 28), 'Oura')];
    expect(nightsFromStages([...phone, ...other]).map((n) => n.source).sort()).toEqual(['Oura', healthHub()].sort());
  });

  // The server keeps the first night it gets, so a worse one mustn't get there first.
  it('leaves out the iPhone’s in-bed night when a watch has the same night in stages', () => {
    const phone = [st('inBed', at(23, 30, 30), at(7, 0), 'iPhone')];
    expect(nightsFromStages([...night, ...phone]).map((n) => n.source)).toEqual(['Apple Watch']);
  });

  it('waits for a watch that may still send this morning’s stages, and for a night still being written', () => {
    const phone = [st('inBed', at(23, 30, 30), at(7, 0), 'iPhone')];
    const lastNight = [...night.map((x) => ({ ...x, startDate: shift(x.startDate, -3), endDate: shift(x.endDate, -3) }))];
    const woke = Date.parse(at(7, 0));
    // The watch has stages for an earlier night, not this one yet: the in-bed night waits.
    expect(nightsFromStages([...lastNight, ...phone], woke + 2 * 3_600_000).map((n) => n.source)).toEqual(['Apple Watch']);
    // Hours on, nothing came: the in-bed night is the night.
    expect(nightsFromStages([...lastNight, ...phone], woke + 13 * 3_600_000).map((n) => n.source).sort()).toEqual(['Apple Watch', healthHub()].sort());
    // Just woken, even a watch's night waits a little, and no more than that.
    expect(nightsFromStages(night, Date.parse(at(7, 15)) + 5 * 60_000)).toEqual([]);
    expect(nightsFromStages(night, Date.parse(at(7, 15)) + 15 * 60_000)).toHaveLength(1);
  });

  it('keeps HealthKit workouts apart from Health Connect ones by their id', () => {
    const w = { workoutType: 'running', duration: 1800, startDate: at(7), endDate: at(7, 30), platformId: 'UUID-1', sourceName: watch } as Workout;
    expect(workoutFrom(w, [], 'hk')).toMatchObject({ extId: 'hk:UUID-1', source: 'Apple Watch' });
    expect(sourceLabel('iPhone')).toBe(healthHub());
  });
});
