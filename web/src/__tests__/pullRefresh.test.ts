import { describe, it, expect } from 'vitest';
import { PULL_HOLD, PULL_MAX, PULL_THRESHOLD, fingerFor, pullProgress, rubberBand } from '../lib/pullRefresh';

describe('pulling to refresh', () => {
  it('moves almost with the finger at first, then less and less', () => {
    expect(rubberBand(0)).toBe(0);
    expect(rubberBand(10)).toBeGreaterThan(7.5);
    expect(rubberBand(10)).toBeLessThan(8);
    const a = rubberBand(100) - rubberBand(50);
    const b = rubberBand(300) - rubberBand(250);
    expect(b).toBeLessThan(a);
  });

  it('never goes past its furthest, however far the finger goes', () => {
    expect(rubberBand(10000)).toBeLessThanOrEqual(PULL_MAX);
    expect(rubberBand(1000)).toBeGreaterThan(PULL_MAX - 1);
  });

  it('ignores a push up, and nonsense', () => {
    expect(rubberBand(-40)).toBe(0);
    expect(rubberBand(NaN)).toBe(0);
  });

  it('reaches the threshold after a comfortable pull', () => {
    let d = 0;
    while (rubberBand(d) < PULL_THRESHOLD) d++;
    expect(d).toBeGreaterThan(90);
    expect(d).toBeLessThan(130);
  });

  it('fills the ring as it nears the threshold, and holds it full past it', () => {
    expect(pullProgress(0)).toBe(0);
    expect(pullProgress(PULL_THRESHOLD / 2)).toBeCloseTo(0.5);
    expect(pullProgress(PULL_THRESHOLD)).toBe(1);
    expect(pullProgress(PULL_MAX)).toBe(1);
    expect(pullProgress(-5)).toBe(0);
  });

  it('waits while refreshing where the ring still shows whole', () => {
    expect(PULL_HOLD).toBeLessThan(PULL_THRESHOLD);
    expect(PULL_HOLD / 2).toBeGreaterThanOrEqual(14);
  });
});

describe('catching the page on its way back up', () => {
  it('finds the finger travel that pulls the page to where it is', () => {
    for (const d of [1, 20, 107, 300]) expect(fingerFor(rubberBand(d))).toBeCloseTo(d, 6);
  });

  it('starts from nothing at rest, and stays finite at the furthest', () => {
    expect(fingerFor(0)).toBe(0);
    expect(fingerFor(-5)).toBe(0);
    expect(Number.isFinite(fingerFor(PULL_MAX))).toBe(true);
  });
});
