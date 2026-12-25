import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bedtimeNear, setSleeping, sleepingSince, sleptBetween } from '../lib/bedtime';
import { askMornings, nightLine, windDownAt } from '../lib/nights';
import { parseTarget } from '../lib/shortcuts';
import { parseActions, planAction } from '../lib/widgetQueue';
import { freshGuestState } from '../lib/guest';
import type { AppState, Night } from '../types';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
beforeEach(() => store.clear());

const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).getTime();
const night = (d: number, over: Partial<Night> = {}): Night => ({ id: `n${d}`, hours: 7.25, quality: 0, bedH: 23.75, wakeH: 7, note: null, ts: at(d, 7), ...over });
const state = (nights: Night[], sleep = {}): AppState => {
  const s = freshGuestState();
  return { ...s, nights, profile: { ...s.profile, sleep: { goal: 8, bed: null, lead: 30, morning: true, ...sleep } } };
};

describe('good night and I’m awake', () => {
  it('counts from one to the other', () => {
    setSleeping(at(24, 23, 40));
    expect(sleepingSince(at(25, 7))).toBe(at(24, 23, 40));
    const n = sleptBetween(at(24, 23, 40), at(25, 7, 10))!;
    expect(n).toMatchObject({ hours: 7.5, nap: false, ts: at(25, 7, 10) });
    expect(n.wakeH).toBeCloseTo(7 + 10 / 60);
  });
  it('is forgotten after sixteen hours, and logs nothing under a quarter of an hour', () => {
    setSleeping(at(24, 23));
    expect(sleepingSince(at(25, 16))).toBeNull();
    expect(sleptBetween(at(24, 23), at(24, 23, 10))).toBeNull();
    expect(sleptBetween(at(24, 23), at(25, 16))).toBeNull();
  });
  it('calls an hour in the afternoon a nap', () => expect(sleptBetween(at(24, 14), at(24, 15))).toMatchObject({ hours: 1, nap: true }));
  it('is offered from three hours before bed until five', () => {
    expect([19, 20, 23, 2, 4, 5, 12].map((h) => bedtimeNear(23, at(24, h)))).toEqual([false, true, true, true, true, false, false]);
    // Someone who goes to bed at six in the morning still sees it.
    expect(bedtimeNear(6, at(24, 6))).toBe(true);
  });
});

describe('the sleep reminders', () => {
  it('rings before bed, on a minute that exists', () => {
    expect(windDownAt(23.75, 30)).toEqual({ hour: 23, minute: 15 });
    expect(windDownAt(0.25, 30)).toEqual({ hour: 23, minute: 45 });
    for (let i = 0; i < 1440; i++) for (const lead of [15, 30, 45, 60]) {
      const { hour, minute } = windDownAt(i / 60 + 0.0083, lead);
      expect(minute).toBeLessThan(60);
      expect(hour).toBeLessThan(24);
    }
  });
  it('asks each morning at their usual times, not one that’s logged', () => {
    const s = state([20, 21, 22, 23, 24].map((d) => night(d)));
    const asks = askMornings(s, at(25, 6));
    expect(asks).toHaveLength(7);
    expect(asks[0]).toEqual({ bedH: 23.75, wakeH: 7, hours: 7.25, ts: at(25, 7), at: at(25, 7, 20) });
    expect(askMornings({ ...s, nights: [...s.nights, night(25)] }, at(25, 7, 5))[0].ts).toBe(at(26, 7));
  });
  it('asks nothing when it’s off, when a watch does it, or with too little to go by', () => {
    const list = [20, 21, 22, 23, 24].map((d) => night(d));
    expect(askMornings(state(list, { morning: false }), at(25, 6))).toEqual([]);
    expect(askMornings(state([...list.slice(0, 4), night(24, { source: 'Apple Watch' })]), at(25, 6))).toEqual([]);
    expect(askMornings(state(list.slice(0, 2)), at(25, 6))).toEqual([]);
  });
  it('puts a night in one line', () => {
    const s = state([20, 21, 22, 23].map((d) => night(d)));
    expect(nightLine(s, night(24, { hours: 7.6, source: 'Apple Watch' }))).toBe('7h 36m, 21 min more than usual');
    expect(nightLine(s, night(24))).toBe('7h 15m, about your usual');
    expect(nightLine(state([]), night(24, { source: 'Apple Watch' }))).toBe('7h 15m asleep');
  });
});

describe('from outside the app', () => {
  it('reads the links', () => {
    expect(parseTarget('orbit://sleep/bed')).toEqual({ kind: 'sleep', what: 'bed' });
    expect(parseTarget('orbit://sleep/awake')).toEqual({ kind: 'sleep', what: 'awake' });
    expect(parseTarget('orbit://sleep/else')).toBeNull();
  });
  it('takes good night, awake and a new night in Apple Health off the queue', () => {
    const q = parseActions([{ id: 'a', at: 1, kind: 'bed' }, { id: 'b', at: 2, kind: 'wake' }, { id: 'c', at: 3, kind: 'health' }]);
    expect(q.map((x) => planAction(state([]), x))).toEqual([{ do: 'bed', at: 1 }, { do: 'wake', at: 2 }, { do: 'health' }]);
  });
});
