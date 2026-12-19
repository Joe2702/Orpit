import { describe, it, expect, beforeEach } from 'vitest';

// The phone's storage, stood in for (as in healthSync.test.ts).
const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
import { parseTarget } from '../lib/shortcuts';
import { fitbitDue } from '../lib/fitbit';
import type { AppState } from '../types';

const withFitbit = (f: Partial<NonNullable<AppState['fitbit']>>) => ({ fitbit: { ready: true, linked: true, lastSync: null, reconnect: false, ...f } }) as AppState;

describe('Fitbit, through Google', () => {
  beforeEach(() => localStorage.clear());

  it('reads the way back from Google’s sign-in', () => {
    expect(parseTarget('orbit://fitbit/connected')).toEqual({ kind: 'fitbit', ok: true });
    expect(parseTarget('orbit://fitbit/failed')).toEqual({ kind: 'fitbit', ok: false });
    expect(parseTarget('orbit://fitbit/elsewhere')).toBeNull();
  });

  it('syncs on open at most every half hour, and only when linked and working', () => {
    const now = Date.now();
    expect(fitbitDue(withFitbit({}), now)).toBe(true);
    expect(fitbitDue(withFitbit({ lastSync: now - 10 * 60_000 }), now)).toBe(false);
    expect(fitbitDue(withFitbit({ lastSync: now - 40 * 60_000 }), now)).toBe(true);
    expect(fitbitDue(withFitbit({ reconnect: true }), now)).toBe(false);
    expect(fitbitDue(withFitbit({ linked: false }), now)).toBe(false);
    expect(fitbitDue(withFitbit({ ready: false }), now)).toBe(false);
    expect(fitbitDue({} as AppState, now)).toBe(false);
    // A sync that was tried (and failed) a minute ago waits too.
    localStorage.setItem('orbit_fitbit_tried', String(now - 60_000));
    expect(fitbitDue(withFitbit({}), now)).toBe(false);
  });

  it('syncs straight away after a sign-in, however the person comes back', () => {
    const now = Date.now();
    localStorage.setItem('orbit_fitbit_tried', String(now - 60_000));
    // The state still says "not linked": it was loaded before the sign-in.
    expect(fitbitDue(withFitbit({ linked: false }), now)).toBe(false);
    localStorage.setItem('orbit_fitbit_pending', String(now - 5 * 60_000));
    expect(fitbitDue(withFitbit({ linked: false }), now)).toBe(true);
    // A sign-in started long ago and never finished stops counting.
    expect(fitbitDue(withFitbit({ linked: false }), now + 30 * 60_000)).toBe(false);
  });
});
