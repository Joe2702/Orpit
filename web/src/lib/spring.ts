import { reducedMotion } from '../Motion';

// Springs for the things a finger moves: a sheet, a swiped row, a dropped
// block. A spring carries the speed the finger let go with, and a new one
// started on the same thing takes over from wherever the last one had got to,
// at the speed it was going, so a sheet caught mid-slide never jumps.
//
// The maths is a plain mass on a spring with damping, stepped in small fixed
// slices so it behaves the same at 30, 60 or 120 frames a second. No library:
// it's a few lines, and it only ever writes a number through a callback (the
// callers turn it into a transform).

export interface Spring {
  stiffness: number;
  damping: number;
  mass: number;
}

export type SpringName = 'sheet' | 'snappy';

export const SPRINGS: Record<SpringName, Spring> = {
  /** Critically damped: no bounce of its own, settled in about 0.35 s. A hard flick can still carry it past. */
  sheet: { stiffness: 400, damping: 40, mass: 1 },
  /** Quicker, with a hint of overshoot: rows and blocks snapping into place. */
  snappy: { stiffness: 600, damping: 38, mass: 1 },
};

export interface SpringState {
  x: number;
  v: number; // per second
}

const SLICE = 1 / 240;
// A frame that took longer than this (the app was in the background, say) is
// stepped as if it took this long, rather than leaping.
const MAX_DT = 0.064;
const MAX_SLICES = 2000;
// A spring that never settles (a custom one with no damping) is stopped at
// its target after this much spring time, rather than running forever.
const MAX_TIME = 2;

/** Moves a spring on by `dt` seconds towards `to`. Pure: same input, same output. */
export function stepSpring(s: SpringState, to: number, c: Spring, dt: number): SpringState {
  let x = Number.isFinite(s.x) ? s.x : to;
  let v = Number.isFinite(s.v) ? s.v : 0;
  if (!Number.isFinite(to)) return { x, v: 0 };
  const m = c.mass > 0 ? c.mass : 1;
  const k = Math.max(0, c.stiffness || 0);
  const d = Math.max(0, c.damping || 0);
  // Small enough slices that even a stiff spring can't blow up.
  const slice = Math.min(SLICE, 1 / (Math.sqrt(k / m) + d / m + 1));
  let left = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), MAX_DT) : 0;
  // A wildly stiff custom spring would need tens of thousands of slices a
  // frame; past this many it just moves on less far that frame.
  for (let i = 0; left > 1e-9 && i < MAX_SLICES; i++) {
    const h = Math.min(slice, left);
    v += ((-k * (x - to) - d * v) / m) * h;
    x += v * h;
    left -= h;
  }
  return { x, v };
}

/** At rest: within half a pixel of the target and barely moving. */
export function isSettled(s: SpringState, to: number, restDelta = 0.5, restSpeed = 10): boolean {
  return Math.abs(s.x - to) < restDelta && Math.abs(s.v) < restSpeed;
}

interface Run extends SpringState {
  raf: number;
  end: (finished: boolean) => void;
}
const runs = new WeakMap<object, Run>();

/**
 * Springs `target`'s value to `to`, calling `onUpdate` with each new value
 * (straight away with the first, so it can be placed before the next paint).
 * Resolves true once it settles, false if something interrupts it.
 *
 * Starting another spring on the same target cancels this one; the new one
 * starts from where this one was and at its speed, unless `from` or
 * `velocity` say otherwise. When the phone asks for less motion it jumps
 * straight to the end.
 */
export function animateSpring(
  target: object,
  o: {
    to: number;
    from?: number;
    velocity?: number;
    spring?: SpringName | Spring;
    onUpdate: (x: number) => void;
    /** How close counts as there, in px (default half a pixel), and how slow, in px/s (default 10). */
    restDelta?: number;
    restSpeed?: number;
  }
): Promise<boolean> {
  const prev = runs.get(target);
  const from = o.from ?? prev?.x ?? o.to;
  const velocity = o.velocity ?? prev?.v ?? 0;
  stopSpring(target);
  const c = typeof o.spring === 'object' ? o.spring : SPRINGS[o.spring ?? 'sheet'];

  if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
    o.onUpdate(o.to);
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const run: Run = { x: from, v: velocity, raf: 0, end: resolve };
    runs.set(target, run);
    o.onUpdate(from);
    let last = -1;
    let elapsed = 0;
    const frame = (now: number) => {
      // Stopped, or taken over by another spring, since this frame was asked for.
      if (runs.get(target) !== run) return;
      const dt = last < 0 ? 1 / 60 : (now - last) / 1000;
      last = now;
      elapsed += Math.min(dt, MAX_DT);
      const s = stepSpring(run, o.to, c, dt);
      run.x = s.x;
      run.v = s.v;
      if (isSettled(s, o.to, o.restDelta, o.restSpeed) || elapsed > MAX_TIME) {
        runs.delete(target);
        run.x = o.to;
        run.v = 0;
        o.onUpdate(o.to);
        resolve(true);
        return;
      }
      o.onUpdate(s.x);
      // onUpdate may itself have stopped or replaced this spring.
      if (runs.get(target) !== run) return;
      run.raf = requestAnimationFrame(frame);
    };
    run.raf = requestAnimationFrame(frame);
  });
}

/** Stops `target`'s spring where it is. Returns where that was, and how fast it was going, if one was running. */
export function stopSpring(target: object): SpringState | null {
  const r = runs.get(target);
  if (!r) return null;
  cancelAnimationFrame(r.raf);
  runs.delete(target);
  r.end(false);
  return { x: r.x, v: r.v };
}

/**
 * How fast something a finger moves is going, in px/s, from where it was over
 * the last ~80 ms rather than the last two events, so one jittery event can't
 * read as a flick. Fed where the thing was placed (not the raw finger), so a
 * rubber-banded pull reports the speed it actually moved at.
 */
export function velocityTracker(windowMs = 80) {
  let s: { x: number; t: number }[] = [];
  return {
    reset() {
      s = [];
    },
    add(x: number, t: number) {
      s.push({ x, t });
      while (s.length > 2 && t - s[0].t > windowMs) s.shift();
    },
    /** 0 if the finger stopped before `now` (more than 100 ms since it last moved), or too little was seen to tell. */
    get(now: number) {
      const a = s[0];
      const b = s[s.length - 1];
      if (!a || b.t - a.t < 10 || now - b.t > 100) return 0;
      const v = ((b.x - a.x) / (b.t - a.t)) * 1000;
      return Number.isFinite(v) ? v : 0;
    },
  };
}
