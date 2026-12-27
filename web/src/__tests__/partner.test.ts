import { describe, it, expect } from 'vitest';
import { FIRST_SHARES, PARTNER_MODULES, asLevel, canComment, canSee, canSeeStats, chatOpen } from '../lib/partner';

// The rules that decide who sees what.
//
// Every case here is one where being wrong is not cosmetic: a partner seeing a
// tracker that was switched off, or a chat opening because one side wanted one.

describe('what a share level permits', () => {
  it('shares nothing at all at level 0', () => {
    expect(canSee(0)).toBe(false);
    expect(canSeeStats(0)).toBe(false);
    expect(canComment(0)).toBe(false);
  });

  it('shows the streak but withholds the numbers at level 1', () => {
    expect(canSee(1)).toBe(true);
    expect(canSeeStats(1)).toBe(false);
    expect(canComment(1)).toBe(false);
  });

  it('adds the numbers at level 2 but still no comments', () => {
    expect(canSeeStats(2)).toBe(true);
    expect(canComment(2)).toBe(false);
  });

  it('allows comments only at the top level', () => {
    expect(canComment(3)).toBe(true);
  });

  it('clamps anything unexpected down to private', () => {
    // A level arriving from the network decides what a stranger can read, so an
    // unreadable one has to fail closed.
    expect(asLevel(9)).toBe(0);
    expect(asLevel(-1)).toBe(0);
    expect(asLevel('3')).toBe(3);
    expect(asLevel(undefined)).toBe(0);
    expect(asLevel(null)).toBe(0);
  });
});

describe('chat', () => {
  it('opens only when both people have agreed', () => {
    expect(chatOpen(true, true)).toBe(true);
    expect(chatOpen(true, false)).toBe(false);
    expect(chatOpen(false, true)).toBe(false);
  });
});

describe('what a partner starts out seeing', () => {
  it('is habits and workouts, and never money', () => {
    expect(Object.keys(FIRST_SHARES).sort()).toEqual(['habits', 'workouts']);
    for (const m of Object.keys(FIRST_SHARES)) expect(PARTNER_MODULES as readonly string[]).toContain(m);
  });
});
