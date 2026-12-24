import { useEffect, useLayoutEffect, useRef } from 'react';
import { animateSpring, stopSpring, velocityTracker } from './spring';
import { reducedMotion } from '../Motion';

// A medium detent shows this much of the screen.
const MEDIUM = 0.55;
// Let go moving down faster than this (px/s), at least FLICK_MIN px below
// where it rests, and the sheet closes.
const FLICK = 500;
const FLICK_MIN = 24;
// A medium detent that would hide less than this isn't worth having.
const MIN_TUCK = 96;
// The 'sheet' spring's natural frequency (√stiffness): springing back to the
// top from y px below it, it passes the top only if going up faster than this × y.
const OMEGA = 20;

/**
 * How a bottom sheet moves: up on a spring when it opens, down on one however
 * it closes, and with the finger in between.
 *
 * Opening, it rises from below the screen while the page behind dims. Closing
 * (the close button, a tap outside, Back, a Save, anything that clears the
 * sheet) it slides away and the page brightens; `onExited` says when it's
 * gone, so the caller keeps it on screen until then. Opening again mid-slide
 * catches it where it is.
 *
 * Pull it down to close: it follows the finger, and let go past a third of
 * its height (at most 180px), or with a flick down, it slides away carrying
 * the flick; otherwise it springs back. Pulled up past the top it gives a
 * third as much, and springs back.
 *
 * With `stay` (something typed in it isn't saved), a pull that would close it
 * springs back instead; `close` still hears of it, and asks.
 *
 * With `detents`, it opens at medium (about half the screen) and can be
 * pulled up to large (full height) or down to close, settling on whichever
 * the finger was heading for. Its content scrolls only at large; at medium a
 * pull up anywhere moves the sheet.
 *
 * A pull starts from the handle at the top at any time, and from anywhere in
 * the sheet when its content is already scrolled to the top, so scrolling the
 * content back up never closes it by accident. A touch on something that
 * drags by itself (the sleep dial, a reorder handle, a slider: anything with
 * `touch-action: none`, or marked `data-own-swipe`) is left to that.
 */
export function useSheetDrag(
  panel: React.RefObject<HTMLElement | null>,
  body: React.RefObject<HTMLElement | null>,
  backdrop: React.RefObject<HTMLElement | null>,
  close: () => void,
  on: boolean,
  { detents = false, stay = false, onExited }: { detents?: boolean; stay?: boolean; onExited: () => void }
) {
  const M = useRef({
    el: null as HTMLElement | null,
    y: null as number | null, // where the panel sits, px below its resting place; null while it isn't showing
    large: true,
    phase: 'idle' as 'opening' | 'open' | 'dragging' | 'closing' | 'idle',
    fade: [] as Animation[],
    // The panel's size and place, measured when they can have changed (it
    // opened, it or the screen resized, a drag began) rather than every frame.
    geo: { h: 0, screen: 0, top: 0 },
  });
  const latest = useRef({ on, detents, stay, onExited });
  latest.current = { on, detents, stay, onExited };

  const measure = (el: HTMLElement) => {
    M.current.geo = { h: el.offsetHeight, screen: el.parentElement?.clientHeight || window.innerHeight, top: el.offsetTop };
  };
  // Far enough down that none of it shows.
  const offscreen = () => {
    const g = M.current.geo;
    return Math.max(g.h, g.screen - g.top);
  };
  // Medium shows MEDIUM of the screen; a sheet not much taller than that just shows whole.
  const medium = () => {
    const g = M.current.geo;
    const m = Math.round(g.h - g.screen * MEDIUM);
    return m < MIN_TUCK ? 0 : m;
  };
  const floor = () => (latest.current.detents ? medium() : 0);
  const rest = () => (latest.current.detents && !M.current.large ? medium() : 0);

  const place = (y: number) => {
    const el = panel.current;
    M.current.y = y;
    if (!el) return;
    el.style.transform = y ? `translateY(${y}px)` : '';
    const b = backdrop.current;
    if (b) {
      const f = floor();
      b.style.opacity = String(y <= f ? 1 : Math.max(0, 1 - (y - f) / Math.max(1, offscreen() - f)));
    }
  };
  const setLarge = (large: boolean) => {
    M.current.large = large;
    const b = body.current;
    if (!b) return;
    const tucked = latest.current.detents && !large;
    b.style.overflowY = tucked ? 'hidden' : 'auto';
    // At medium it can't be scrolled, so it shows its top.
    if (tucked && b.scrollTop > 0) {
      if (typeof b.scrollTo === 'function') b.scrollTo({ top: 0, behavior: 'smooth' });
      else b.scrollTop = 0;
    }
  };
  const rise = (el: HTMLElement, from: number) => {
    M.current.phase = 'opening';
    animateSpring(el, { from, to: rest(), spring: 'sheet', onUpdate: place }).then((done) => {
      if (done && M.current.phase === 'opening') M.current.phase = 'open';
    });
  };
  const gone = (done: boolean) => {
    if (!done || latest.current.on) return;
    M.current.y = null;
    M.current.phase = 'idle';
    latest.current.onExited();
  };
  // Slides it away from where it is. It aims a few px past out of sight and
  // counts as gone once within those few px, at whatever speed: nothing of it
  // shows by then, so it's unmounted without waiting for the spring to stop.
  const exit = (el: HTMLElement, velocity?: number) => {
    M.current.phase = 'closing';
    animateSpring(el, { from: M.current.y ?? 0, to: offscreen() + 4, velocity, restDelta: 4, restSpeed: Infinity, spring: 'sheet', onUpdate: place }).then(gone);
  };
  // Without the slide, the panel and the dim fade, each on its own: fading
  // their shared parent would cut the panel's glass off from the page behind.
  const fade = (from: number, to: number) => {
    const fill: FillMode = to ? 'none' : 'forwards';
    const easing = to ? 'ease-out' : 'ease-in';
    M.current.fade = [panel.current, backdrop.current].flatMap((n) => (n?.animate ? [n.animate([{ opacity: from }, { opacity: to }], { duration: 150, easing, fill })] : []));
    return M.current.fade[0] as Animation | undefined;
  };

  // Open and close. A layout effect, so a new sheet is placed below the
  // screen before it's ever painted.
  useLayoutEffect(() => {
    const el = panel.current;
    const m = M.current;
    if (!el) {
      m.y = null;
      // Nothing left to slide away: don't leave the caller waiting.
      if (!on) latest.current.onExited();
      return;
    }
    if (m.el !== el) {
      m.el = el;
      m.y = null;
    }
    m.fade.forEach((a) => a.cancel());
    m.fade = [];
    measure(el);

    if (on) {
      if (detents && body.current) body.current.scrollTop = 0;
      setLarge(!detents);
      if (reducedMotion()) {
        // No slide: a quick fade instead of a sheet that's suddenly there.
        if (m.y === null) fade(0, 1);
        stopSpring(el);
        place(rest());
        m.phase = 'open';
        return;
      }
      if (m.y === null) place(offscreen());
      rise(el, m.y!);
      return;
    }

    if (m.y === null) {
      latest.current.onExited();
      return;
    }
    // Leaving. Nothing in it keeps focus (or the keyboard) while it goes.
    const a = document.activeElement;
    if (a instanceof HTMLElement && el.contains(a)) a.blur();
    if (reducedMotion()) {
      m.phase = 'closing';
      const f = fade(1, 0);
      if (f) f.onfinish = () => gone(true);
      else gone(true);
      return;
    }
    // A pull that closed it has already started it away; this carries that on.
    exit(el);
  }, [on, detents]); // eslint-disable-line react-hooks/exhaustive-deps

  // Unmounted mid-slide (a sign-out, say): stop writing to a detached panel.
  useEffect(
    () => () => {
      const el = M.current.el;
      if (el) stopSpring(el);
    },
    []
  );

  // A sheet whose code or data was still loading grows once it arrives. If
  // that happens while it's rising, keep its top edge where it was and carry
  // on, rather than letting the rest of it appear all at once. A sheet resting
  // at medium moves to where medium now is (the screen too can change size:
  // the keyboard, a rotation). One sliding away aims for where out of sight
  // now is.
  useEffect(() => {
    const el = panel.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let top = el.offsetTop;
    const ro = new ResizeObserver(() => {
      measure(el);
      const grew = top - M.current.geo.top;
      top = M.current.geo.top;
      const m = M.current;
      if (m.y === null) return;
      if (m.phase === 'closing') {
        if (!reducedMotion()) exit(el);
        return;
      }
      const moved = m.phase === 'open' && latest.current.detents && !m.large && Math.abs(m.y - rest()) > 1;
      if (reducedMotion()) {
        if (moved) place(rest());
      } else if (grew > 0 && m.phase === 'opening') rise(el, m.y + grew);
      else if (moved) rise(el, m.y + Math.max(0, grew));
    });
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  // At medium, the lower part is out of sight and can't be scrolled to; a
  // keyboard or screen reader moving focus down there brings the sheet up.
  useEffect(() => {
    const el = panel.current;
    if (!on || !el) return;
    const onFocus = (e: FocusEvent) => {
      const m = M.current;
      if (!latest.current.detents || m.large || m.phase === 'dragging' || m.phase === 'closing') return;
      const r = (e.target as HTMLElement).getBoundingClientRect?.();
      if (!r || r.bottom <= window.innerHeight) return;
      setLarge(true);
      m.phase = 'open';
      animateSpring(el, { from: m.y ?? 0, to: 0, spring: 'sheet', onUpdate: place });
    };
    el.addEventListener('focusin', onFocus);
    return () => el.removeEventListener('focusin', onFocus);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dragging.
  useEffect(() => {
    const el = panel.current;
    if (!on || !el) return;
    let start: { x: number; y: number; from: EventTarget | null; fromHandle: boolean; scrolled: boolean; base: number } | null = null;
    let dragging = false;
    // How fast the sheet itself has been moving (px/s, down is positive).
    const speed = velocityTracker();

    const ownDrag = (from: EventTarget | null) => {
      for (let n = from as Element | null; n && n !== el; n = n.parentElement) {
        if (n instanceof HTMLElement && n.dataset.ownSwipe !== undefined) return true;
        if (n.matches('input[type=range], textarea, [contenteditable=true]')) return true;
        if (getComputedStyle(n).touchAction === 'none') return true;
      }
      return false;
    };
    // Content the touch is on that scrolls (the sheet's own, or a list inside
    // it), and whether any of it is scrolled away from its top. The body at
    // medium has its scrolling turned off, so it doesn't count.
    const scrollers = (from: EventTarget | null) => {
      let any = false;
      let scrolled = false;
      for (let n = from as Element | null; n && n !== el; n = n.parentElement) {
        if (n.scrollHeight <= n.clientHeight + 1) continue;
        const oy = getComputedStyle(n).overflowY;
        if (oy !== 'auto' && oy !== 'scroll') continue;
        any = true;
        if (n.scrollTop > 0) scrolled = true;
      }
      return { any, scrolled };
    };

    const down = (e: TouchEvent) => {
      // A second finger mid-pull is ignored; the pull ends when the first lifts.
      if (dragging) return;
      if (e.touches.length !== 1 || ownDrag(e.target)) {
        start = null;
        return;
      }
      const handle = el.querySelector('[data-sheet-handle]');
      const t = e.touches[0];
      // Whether the content was scrolled away from its top is decided here,
      // as the finger lands: a pull that scrolls it back up never goes on to
      // move the sheet in the same gesture.
      start = { x: t.clientX, y: t.clientY, from: e.target, fromHandle: !!handle && handle.contains(e.target as Node), scrolled: scrollers(e.target).scrolled, base: 0 };
      dragging = false;
      speed.reset();
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const t = e.touches[0];
      const d = t.clientY - start.y;
      if (!dragging) {
        if (Math.abs(d) < 8) return;
        // Sideways is someone else's (a row being swiped, a strip scrolled).
        if (Math.abs(t.clientX - start.x) > Math.abs(d)) {
          start = null;
          return;
        }
        // Down moves the sheet once the content is at its top; up only when
        // there's no content to scroll (or it's at medium, where it doesn't).
        const sc = scrollers(start.from);
        if (!start.fromHandle && (d > 0 ? start.scrolled || sc.scrolled : sc.any)) {
          start = null;
          return;
        }
        dragging = true;
        measure(el);
        // Caught mid-slide: carry on from where it is (above the top, from
        // the finger travel that put it there, so it doesn't jump).
        const cur = stopSpring(el);
        const at = cur ? cur.x : M.current.y ?? 0;
        start.base = at < 0 ? at * 3 : at;
        M.current.phase = 'dragging';
      }
      e.preventDefault();
      const raw = start.base + d;
      // Past the top it gives a third as much.
      const y = raw < 0 ? raw / 3 : raw;
      place(y);
      speed.add(y, e.timeStamp);
    };
    const up = (e: TouchEvent) => {
      if (!start) return;
      start = null;
      if (!dragging) return;
      dragging = false;
      // A finger that stopped before lifting isn't flicking.
      const v = speed.get(e.timeStamp);
      const y = M.current.y ?? 0;
      const h = M.current.geo.h;
      const f = floor();
      // Far enough below where it rests lowest (a third of what shows, at most 180px), or flicked down from a little below there.
      if (y - f > Math.min((h - f) / 3, 180) || (v > FLICK && y - f > FLICK_MIN)) {
        // Away at once, carrying the flick; the close catches up with it.
        if (!latest.current.stay && !reducedMotion()) exit(el, v);
        close();
        if (!latest.current.stay) return;
      }
      let to = 0;
      if (latest.current.detents) {
        // Whichever detent the finger was heading for.
        const aim = y + v * 0.2;
        to = Math.abs(aim - f) < Math.abs(aim) ? f : 0;
        setLarge(to === 0);
      }
      // Back to the top, not so fast up that it sails far past it and
      // shows the page below.
      const velocity = to === 0 ? Math.max(v, -800 - OMEGA * Math.max(0, y)) : v;
      M.current.phase = 'open';
      animateSpring(el, { from: y, to, velocity, spring: 'sheet', onUpdate: place });
    };

    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [on, close]); // eslint-disable-line react-hooks/exhaustive-deps
}
