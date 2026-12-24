import { useEffect, useLayoutEffect, useRef } from 'react';
import { reducedMotion } from './Motion';

// The lit tab's pill, and the glass bubble it swells into: under a finger held
// on the bar, and on its way to a tab that was tapped. It's taller than the
// bar, and the tabs inside it are bigger. Apple's own bar does this itself
// (lib/nativeBar); this is the same thing drawn, for every other phone.
//
// The bubble shows its own copy of the tabs, lit and magnified, and the bar's
// tabs have a hole where it is, so nothing shows twice.

const BAR = 62;
const PILL = 52;

export interface TabCell {
  left: number;
  width: number;
  face: React.ReactNode;
}

/** One step of a spring, `dt` seconds on. */
export function spring(at: number, speed: number, to: number, stiff: number, damp: number, dt: number): [number, number] {
  const v = speed + (stiff * (to - at) - damp * speed) * dt;
  return [at + v * dt, v];
}

/** The bubble's box in the bar: swelled 0–1, and drawn out by its speed (px/s). */
export function bubble(x: number, w: number, swell: number, speed: number) {
  const pull = Math.min(0.3, Math.abs(speed) / 3000) * Math.min(1, Math.max(0, swell));
  const width = w * (1 + 0.34 * swell) * (1 + pull);
  const height = (PILL + 24 * swell) * (1 - pull * 0.4);
  return { left: x + w / 2 - width / 2, top: BAR / 2 - height / 2, width, height, zoom: 1 + 0.18 * swell };
}

/** Everything but a pill-shaped hole. */
export function hole(b: { left: number; top: number; width: number; height: number }): string {
  const r = Math.min(b.width, b.height) / 2;
  const n = (v: number) => v.toFixed(2);
  const [l, t, rr, bb] = [b.left, b.top, b.left + b.width, b.top + b.height];
  return `path(evenodd, "M-400 -400H4000V400H-400Z M${n(l + r)} ${n(t)}H${n(rr - r)}A${n(r)} ${n(r)} 0 0 1 ${n(rr - r)} ${n(bb)}H${n(l + r)}A${n(r)} ${n(r)} 0 0 1 ${n(l + r)} ${n(t)}Z")`;
}

export default function TabLens({ x, w, held, hidden, cells, under, onOut, children }: {
  /** Where the pill belongs, or is being held, in the bar's px. */
  x: number;
  w: number;
  held: boolean;
  hidden: boolean;
  cells: TabCell[];
  /** The bar's tabs, to cut the hole in. */
  under: React.RefObject<HTMLDivElement>;
  /** The bubble is out, or back in its pill. */
  onOut: (out: boolean) => void;
  children: React.ReactNode;
}) {
  const pill = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const now = useRef({ x, w, v: 0, swell: 0, vs: 0, out: false, frame: 0, last: 0 });
  const want = useRef({ x, w, held });
  want.current = { x, w, held };

  const draw = () => {
    const s = now.current;
    const b = bubble(s.x, s.w, s.swell, s.v);
    if (pill.current) {
      pill.current.style.transform = `translateX(${s.x}px)`;
      pill.current.style.width = `${s.w}px`;
      pill.current.style.visibility = s.out ? 'hidden' : 'visible';
    }
    const el = lens.current;
    if (!el) return;
    el.style.visibility = s.out ? 'visible' : 'hidden';
    if (under.current) under.current.style.clipPath = s.out ? hole(b) : '';
    if (!s.out) return;
    el.style.transform = `translate(${b.left}px, ${b.top}px)`;
    el.style.width = `${b.width}px`;
    el.style.height = `${b.height}px`;
    el.style.setProperty('--swell', String(Math.min(1, Math.max(0, s.swell))));
    if (copy.current) {
      copy.current.style.transform = `translate(${-b.left}px, ${-b.top}px) scale(${b.zoom})`;
      copy.current.style.transformOrigin = `${s.x + s.w / 2}px ${BAR / 2}px`;
    }
  };

  const step = (t: number) => {
    const s = now.current;
    const to = want.current;
    // A frame that came late moves it as far as one that didn't, not further.
    const dt = Math.min(0.032, s.last ? (t - s.last) / 1000 : 0.016);
    s.last = t;
    const still = reducedMotion();
    // On its way somewhere it's out too, less so for a short hop.
    const swell = to.held ? 1 : still ? 0 : Math.min(0.9, Math.max(0, Math.abs(to.x - s.x) - 4) / 40);
    if (still) {
      s.x = to.x;
      s.v = 0;
      s.swell = swell;
      s.vs = 0;
    } else {
      // Two halves: a stiff spring over one long step overshoots.
      for (let i = 0; i < 2; i++) {
        [s.x, s.v] = to.held ? spring(s.x, s.v, to.x, 900, 54, dt / 2) : spring(s.x, s.v, to.x, 330, 31, dt / 2);
        [s.swell, s.vs] = spring(s.swell, s.vs, swell, 380, 27, dt / 2);
      }
    }
    s.w = to.w;
    const rest = !to.held && Math.abs(to.x - s.x) < 0.3 && Math.abs(s.v) < 8 && Math.abs(s.swell) < 0.02 && Math.abs(s.vs) < 0.3;
    if (rest) Object.assign(s, { x: to.x, v: 0, swell: 0, vs: 0, last: 0 });
    if (s.out === rest) {
      s.out = !rest;
      onOut(!rest);
    }
    draw();
    s.frame = rest ? 0 : requestAnimationFrame(step);
  };

  const shown = useRef(false);
  useLayoutEffect(() => {
    const s = now.current;
    // Folded, or not placed yet: it's simply there when the bar is back.
    if (hidden || !shown.current) {
      cancelAnimationFrame(s.frame);
      if (s.out) onOut(false);
      Object.assign(s, { x, w, v: 0, swell: 0, vs: 0, out: false, frame: 0, last: 0 });
      shown.current = !hidden;
      draw();
    } else if (!s.frame && (held || Math.abs(x - s.x) > 0.3)) {
      s.frame = requestAnimationFrame(step);
    } else if (!s.frame) {
      s.w = w;
      draw();
    }
  });
  useEffect(() => () => cancelAnimationFrame(now.current.frame), []);

  return (
    <>
      <div ref={pill} aria-hidden className="tab-pill" style={{ opacity: hidden ? 0 : 1 }} />
      {children}
      <div ref={lens} aria-hidden className="tab-lens" style={{ visibility: 'hidden' }}>
        <div ref={copy} style={{ position: 'absolute', top: 0, left: 0, height: BAR }}>
          {cells.map((c, i) => (
            <div key={i} style={{ position: 'absolute', left: c.left, width: c.width, height: BAR, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, color: 'var(--indigo)' }}>
              {c.face}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
