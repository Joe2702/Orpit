import { reducedMotion } from '../Motion';
import { isSettled, stepSpring, type Spring } from './spring';

// The light the quick tours move from one thing to the next (QuickTour here,
// layout/Tour.tsx on the website): everything is dimmed but one patch, which
// flies to the next thing on springs. This is the part both share: the patch's
// shape, the flight, and where the words go.

/** A lit patch: its middle, its size, and how round its corners are. */
export interface Spot {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

/** Everything but the patch, for clip-path. `W` and `H` are the size of the dimmed layer. */
export function around(s: Spot, W: number, H: number): string {
  const w = Math.max(0, s.w);
  const h = Math.max(0, s.h);
  const r = Math.max(0, Math.min(s.r, w / 2, h / 2));
  const n = (v: number) => v.toFixed(2);
  const [l, t, rr, b] = [s.x - w / 2, s.y - h / 2, s.x + w / 2, s.y + h / 2];
  const turn = (x: number, y: number) => `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}`;
  return `path(evenodd, "M0 0H${n(W)}V${n(H)}H0Z M${n(l + r)} ${n(t)}H${n(rr - r)}${turn(rr, t + r)}V${n(b - r)}${turn(rr - r, b)}H${n(l + r)}${turn(l, b - r)}V${n(t + r)}${turn(l + r, t)}Z")`;
}

/** How wide a circle around a point has to be to light the whole layer. */
export function wholeScreen(x: number, y: number, W: number, H: number): number {
  return 2 * Math.hypot(Math.max(x, W - x), Math.max(y, H - y));
}

/** Drawn out the way it's going, and a little thinner for it, as a drop would be. */
export function stretched(s: Spot, vx: number, vy: number): Spot {
  const px = Math.min(0.45, Math.abs(vx) / 3200);
  const py = Math.min(0.45, Math.abs(vy) / 3200);
  return { ...s, w: s.w * (1 + px) * (1 - py * 0.35), h: s.h * (1 + py) * (1 - px * 0.35) };
}

/** Where words `width` wide start, to sit centred on `x` without leaving the screen. */
export function besideX(x: number, width: number, W: number, margin: number): number {
  return Math.max(margin, Math.min(W - margin - width, x - width / 2));
}

export interface Move {
  x: number;
  v: number;
  to: number;
  spring: Spring;
}

/** One number on its spring, already where it's going. */
export const at = (x: number, spring: Spring): Move => ({ x, v: 0, to: x, spring });

/**
 * Several numbers on springs of their own, drawn together. A new place to go
 * takes over mid-flight, at the speed it had, so quick taps run together
 * instead of jumping. With less motion asked for, it's simply there.
 */
export class Flight<K extends string> {
  private frame = 0;
  private last = 0;

  constructor(
    readonly is: Record<K, Move>,
    private draw: () => void,
  ) {}

  to(next: Partial<Record<K, number>>): void {
    for (const k of Object.keys(next) as K[]) this.is[k].to = next[k]!;
    if (reducedMotion()) {
      for (const m of this.all()) Object.assign(m, { x: m.to, v: 0 });
      this.stop();
      this.draw();
    } else if (!this.frame) {
      this.last = 0;
      this.frame = requestAnimationFrame(this.step);
    }
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private all = () => Object.values(this.is) as Move[];

  private step = (now: number) => {
    const dt = this.last ? (now - this.last) / 1000 : 1 / 60;
    this.last = now;
    let moving = false;
    for (const m of this.all()) {
      Object.assign(m, stepSpring(m, m.to, m.spring, dt));
      if (isSettled(m, m.to, 0.2, 6)) Object.assign(m, { x: m.to, v: 0 });
      else moving = true;
    }
    this.frame = moving ? requestAnimationFrame(this.step) : 0;
    this.draw();
  };
}

/**
 * Calls `moved` when something has been shifted by what came or went above it
 * (a banner, a list arriving): its size stays the same, so nothing else says
 * so. `where` is its place on the page, whatever that's scrolled to.
 */
export function whenShifted(where: () => number | null, moved: () => void): () => void {
  let was = where();
  const id = window.setInterval(() => {
    const now = where();
    if (now == null) return;
    if (was != null && Math.abs(now - was) > 2) moved();
    was = now;
  }, 160);
  return () => window.clearInterval(id);
}
