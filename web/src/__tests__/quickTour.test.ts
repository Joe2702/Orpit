import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOTS } from '../lib/nav';
import { tourDue, tourHad, tourStops } from '../lib/quickTour';
import { around, besideX, stretched, whenShifted, wholeScreen, Flight, at } from '../lib/spotlight';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('the quick tour', () => {
  it('starts at the + and then goes along the bar', () => {
    expect(tourStops(true).map((s) => s.at)).toEqual(['plus', ...ROOTS]);
  });

  it('leaves Money out when it isn’t tracked: its tab isn’t there', () => {
    expect(tourStops(false).map((s) => s.at)).toEqual(['plus', 'home', 'analytics', 'you']);
  });

  it('has the page it talks about behind it', () => {
    for (const s of tourStops(true)) expect(s.tab).toBe(s.at === 'plus' ? 'home' : s.at);
  });

  it('is a few words a stop', () => {
    for (const s of tourStops(true)) expect(s.line.split(' ').length).toBeLessThanOrEqual(6);
  });

  it('finds both things it points at on the bar', () => {
    const app = fs.readFileSync(path.join(SRC, 'App.tsx'), 'utf8');
    expect(app).toContain('data-tour="plus"');
    expect(app).toContain('data-tour={tabs[i].s}');
  });

  it('is had once, after the first-run tour', () => {
    expect(tourDue({ email: 'a@b.c', introDone: false, tourPhone: false }, false)).toBe(false);
    expect(tourDue({ email: 'a@b.c', introDone: true, tourPhone: false }, false)).toBe(true);
    expect(tourDue({ email: 'a@b.c', introDone: true, tourPhone: true }, false)).toBe(false);
  });

  it('waits for a server that can remember it, but not on the phone’s own copy', () => {
    expect(tourDue({ email: 'a@b.c', introDone: true }, false)).toBe(false);
    expect(tourDue({ email: 'a@b.c', introDone: true }, true)).toBe(true);
    expect(tourDue({ email: 'a@b.c', introDone: true, tourPhone: true }, true)).toBe(false);
  });
});

describe('the quick tour, had', () => {
  it('doesn’t start again on an answer from before it was saved', () => {
    const unsaved = { email: 'a@b.c', introDone: true, tourPhone: false };
    tourHad.by = 'a@b.c';
    try {
      expect(tourDue(unsaved, false)).toBe(false);
      // Someone else signing in on this phone still has theirs.
      expect(tourDue({ ...unsaved, email: 'd@e.f' }, false)).toBe(true);
    } finally {
      tourHad.by = null;
    }
    expect(tourDue(unsaved, false)).toBe(true);
  });
});

describe('the light', () => {
  it('follows what it’s on when a banner pushes it down, and rests when nothing moves', () => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { setInterval, clearInterval });
    try {
      let y: number | null = 100;
      const moved = vi.fn();
      const stop = whenShifted(() => y, moved);
      vi.advanceTimersByTime(1000);
      expect(moved).not.toHaveBeenCalled();
      y = 140;
      vi.advanceTimersByTime(1000);
      expect(moved).toHaveBeenCalledTimes(1);
      // Gone for a moment, as a list is while it's fetched again.
      y = null;
      vi.advanceTimersByTime(400);
      y = 100;
      vi.advanceTimersByTime(400);
      expect(moved).toHaveBeenCalledTimes(2);
      stop();
      y = 300;
      vi.advanceTimersByTime(1000);
      expect(moved).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('leaves the patch out of the dim', () => {
    const p = around({ x: 50, y: 50, w: 40, h: 20, r: 10 }, 100, 200);
    expect(p).toMatch(/^path\(evenodd, "M0 0H100\.00V200\.00H0Z M40\.00 40\.00H60\.00A10\.00/);
    expect(p).not.toMatch(/NaN|Infinity/);
  });

  it('never rounds a corner past half its side, nor draws a patch inside out', () => {
    expect(around({ x: 50, y: 50, w: 40, h: 20, r: 999 }, 100, 100)).toBe(around({ x: 50, y: 50, w: 40, h: 20, r: 10 }, 100, 100));
    expect(around({ x: 50, y: 50, w: -5, h: -5, r: 9 }, 100, 100)).not.toMatch(/NaN/);
  });

  it('opens far enough to light every corner', () => {
    for (const [x, y] of [[0, 0], [360, 800], [50, 700]]) {
      const r = wholeScreen(x, y, 400, 850) / 2;
      for (const [cx, cy] of [[0, 0], [400, 0], [0, 850], [400, 850]]) expect(Math.hypot(cx - x, cy - y)).toBeLessThanOrEqual(r + 1e-9);
    }
  });

  it('stretches along its way and is itself again at rest', () => {
    const s = { x: 0, y: 0, w: 60, h: 60, r: 30 };
    expect(stretched(s, 0, 0)).toEqual(s);
    const fast = stretched(s, 1500, 0);
    expect(fast.w).toBeGreaterThan(60);
    expect(fast.h).toBeLessThan(60);
    expect(stretched(s, 99999, 0).w).toBeLessThan(90);
  });

  it('keeps the words on the screen', () => {
    expect(besideX(200, 100, 400, 24)).toBe(150);
    expect(besideX(20, 100, 400, 24)).toBe(24);
    expect(besideX(380, 100, 400, 24)).toBe(276);
    // Wider than there's room for: from the margin.
    expect(besideX(200, 500, 400, 24)).toBe(24);
  });

  it('gets where it’s going, and turns round mid-flight without a jump', () => {
    const frames: ((t: number) => void)[] = [];
    const g = globalThis as Record<string, unknown>;
    const was = [g.requestAnimationFrame, g.cancelAnimationFrame];
    g.requestAnimationFrame = (f: (t: number) => void) => frames.push(f);
    g.cancelAnimationFrame = () => {};
    try {
      const seen: number[] = [];
      const f: Flight<'x'> = new Flight({ x: at(0, { stiffness: 330, damping: 31, mass: 1 }) }, () => seen.push(f.is.x.x));
      let now = 1000;
      const run = (n: number) => {
        for (let i = 0; i < n && frames.length; i++) frames.shift()!((now += 16));
      };
      f.to({ x: 300 });
      run(8);
      f.to({ x: 0 });
      run(500);
      expect(f.is.x).toMatchObject({ x: 0, v: 0 });
      expect(frames.length).toBe(0); // at rest, nothing runs
      const jumps = seen.map((v, i) => Math.abs(v - (seen[i - 1] ?? 0)));
      expect(Math.max(...jumps)).toBeLessThan(60);
    } finally {
      [g.requestAnimationFrame, g.cancelAnimationFrame] = was;
    }
  });
});
