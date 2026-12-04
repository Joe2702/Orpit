import { describe, it, expect } from 'vitest';
import { SPRINGS, isSettled, stepSpring, velocityTracker, type Spring, type SpringState } from '../lib/spring';

// Runs a spring frame by frame, the way animateSpring does, and records the path.
function run(from: number, to: number, v: number, c: Spring, fps = 60, maxFrames = 1000) {
  let s: SpringState = { x: from, v };
  const path: number[] = [from];
  let frames = 0;
  while (!isSettled(s, to) && frames < maxFrames) {
    s = stepSpring(s, to, c, 1 / fps);
    path.push(s.x);
    frames++;
  }
  return { s, path, frames };
}

describe('Spring', () => {
  it('settles at the target', () => {
    for (const c of Object.values(SPRINGS)) {
      const { s } = run(800, 0, 0, c);
      expect(isSettled(s, 0)).toBe(true);
      expect(Math.abs(s.x)).toBeLessThan(0.5);
    }
  });

  it('settles a sheet in about a third of a second, without bouncing', () => {
    const { path, frames } = run(800, 0, 0, SPRINGS.sheet);
    // Visually there (within 1%) by about 0.35 s, fully at rest soon after.
    const near = path.findIndex((x) => Math.abs(x) < 8);
    expect(near / 60).toBeLessThan(0.4);
    expect(frames / 60).toBeLessThan(0.7);
    // Critically damped: from rest it never crosses the target.
    expect(Math.min(...path)).toBeGreaterThan(-0.5);
  });

  it('carries the velocity it starts with', () => {
    // Flung down hard towards a target just below: it overshoots, then comes back.
    const { path, s } = run(0, 100, 4000, SPRINGS.sheet);
    expect(Math.max(...path)).toBeGreaterThan(100);
    expect(isSettled(s, 100)).toBe(true);
    // Already at the target but moving: it travels on before it returns.
    const moving = run(0, 0, 1000, SPRINGS.sheet);
    expect(Math.max(...moving.path)).toBeGreaterThan(10);
    // Flung the wrong way: it first goes the wrong way.
    const back = run(0, 100, -2000, SPRINGS.snappy);
    expect(Math.min(...back.path)).toBeLessThan(-10);
  });

  it('is the same spring at any frame rate', () => {
    const a = run(500, 0, 0, SPRINGS.snappy, 60);
    const b = run(500, 0, 0, SPRINGS.snappy, 120);
    // Same point in time (0.1 s): frame 6 at 60fps, frame 12 at 120fps.
    expect(Math.abs(a.path[6] - b.path[12])).toBeLessThan(1);
  });

  it('never produces NaN', () => {
    const odd: [SpringState, number, Spring, number][] = [
      [{ x: NaN, v: 0 }, 0, SPRINGS.sheet, 1 / 60],
      [{ x: 10, v: Infinity }, 0, SPRINGS.sheet, 1 / 60],
      [{ x: 10, v: 0 }, 0, { stiffness: 400, damping: 40, mass: 0 }, 1 / 60],
      [{ x: 10, v: 0 }, 0, { stiffness: 1e7, damping: 0, mass: 1 }, 1 / 60],
      [{ x: 10, v: 0 }, 0, SPRINGS.sheet, NaN],
      [{ x: 10, v: 0 }, 0, SPRINGS.sheet, -1],
      [{ x: 10, v: 0 }, 0, SPRINGS.sheet, 10],
      [{ x: 10, v: 0 }, NaN, SPRINGS.sheet, 1 / 60],
    ];
    for (const [s, to, c, dt] of odd) {
      let cur = s;
      for (let i = 0; i < 200; i++) {
        cur = stepSpring(cur, to, c, dt);
        expect(Number.isFinite(cur.x)).toBe(true);
        expect(Number.isFinite(cur.v)).toBe(true);
      }
    }
  });

  it('stops within a bounded number of steps', () => {
    const cases: [number, number, number][] = [
      [0, 2000, 0],
      [2000, 0, -8000],
      [-300, 300, 9000],
      [148, 0, 0],
    ];
    for (const c of Object.values(SPRINGS))
      for (const [from, to, v] of cases) {
        const { frames, s } = run(from, to, v, c);
        expect(isSettled(s, to)).toBe(true);
        expect(frames).toBeLessThan(90); // 1.5 s at 60fps, at the very most
      }
  });

  it('does nothing when there is no time', () => {
    expect(stepSpring({ x: 40, v: 100 }, 0, SPRINGS.sheet, 0)).toEqual({ x: 40, v: 100 });
  });

  it('steps even an absurdly stiff spring in bounded work, without NaN', () => {
    const s = stepSpring({ x: 10, v: 0 }, 0, { stiffness: 1e12, damping: 0, mass: 1 }, 1 / 60);
    expect(Number.isFinite(s.x) && Number.isFinite(s.v)).toBe(true);
  });
});

describe('velocityTracker', () => {
  it('reads a steady pull over the last ~80 ms', () => {
    const v = velocityTracker();
    for (let t = 0; t <= 200; t += 8) v.add(t * 0.6, t); // 600 px/s
    expect(v.get(200)).toBeCloseTo(600, 5);
  });

  it("doesn't take one jittery event for a flick", () => {
    const v = velocityTracker();
    for (let t = 0; t <= 96; t += 8) v.add(100, t); // held still
    v.add(104, 104); // a 4 px twitch in 8 ms: 500 px/s on its own
    expect(Math.abs(v.get(104))).toBeLessThan(100);
  });

  it('is 0 once the finger has stopped, or when too little was seen', () => {
    const v = velocityTracker();
    v.add(0, 0);
    v.add(50, 50);
    expect(v.get(50)).toBeGreaterThan(0);
    expect(v.get(200)).toBe(0);
    const w = velocityTracker();
    w.add(0, 0);
    w.add(20, 2);
    expect(w.get(2)).toBe(0);
  });
});
