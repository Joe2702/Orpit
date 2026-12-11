import { describe, it, expect, beforeEach } from 'vitest';

// Connecting Claude: the key's last four characters are remembered on the
// phone that made it, and the first brief after a new key is noticed once.

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};

const { awaitFirstBrief, awaitingSince, firstBriefArrived, forgetAssistantKey, keyLast4, rememberKey, setAssistantSetUp, assistantSetUp } = await import('../lib/assistant');

const brief = (ts: number) => ({ title: 'Morning brief', sections: [], ts });

describe('the key', () => {
  beforeEach(() => store.clear());
  it('keeps only its last four characters, and forgets them when turned off', () => {
    expect(keyLast4(1000)).toBeNull();
    rememberKey('orb_9f8e7d6c5b4a7Qx2', 1000);
    expect(keyLast4(1000)).toBe('7Qx2');
    expect([...store.values()].join()).not.toContain('9f8e');
    rememberKey(null);
    expect(keyLast4(1000)).toBeNull();
  });
  it('shows nothing once the account has a different key', () => {
    rememberKey('orb_9f8e7d6c5b4a7Qx2', 1733900000123.456);
    expect(keyLast4(1733900000123.456)).toBe('7Qx2');
    // Made again on another phone: the server reports a newer key.
    expect(keyLast4(1733990000000)).toBeNull();
    expect(keyLast4(undefined)).toBeNull();
  });
  it('is forgotten on sign-out, with the wait for the first brief', () => {
    rememberKey('orb_9f8e7d6c5b4a7Qx2', 1000);
    awaitFirstBrief(1000);
    setAssistantSetUp(true);
    forgetAssistantKey();
    expect(keyLast4(1000)).toBeNull();
    expect(awaitingSince()).toBeNull();
    expect(assistantSetUp()).toBe(false);
  });
});

describe('the first brief', () => {
  beforeEach(() => store.clear());
  it('counts only a brief newer than the key', () => {
    expect(firstBriefArrived(brief(2000), null)).toBe(false);
    expect(firstBriefArrived(null, 1000)).toBe(false);
    expect(firstBriefArrived(brief(900), 1000)).toBe(false);
    expect(firstBriefArrived(brief(1500), 1000)).toBe(true);
  });
  it('is waited for from when the key was made until it arrives', () => {
    expect(awaitingSince()).toBeNull();
    awaitFirstBrief(1000);
    expect(awaitingSince()).toBe(1000);
    awaitFirstBrief(null);
    expect(awaitingSince()).toBeNull();
  });
});
