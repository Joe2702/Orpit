import { useEffect, useRef, useState } from 'react';
import { animateSpring, stopSpring, velocityTracker } from './spring';
import { gestureAxis, ownsDrag } from './screenMotion';

// Pull to refresh: at the top of a screen, pulling down drags the page with
// a growing resistance, and a small ring fills as it nears the point where
// letting go refreshes. Past that point it ticks once; let go there and the
// ring spins, held open, until the refresh is done, then the page springs
// back up.
//
// The finger only ever moves things through refs. React hears about it twice:
// when refreshing starts, and when it stops.

/** How far the page must be pulled (after resistance) for a refresh, in px. */
export const PULL_THRESHOLD = 64;
/** The furthest the page can be pulled, however far the finger goes. */
export const PULL_MAX = 140;
/** Where the page waits while refreshing. */
export const PULL_HOLD = 52;
// The ring's radius in its 28px box; its full length.
export const RING_R = 10;
const RING = 2 * Math.PI * RING_R;

/**
 * How far the page moves for `d` px of finger: almost one for one at first,
 * then less and less, never past PULL_MAX. About 107px of finger reaches the
 * threshold.
 */
export function rubberBand(d: number, max = PULL_MAX): number {
  if (!(d > 0)) return 0;
  return max * (1 - Math.exp((-0.8 * d) / max));
}

/** The finger travel that rubberBand turns into `p` px of pull: its inverse, to catch the page where it is. */
export function fingerFor(p: number, max = PULL_MAX): number {
  if (!(p > 0)) return 0;
  return (-max / 0.8) * Math.log(1 - Math.min(p, max * 0.999) / max);
}

/** How full the ring is, 0 to 1, with the page pulled `p` px. */
export function pullProgress(p: number): number {
  if (!(p > 0)) return 0;
  return Math.min(1, p / PULL_THRESHOLD);
}

// Something under the finger that scrolls up and down by itself and isn't at
// its top: a pull down scrolls it back, rather than refreshing.
function scrolledWithin(from: EventTarget | null, root: Element): boolean {
  for (let n = from as Element | null; n && n !== root; n = n.parentElement) {
    if (n.scrollTop <= 0) continue;
    const oy = getComputedStyle(n).overflowY;
    if (oy === 'auto' || oy === 'scroll') return true;
  }
  return false;
}

export function usePullToRefresh(o: {
  /** What moves: the scroller, pulled down off the top. */
  scroller: React.RefObject<HTMLDivElement | null>;
  ring: React.RefObject<HTMLDivElement | null>;
  arc: React.RefObject<SVGCircleElement | null>;
  /** Whether letting go past the threshold refreshes (signed in, say). */
  enabled: () => boolean;
  refresh: () => Promise<void>;
  haptic: () => void;
  /** Changes when the page's elements are new ones, so the listeners move to them. */
  key: string;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const M = useRef({ p: 0, refreshing: false });
  const latest = useRef(o);
  latest.current = o;

  const place = (p: number) => {
    const m = M.current;
    m.p = p;
    const { scroller, ring, arc } = latest.current;
    const sc = scroller.current;
    if (sc) sc.style.transform = p > 0.5 ? `translate3d(0,${p}px,0)` : '';
    const prog = pullProgress(p);
    if (ring.current) {
      // Sits in the middle of the gap the page leaves, fading in as it opens.
      ring.current.style.opacity = String(Math.min(1, p / 32));
      ring.current.style.transform = `translate3d(0,${Math.max(0, p / 2 - 14)}px,0) rotate(${m.refreshing ? 0 : prog * 270}deg)`;
    }
    // Filling to four fifths, so it reads as a spinner's arc rather than a closed ring.
    if (arc.current && !m.refreshing) arc.current.style.strokeDashoffset = String(RING * (1 - 0.8 * prog));
  };

  useEffect(() => {
    const sc = o.scroller.current;
    if (!sc) return;
    // The finger being followed, by its id so a second one can't take over.
    let start: { x: number; y: number; id: number; from: EventTarget | null } | null = null;
    let pulling = false;
    let over = false;
    // Finger travel already "in" the page when it was caught on its way back
    // up, and how much the app is zoomed (Text size): the finger moves in
    // on-screen px, the page in the app's own.
    let base = 0;
    let scale = 1;
    const speed = velocityTracker();
    const find = (l: TouchList) => {
      for (let i = 0; i < l.length; i++) if (l[i].identifier === start?.id) return l[i];
      return null;
    };

    const down = (e: TouchEvent) => {
      // Another finger landing mid-pull: keep following the first.
      if (start && find(e.touches)) return;
      // A pull whose end never reached us: don't leave the page down.
      if (pulling && !M.current.refreshing) animateSpring(M.current, { from: M.current.p, to: 0, spring: 'sheet', onUpdate: place });
      start = null;
      pulling = false;
      if (M.current.refreshing || e.touches.length !== 1 || sc.scrollTop > 0 || !latest.current.enabled()) return;
      // A surface that takes the finger itself: a stroke drawn down a page of Notes.
      if ((e.target as Element | null)?.closest?.('[data-no-pull]')) return;
      const t = e.touches[0];
      start = { x: t.clientX, y: t.clientY, id: t.identifier, from: e.target };
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const t = find(e.touches);
      if (!t) return;
      const dy = t.clientY - start.y;
      if (!pulling) {
        const axis = gestureAxis(t.clientX - start.x, dy);
        if (!axis) return;
        // Only a pull down from the very top, not on something that drags
        // by itself or inside a box scrolled down; anything else is a scroll
        // or a swipe. (Checked here rather than on every touch.)
        if (axis !== 'y' || dy <= 0 || sc.scrollTop > 0 || ownsDrag(start.from, sc, 'y') || scrolledWithin(start.from, sc)) {
          start = null;
          return;
        }
        pulling = true;
        stopSpring(M.current);
        base = fingerFor(M.current.p);
        over = M.current.p >= PULL_THRESHOLD;
        scale = sc.getBoundingClientRect().height / sc.offsetHeight || 1;
        speed.reset();
      }
      // The page's own bounce would move it twice over.
      if (e.cancelable) e.preventDefault();
      const p = rubberBand(base + dy / scale);
      place(p);
      speed.add(p, e.timeStamp);
      const past = p >= PULL_THRESHOLD;
      if (past && !over) latest.current.haptic();
      over = past;
    };
    const up = async (e: TouchEvent) => {
      if (!start || !find(e.changedTouches)) return;
      start = null;
      if (!pulling) return;
      pulling = false;
      const m = M.current;
      let v = e.type === 'touchend' ? speed.get(e.timeStamp) : 0;
      if (e.type === 'touchend' && m.p >= PULL_THRESHOLD && latest.current.enabled()) {
        m.refreshing = true;
        setRefreshing(true);
        animateSpring(m, { from: m.p, to: PULL_HOLD, velocity: v, spring: 'sheet', onUpdate: place });
        try {
          await latest.current.refresh();
        } catch {
          /* offline or asleep: keep what we have */
        }
        m.refreshing = false;
        setRefreshing(false);
        v = 0;
      }
      animateSpring(m, { from: m.p, to: 0, velocity: v, spring: 'sheet', onUpdate: place });
    };

    sc.addEventListener('touchstart', down, { passive: true });
    // Not passive: a pull owns the gesture, the page mustn't scroll or bounce under it.
    sc.addEventListener('touchmove', move, { passive: false });
    sc.addEventListener('touchend', up, { passive: true });
    sc.addEventListener('touchcancel', up, { passive: true });
    return () => {
      sc.removeEventListener('touchstart', down);
      sc.removeEventListener('touchmove', move);
      sc.removeEventListener('touchend', up);
      sc.removeEventListener('touchcancel', up);
      stopSpring(M.current);
    };
  }, [o.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return refreshing;
}
