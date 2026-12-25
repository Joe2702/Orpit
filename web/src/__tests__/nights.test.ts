import { describe, expect, it } from 'vitest';
import {
  bedtimeOf, cleanSleep, cleanStages, clockDiff, editedHours, feelOf, isMeasured, isNap, lastNight, metGoal, middleTime, nightOn, nightScore, notYet, sameNight, scoreOf,
  sleepDebt, startTimes, suggestNight, usualTimes, vsUsual, wakeTs,
} from '../lib/nights';
import { derive } from '../lib/derive';
import { badges, base } from './fixtures/sleep';
import type { Night } from '../types';

// Friday 4 December 2026, in the phone's own time zone.
const at = (d: number, h = 0, m = 0) => new Date(2026, 11, d, h, m).getTime();
let id = 0;
/** A night ending on December `d`. */
const night = (d: number, bedH = 23.5, wakeH = 7, extra: Partial<Night> = {}): Night => ({
  id: `n${++id}`, hours: (((wakeH - bedH) % 24) + 24) % 24, quality: 0, bedH, wakeH, note: null, ts: at(d, Math.floor(wakeH), Math.round((wakeH % 1) * 60)), ...extra,
});
const nap = (d: number, h = 15, len = 1): Night => night(d, h, h + len);

describe('nights and naps', () => {
  it('tells a nap by its length and the time it began, unless it was said', () => {
    expect(isNap(nap(4))).toBe(true);
    expect(isNap(night(4, 13, 16.5))).toBe(true);
    // A short night is still a night, and so is a day's sleep after a night shift.
    expect(isNap(night(4, 4, 6.5))).toBe(false);
    expect(isNap(night(4, 9.5, 16))).toBe(false);
    expect(isNap(night(4, 21, 23))).toBe(false);
    expect(isNap({ ...nap(4), nap: false })).toBe(false);
    expect(isNap({ ...night(4), nap: true })).toBe(true);
    expect(isNap({ hours: 2, bedH: null })).toBe(false);
  });

  it('keeps a nap out of the averages, the chart and last night', () => {
    const six = [29, 30].map((d) => night(d - 30 + 0)).concat([1, 2, 3, 4].map((d) => night(d)));
    const now = at(4, 18);
    const plain = derive(base({ nights: six }), 'Week', 0, now);
    const withNap = derive(base({ nights: [...six, nap(4)] }), 'Week', 0, now);
    expect(plain.slAvg).toBeCloseTo(7.5);
    expect(withNap.slAvg).toBeCloseTo(7.5);
    expect(withNap.slNights).toBe(plain.slNights);
    expect(withNap.sleepSlots.filter(Boolean).every((n) => n!.hours === 7.5)).toBe(true);
    expect(usualTimes([...six, nap(4)])).toEqual(usualTimes(six));
    expect(lastNight(base({ nights: [nap(4)] }), now)).toBeNull();
    expect(lastNight(base({ nights: [nap(4), six[5]] }), now)?.id).toBe(six[5].id);
    expect(nightOn([nap(4), six[5]], at(4))?.id).toBe(six[5].id);
  });

  it('counts last night in the week against last week', () => {
    // Sunday 29 November to Friday 4 December: six mornings, against last week's same six.
    const last = [22, 23, 24, 25, 26, 27].map((d) => night(d - 30, 24, 7));
    const cur = [29, 30].map((d) => night(d - 30, 24, 7)).concat([1, 2, 3].map((d) => night(d, 24, 7)));
    const now = at(4, 10);
    expect(derive(base({ nights: [...last, ...cur, night(4, 24, 7)] }), 'Week', 0, now).compare.sleepMin).toBe(0);
    // An hour and a half more last night: 15 minutes a night over the six.
    expect(derive(base({ nights: [...last, ...cur, night(4, 22.5, 7)] }), 'Week', 0, now).compare.sleepMin).toBe(15);
    // On the last day of a month the whole month is compared, not the next one's first day.
    const dec = Array.from({ length: 31 }, (_, i) => night(i + 1, 23, 7));
    const nov = Array.from({ length: 30 }, (_, i) => night(i - 29, 23.5, 7));
    expect(derive(base({ nights: [...nov, ...dec] }), 'Month', 0, at(31, 12)).compare.sleepMin).toBe(30);
  });

  it('knows the same night, and two naps from one', () => {
    const list = [night(4), nap(4, 13), nap(4, 16)];
    expect(sameNight(list, at(4, 9, 30))?.id).toBe(list[0].id);
    expect(sameNight(list, at(4, 12))).toBeUndefined();
    expect(sameNight(list, at(4, 14), true)?.id).toBe(list[1].id);
    expect(sameNight(list, at(4, 17, 30), true)?.id).toBe(list[2].id);
    expect(sameNight(list, at(4, 15, 30), true)).toBeUndefined();
  });
});

describe('what is usual', () => {
  it('takes the middle of times on both sides of midnight', () => {
    expect(middleTime([23.5, 0.5])).toBeCloseTo(0);
    expect(middleTime([23, 23.5, 0, 0.5, 1])).toBeCloseTo(0);
    expect(middleTime([11, 13])).toBeCloseTo(12);
    // One night out doesn't move it.
    expect(middleTime([23, 23, 23, 23, 5])).toBeCloseTo(23);
    expect(clockDiff(23.5, 0.25)).toBeCloseTo(0.75);
    expect(clockDiff(0.25, 23.5)).toBeCloseTo(-0.75);
  });

  it('goes by the last 14 nights, says nothing before three, and how much bedtime moves', () => {
    expect(usualTimes([night(3), night(4)])).toBeNull();
    const old = Array.from({ length: 10 }, (_, i) => night(i - 20, 3, 11));
    const recent = Array.from({ length: 14 }, (_, i) => night(i - 9, i % 2 ? 23 : 0, 7));
    const u = usualTimes([...old, ...recent])!;
    expect(u.count).toBe(14);
    expect(u.bed).toBeCloseTo(23.5);
    expect(u.wake).toBeCloseTo(7);
    expect(u.varies).toBeCloseTo(30);
  });

  it('uses the bedtime they chose before the usual one', () => {
    const nights = [2, 3, 4].map((d) => night(d));
    expect(bedtimeOf(base({ nights }))).toBeCloseTo(23.5);
    expect(bedtimeOf(base({ nights }, { goal: 8, bed: 22, lead: 30, morning: false }))).toBe(22);
    expect(bedtimeOf(base({}))).toBeNull();
  });

  it('says how a night compares with the ones before it', () => {
    const nights = [1, 2, 3].map((d) => night(d));
    const long = night(4, 23, 7);
    expect(vsUsual(base({ nights: [...nights, long] }), long)).toBe(30);
    expect(vsUsual(base({ nights: [nights[0], long] }), long)).toBeNull();
  });
});

describe('the goal', () => {
  it('is 8 hours until they choose, and stays in range', () => {
    expect(cleanSleep(null)).toBeNull();
    expect(cleanSleep({})).toEqual({ goal: 8, bed: null, lead: 30, morning: false });
    expect(cleanSleep({ goal: 7.5, bed: 22.75, lead: 45, morning: true })).toEqual({ goal: 7.5, bed: 22.75, lead: 45, morning: true });
    expect(cleanSleep({ goal: 40, bed: 24, lead: 7, morning: 'yes' })).toEqual({ goal: 8, bed: null, lead: 30, morning: false });
    expect(metGoal(7.999, 8)).toBe(true);
    expect(metGoal(7.98, 8)).toBe(false);
  });

  it('adds up the last seven mornings against it', () => {
    const nights = [1, 2, 3, 4].map((d) => night(d, 0, 7));
    expect(sleepDebt(base({ nights: nights.slice(1) }), at(4, 9))).toBeNull();
    expect(sleepDebt(base({ nights }), at(4, 9))).toEqual({ hours: 4, nights: 4 });
    expect(sleepDebt(base({ nights: [...nights, nap(4)] }), at(4, 20))).toEqual({ hours: 4, nights: 4 });
    expect(sleepDebt(base({ nights }, { goal: 7, bed: null, lead: 30, morning: false }), at(4, 9))!.hours).toBe(0);
  });

  it('gives badges for sleeping well, and never takes one back', () => {
    const nights = Array.from({ length: 7 }, (_, i) => night(i + 1, 23, 7));
    expect(badges({ nights })).toMatchObject({ s2: true, s5: true, s6: false, s7: true });
    const short = nights.map((n, i) => night(i + 1, i % 2 ? 1 : 23, 6));
    expect(badges({ nights: short })).toMatchObject({ s2: true, s5: false, s7: false });
    expect(badges({ nights: short }, ['s5'])).toMatchObject({ s5: true });
  });
});

describe('the score', () => {
  const stages = { deep: 80, rem: 100, light: 280, awake: 10, wakes: 1 };
  it('is 100 for a full night, on time, with nothing awake', () => {
    expect(scoreOf({ hours: 8, bedH: 23, stages }, 8, 23)).toEqual({
      total: 100, length: { got: 50, of: 50 }, bedtime: { got: 30, of: 30, off: 0 }, rest: { got: 20, of: 20, awake: 10, wakes: 1 },
    });
  });
  it('takes points off for each part on its own', () => {
    expect(scoreOf({ hours: 6, bedH: 23, stages }, 8, 23).length.got).toBe(29);
    expect(scoreOf({ hours: 8, bedH: 0.25, stages }, 8, 23).bedtime).toEqual({ got: 13, of: 30, off: 75 });
    expect(scoreOf({ hours: 8, bedH: 23, stages: { ...stages, awake: 75 } }, 8, 23).rest!.got).toBe(0);
    expect(scoreOf({ hours: 3, bedH: 3, stages: { ...stages, awake: 90 } }, 8, 23).total).toBe(0);
  });
  it('leaves out what nobody measured rather than marking it down', () => {
    const byHand = scoreOf({ hours: 8, bedH: 23, stages: null }, 8, 23);
    expect(byHand.rest).toBeNull();
    expect(byHand.total).toBe(100);
    const first = scoreOf({ hours: 4, bedH: 23, stages: null }, 8, null);
    expect(first.bedtime).toBeNull();
    expect(first.total).toBe(first.length.got * 2);
  });
  it('is measured against the bedtime they had then, and naps have none', () => {
    const nights = [1, 2, 3].map((d) => night(d, 23, 7));
    const late = night(4, 1, 9);
    expect(nightScore(base({ nights: [...nights, late] }), late)!.bedtime!.off).toBe(120);
    expect(nightScore(base({ nights }), nap(4))).toBeNull();
  });
});

describe('how it felt', () => {
  it('is theirs or nothing: an estimated quality isn’t a rating', () => {
    expect(feelOf({ quality: 9, source: null })).toBe('good');
    expect(feelOf({ quality: 6 })).toBe('ok');
    expect(feelOf({ quality: 3 })).toBe('bad');
    expect(feelOf({ quality: 0 })).toBeNull();
    expect(feelOf({ quality: 8, source: 'Fitbit' })).toBeNull();
    expect(feelOf({ quality: 9, source: 'Fitbit', rated: true })).toBe('good');
  });
});

describe('logging without typing', () => {
  const nights = [1, 2, 3].map((d) => night(d, 23 + 50 / 60, 7 + 5 / 60));

  it('offers last night at the usual times, once that time has passed', () => {
    const s = suggestNight(base({ nights }), at(4, 8))!;
    expect(s.bedH).toBeCloseTo(23 + 50 / 60);
    expect(s.wakeH).toBeCloseTo(7 + 5 / 60);
    expect(s.hours).toBeCloseTo(7.25);
    expect(s.ts).toBe(at(4, 7, 5));
    expect(suggestNight(base({ nights }), at(4, 6, 30))).toBeNull();
    expect(suggestNight(base({ nights }), at(4, 18))).toBeNull();
    expect(suggestNight(base({ nights: [...nights, night(4)] }), at(4, 8))).toBeNull();
    expect(suggestNight(base({ nights: nights.slice(1) }), at(4, 8))).toBeNull();
    // After a long break there's nothing to go by.
    expect(suggestNight(base({ nights }), at(30, 8))).toBeNull();
  });

  it('starts the form from their own times, never a waking still to come', () => {
    expect(startTimes(base({ nights }), '2026-12-04', at(4, 9))).toEqual({ bedH: 286 / 12, wakeH: 85 / 12 });
    expect(startTimes(base({ nights }), '2026-12-04', at(4, 5, 32)).wakeH).toBeCloseTo(5.5);
    expect(startTimes(base({ nights: [night(3, 1, 9)] }), '2026-12-04', at(4, 12))).toEqual({ bedH: 1, wakeH: 9 });
    expect(startTimes(base({}), '2026-12-04', at(4, 12))).toEqual({ bedH: 23, wakeH: 7 });
    expect(notYet(at(4, 23, 30), at(4, 18))).toBe(true);
    expect(notYet(wakeTs('2026-12-04', 7), at(4, 18))).toBe(false);
  });

  it('keeps measured sleep measured when a night is edited', () => {
    const watch = { ...night(4, 23, 7 + 10 / 60), hours: 7.75, source: 'Apple Watch' };
    expect(isMeasured(watch)).toBe(true);
    expect(editedHours(watch, watch.bedH!, watch.wakeH!)).toBe(7.75);
    // Half an hour more in bed is half an hour more asleep; the 25 minutes awake stay.
    expect(editedHours(watch, 22.5, watch.wakeH!)).toBeCloseTo(8.25);
    expect(editedHours(night(4), 22.5, 7)).toBeCloseTo(8.5);
  });

  it('keeps a night’s stages only when they say something', () => {
    expect(cleanStages(null)).toBeNull();
    expect(cleanStages({ awake: 20 })).toBeNull();
    expect(cleanStages({ deep: 60.4, rem: 'x', light: 300, awake: -5, wakes: 2, segs: [[0, 60, 'd'], [60, 300, 'l'], [1, 2], [0, 5, 'z']] })).toEqual({
      deep: 60, rem: 0, light: 300, awake: 0, wakes: 2, segs: [[0, 60, 'd'], [60, 300, 'l']],
    });
  });
});
