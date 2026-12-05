import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { animateSpring, stopSpring, velocityTracker } from './spring';
import { ROOTS, navKind, type NavEntry } from './nav';
import { reducedMotion } from '../Motion';
import { isRTL } from '../i18n';

// Screens that move like a navigation stack: a pushed screen slides in from
// the trailing edge over the one it came from, which drifts a little towards
// the leading edge and dims; Back plays it in reverse; a swipe in from the
// leading edge drags the screen off by hand. Tabs swap at once.
//
// There is still one live scroller and one live screen. The screen being left
// isn't kept rendered: React takes its node away as usual, and that same node
// (not a copy, so charts, images and typed-in fields look exactly as they
// did) is lifted into a still layer that slides out, scrolled where it was.
// On a push it is then kept, detached from the page, with the stack entry it
// belongs to, so a swipe back can show it underneath while the finger drags;
// it's dropped as soon as that entry leaves the stack.

/** How far the screen underneath sits towards the leading edge, as a share of the width. */
export const PARALLAX = 0.3;
/** How dark the screen underneath gets at its furthest. */
export const DIM = 0.12;
/** A swipe back starts this close to the leading edge, in px. */
export const EDGE = 20;
/** Let go moving this fast towards the trailing edge (px/s) and it goes back. */
export const SWIPE_FLICK = 500;
/** Stills are kept for this many levels down the stack at most; below that a swipe back is off. */
const KEEP_STILLS = 6;

/** Where the screen underneath sits, in px towards the trailing edge (so ≤ 0), while the top one is `x` px across. */
export function underOffset(x: number, width: number): number {
  const c = Math.min(Math.max(x, 0), width);
  return -PARALLAX * (width - c);
}

/** How dim the screen underneath is while the top one is `x` px across. */
export function dimAt(x: number, width: number): number {
  if (!(width > 0)) return 0;
  return DIM * (1 - Math.min(Math.max(x, 0), width) / width);
}

/**
 * Whether a swipe back let go `x` px across a `width`-wide screen, moving at
 * `v` px/s (towards the trailing edge is positive), goes back: past a third
 * of the way, or flicked that way. Flicked back towards the edge it came
 * from, it stays, wherever it was.
 */
export function shouldCommitSwipe(x: number, width: number, v: number): boolean {
  if (!(width > 0) || !(x > 0)) return false;
  if (v > SWIPE_FLICK) return true;
  if (v < -SWIPE_FLICK) return false;
  return x > width / 3;
}

/**
 * Which way a touch is going, once it has moved `slop` px: across ('x') or
 * up and down ('y'). Null until then. Decided once, so a swipe never turns
 * into a scroll halfway through, or the other way round.
 */
export function gestureAxis(dx: number, dy: number, slop = 10): 'x' | 'y' | null {
  if (Math.hypot(dx, dy) < slop) return null;
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

/**
 * Whether an element's `touch-action` keeps drags along `axis` ('x' across,
 * 'y' up and down) for itself: `none` keeps every drag; `pan-y` leaves the
 * page only the up-and-down ones, so it keeps the sideways ones (a row that
 * swipes open), and `pan-x` the other way round.
 */
export function touchActionOwns(touchAction: string, axis?: 'x' | 'y'): boolean {
  if (touchAction === 'none') return true;
  return (axis === 'x' && touchAction === 'pan-y') || (axis === 'y' && touchAction === 'pan-x');
}

/**
 * Whether the touch landed on something that drags by itself: the sleep
 * dial, a reorder handle, a slider (anything with `touch-action: none`, or
 * marked `data-own-swipe`), or a text field. With an `axis`, also something
 * that only keeps drags that way (see touchActionOwns).
 */
export function ownsDrag(from: EventTarget | null, root: Element, axis?: 'x' | 'y'): boolean {
  for (let n = from as Element | null; n && n !== root; n = n.parentElement) {
    if (n instanceof HTMLElement && n.dataset.ownSwipe !== undefined) return true;
    if (n.matches('input[type=range], textarea, [contenteditable=true]')) return true;
    if (touchActionOwns(getComputedStyle(n).touchAction, axis)) return true;
  }
  return false;
}

// Something under the finger that scrolls sideways and isn't at its start: a
// drag towards the trailing edge scrolls it back, rather than leaving the screen.
function scrollsBack(from: EventTarget | null, root: Element, rtl: boolean): boolean {
  for (let n = from as Element | null; n && n !== root; n = n.parentElement) {
    if (n.scrollWidth <= n.clientWidth + 1) continue;
    const ox = getComputedStyle(n).overflowX;
    if (ox !== 'auto' && ox !== 'scroll') continue;
    if (rtl ? n.scrollLeft < 0 : n.scrollLeft > 0) return true;
  }
  return false;
}

interface Still {
  layer: HTMLDivElement;
  bg: HTMLDivElement;
  view: HTMLDivElement;
  scroll: number;
}

interface Run {
  kind: 'push' | 'pop' | 'swipe' | 'fade';
  top: HTMLElement;
  under: HTMLElement;
  /** Moves with `under`: the still a swipe uncovered, fading into the live screen. */
  also?: HTMLElement;
  x: number;
  width: number;
  cleanup: () => void;
}

// The one spring every transition runs on, so a new one takes over the last.
const NAV = {};

const div = (css: string) => {
  const d = document.createElement('div');
  d.style.cssText = css;
  return d;
};

export function useScreenMotion(o: {
  /** Clips the moving screens; the live pane and both layer holders sit in it. */
  stage: React.RefObject<HTMLDivElement | null>;
  /** The live screen and its scroller, moved as one. */
  pane: React.RefObject<HTMLDivElement | null>;
  /** The page background inside the pane, shown while it moves over another screen. */
  paneBg: React.RefObject<HTMLDivElement | null>;
  /** Holders for still screens below and above the pane. */
  below: React.RefObject<HTMLDivElement | null>;
  above: React.RefObject<HTMLDivElement | null>;
  scroller: React.RefObject<HTMLDivElement | null>;
  screen: string;
  history: NavEntry[];
  /** Whether a swipe back may start now (a pushed screen, nothing over it). */
  canSwipe: () => boolean;
  back: () => void;
  haptic: () => void;
  /** Changes when the page's elements are new ones, so the listeners move to them. */
  key: string;
}) {
  const M = useRef({
    live: null as HTMLElement | null,
    // The screen node React just took away, until it's been lifted out.
    leaving: null as HTMLElement | null,
    prev: { screen: o.screen, history: o.history },
    // The live screen's scroll position and the scroller's bottom padding,
    // kept as they change: by the time a new screen is in, the scroller
    // already shows (and is clamped to) the new one.
    scroll: 0,
    pad: '',
    stills: new Map<NavEntry, Still>(),
    run: null as Run | null,
    // The still kept for a swipe back, waiting hidden in the page (see park).
    parked: null as Still | null,
    dim: null as HTMLDivElement | null,
    handoff: null as { x: number; v: number } | null,
  });
  const latest = useRef(o);
  latest.current = o;

  // The screen layer's ref: remembers the node being replaced.
  const screenRef = useCallback((el: HTMLDivElement | null) => {
    const m = M.current;
    if (!el || el === m.live) return;
    if (m.live) m.leaving = m.live;
    m.live = el;
  }, []);

  // The stage's place in the app, so a moving screen can carry the app's own
  // background lined up with the one behind it (some themes draw patterns).
  const geo = () => {
    const st = latest.current.stage.current!;
    const root = (st.offsetParent as HTMLElement | null) ?? st;
    return { width: st.clientWidth, left: st.offsetLeft, top: st.offsetTop, w: root.clientWidth, h: root.clientHeight };
  };
  const fitBg = (bg: HTMLElement, g: ReturnType<typeof geo>) => {
    bg.style.left = `${-g.left}px`;
    bg.style.top = `${-g.top}px`;
    bg.style.width = `${g.w}px`;
    bg.style.height = `${g.h}px`;
  };
  const showPaneBg = (on: boolean, g?: ReturnType<typeof geo>) => {
    const bg = latest.current.paneBg.current;
    if (!bg) return;
    if (on && g) fitBg(bg, g);
    bg.style.display = on ? 'block' : 'none';
  };

  // A still of a screen: its node in a box the size of the scroller, scrolled
  // where it was, so sticky parts (a floating Save) stay where they were.
  const still = (node: HTMLElement, scroll: number, gap: number, pad: string): Still => {
    const layer = div('position:absolute;inset:0;overflow:hidden;pointer-events:none');
    // Stops its entrance animations playing again each time it's put in the page (theme.css).
    layer.dataset.navStill = '';
    layer.setAttribute('aria-hidden', 'true');
    layer.setAttribute('inert', '');
    const bg = div('position:absolute;background:var(--app-bg)');
    const view = div('position:absolute;inset:0;overflow:hidden');
    view.style.paddingBottom = pad;
    // Room for what sits above the screen in the scroller (the sync line).
    const top = div('');
    top.style.height = `${gap}px`;
    view.append(top, node);
    layer.append(bg, view);
    return { layer, bg, view, scroll };
  };
  const mount = (s: Still, holder: HTMLElement, g: ReturnType<typeof geo>, before?: Node | null) => {
    fitBg(s.bg, g);
    const l = s.layer.style;
    l.transform = '';
    l.opacity = '';
    l.visibility = '';
    l.removeProperty('content-visibility');
    if (M.current.parked === s) M.current.parked = null;
    // One waiting in this holder already has its layout; moving it would throw that away.
    if (s.layer.parentNode !== holder) holder.insertBefore(s.layer, before ?? null);
    // Only an attached box can be scrolled.
    s.view.scrollTop = s.scroll;
  };
  // The still a swipe back would uncover waits in the page, hidden, rather
  // than off it: it keeps its layout, so the swipe's first frame doesn't have
  // to lay the whole screen out again. One at a time; the rest are detached.
  const park = (s: Still) => {
    const m = M.current;
    if (m.parked && m.parked !== s) m.parked.layer.remove();
    m.parked = s;
    s.layer.style.visibility = 'hidden';
    s.layer.style.setProperty('content-visibility', 'hidden');
  };
  // A still that can't be gone back to any more.
  const drop = (s: Still) => {
    s.layer.remove();
    s.view.replaceChildren();
    if (M.current.parked === s) M.current.parked = null;
  };
  const dimmer = () => (M.current.dim ??= div('position:absolute;inset:0;background:#000;pointer-events:none;opacity:0;will-change:opacity'));

  const place = (r: Run, x: number) => {
    r.x = x;
    const s = isRTL() ? -1 : 1;
    const c = Math.min(Math.max(x, 0), r.width);
    // Always a transform while moving, even at 0, so the layers keep their own
    // compositing layer rather than being re-rastered as one comes and goes.
    // end() takes the pane's off; the stills leave the page.
    r.top.style.transform = `translate3d(${s * c}px,0,0)`;
    r.under.style.transform = `translate3d(${s * underOffset(c, r.width)}px,0,0)`;
    if (r.also) r.also.style.transform = r.under.style.transform;
    const d = M.current.dim;
    if (d) d.style.opacity = String(dimAt(c, r.width));
  };

  // Ends whatever is moving, at once, and puts everything back at rest.
  // Returns where its spring was and how fast it was going, if it had one.
  const end = () => {
    const r = M.current.run;
    if (!r) return null;
    M.current.run = null;
    const sv = stopSpring(NAV);
    r.cleanup();
    M.current.dim?.remove();
    const pane = latest.current.pane.current;
    if (pane) pane.style.transform = '';
    showPaneBg(false);
    return sv;
  };

  const spring = (r: Run, from: number, to: number, velocity: number) => {
    animateSpring(NAV, {
      from,
      to,
      velocity,
      spring: 'sheet',
      onUpdate: (x) => place(r, x),
      // Going off the edge, it's gone once within a couple of px, at any speed.
      ...(to > 0 ? { restDelta: 2, restSpeed: Infinity } : {}),
    }).then((done) => {
      if (!done || M.current.run !== r) return;
      end();
    });
  };

  // Less motion: the old screen fades off the new one instead of sliding.
  const fade = (s: Still, g: ReturnType<typeof geo>, keep: boolean) => {
    const holder = latest.current.above.current!;
    mount(s, holder, g);
    const a = typeof s.layer.animate === 'function' ? s.layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' }) : null;
    const r: Run = {
      kind: 'fade',
      top: s.layer,
      under: s.layer,
      x: 0,
      width: g.width,
      cleanup: () => {
        a?.cancel();
        if (keep) park(s);
        else drop(s);
      },
    };
    M.current.run = r;
    if (a) a.onfinish = () => M.current.run === r && end();
    else end();
  };

  const setScroll = (y: number) => {
    const sc = latest.current.scroller.current;
    M.current.scroll = y;
    if (!sc) return;
    const was = sc.scrollTop;
    sc.scrollTop = y;
    // Tells the tab bar this jump wasn't someone scrolling (it would fold).
    if (sc.scrollTop !== was) sc.dataset.navScroll = '';
  };

  useLayoutEffect(() => {
    const m = M.current;
    const { screen, history, stage, pane, below, above, scroller } = latest.current;
    const prev = m.prev;
    m.prev = { screen, history };
    const leaving = m.leaving;
    m.leaving = null;
    const handoff = m.handoff;
    m.handoff = null;
    const sc = scroller.current;
    const kind = navKind(prev.history, prev.screen, history, screen);
    const was = m.run;
    const pad = m.pad;
    m.pad = sc?.style.paddingBottom ?? '';

    // A reverse of what's moving (Back mid-push, a swipe let go, or the same
    // row tapped again mid-pop) carries on from where the moving screen is,
    // at the speed it was going. Anything else starts afresh.
    const from = kind === 'pop' && was && (was.kind === 'push' || was.kind === 'swipe') ? was.x : null;
    const fromPop = kind === 'push' && was?.kind === 'pop' ? was.x : null;
    const sv = end();

    // A pop goes back to where that screen was scrolled; anything else starts at the top.
    const gone = kind === 'pop' ? prev.history[history.length] : null;
    const kept = gone ? m.stills.get(gone) : undefined;
    if (gone) m.stills.delete(gone);
    // The still a let-go swipe uncovered, kept a moment to fade into the live screen.
    let stale: Still | undefined;

    const ready = stage.current && pane.current && below.current && above.current && sc && m.live && leaving;
    if (kind === 'push' && ready) {
      const g = geo();
      const slide = !reducedMotion();
      // The new screen arrives whole, not fading in from nothing as it slides (theme.css).
      if (slide) m.live!.dataset.navSlid = '';
      const s = still(leaving, m.scroll, m.live!.offsetTop, pad);
      m.stills.set(history[history.length - 1], s);
      setScroll(0);
      if (!slide) fade(s, g, true);
      else {
        mount(s, below.current!, g);
        below.current!.appendChild(dimmer());
        showPaneBg(true, g);
        const x0 = fromPop ?? g.width;
        const v0 = fromPop !== null ? sv?.v ?? 0 : 0;
        const live = m.live!;
        let wait = 0;
        let seen: MutationObserver | null = null;
        const r: Run = {
          kind: 'push',
          top: pane.current!,
          under: s.layer,
          x: x0,
          width: g.width,
          cleanup: () => {
            seen?.disconnect();
            clearTimeout(wait);
            park(s);
          },
        };
        m.run = r;
        place(r, x0);
        if (live.firstElementChild || typeof MutationObserver !== 'function') spring(r, x0, 0, v0);
        else {
          // A lazy screen's first visit renders nothing for a frame or two:
          // hold it off the edge until it has something, rather than slide an
          // empty page in.
          const start = () => {
            seen?.disconnect();
            clearTimeout(wait);
            if (m.run === r) spring(r, x0, 0, v0);
          };
          seen = new MutationObserver(start);
          seen.observe(live, { childList: true });
          wait = window.setTimeout(start, 150);
        }
      }
    } else if (kind === 'pop' && ready) {
      const g = geo();
      const slide = !(reducedMotion() && from === null);
      if (slide) m.live!.dataset.navSlid = '';
      const s = still(leaving, m.scroll, m.live!.offsetTop, pad);
      setScroll(kept?.scroll ?? 0);
      if (!slide) fade(s, g, false);
      else {
        mount(s, above.current!, g);
        const dim = dimmer();
        above.current!.insertBefore(dim, s.layer);
        // What a swipe showed underneath is the screen as it was left, which
        // may be out of date by now (a to-do ticked off since): it fades into
        // the live screen as the slide finishes, rather than snapping to it.
        let a: Animation | null = null;
        if (handoff && kept) {
          stale = kept;
          mount(kept, above.current!, g, dim);
          if (typeof kept.layer.animate === 'function') a = kept.layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: 'ease-out', fill: 'forwards' });
        }
        showPaneBg(true, g);
        const r: Run = {
          kind: 'pop',
          top: s.layer,
          under: pane.current!,
          also: stale?.layer,
          x: from ?? 0,
          width: g.width,
          cleanup: () => {
            drop(s);
            a?.cancel();
            if (stale) drop(stale);
          },
        };
        m.run = r;
        place(r, r.x);
        spring(r, r.x, g.width, handoff?.v ?? (from !== null ? sv?.v ?? 0 : 0));
      }
    } else if (kind !== 'none') {
      // A tab, signing in or out: no slide.
      setScroll(kept?.scroll ?? 0);
    }
    if (kept && kept !== stale) drop(kept);
    // Stills whose entries have left the stack can't be gone back to; nor,
    // to bound the memory they hold, can those more than a few levels down
    // (Back still slides there, with the live screen).
    for (const [e, s] of m.stills) {
      const i = history.indexOf(e);
      if (i < 0 || i < history.length - KEEP_STILLS) {
        drop(s);
        m.stills.delete(e);
      }
    }
  }, [o.screen]); // eslint-disable-line react-hooks/exhaustive-deps

  // The live screen's scroll position, and a stop to everything on the way out.
  useEffect(() => {
    const sc = o.scroller.current;
    const m = M.current;
    m.pad = sc?.style.paddingBottom ?? '';
    if (!sc) return;
    const onScroll = () => {
      m.scroll = sc.scrollTop;
      // The tab bar, if there is one, has seen the flag by now; with none
      // (a screen without tabs) it mustn't linger and swallow a real scroll later.
      if (sc.dataset.navScroll !== undefined) requestAnimationFrame(() => delete sc.dataset.navScroll);
    };
    sc.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      sc.removeEventListener('scroll', onScroll);
      end();
    };
  }, [o.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The swipe back, listened for only on a pushed screen, so elsewhere a
  // scroll never waits on these (non-passive) listeners.
  const pushed = o.history.length > 0 && !ROOTS.includes(o.screen);
  useEffect(() => {
    const st = o.stage.current;
    if (!st || !pushed) return;
    // The finger being followed (by its id, so a second one can't take over),
    // and how much the app is zoomed (Text size): the finger moves in
    // on-screen px, the screen in the app's own.
    let start: { x: number; y: number; id: number; from: EventTarget | null; scale: number } | null = null;
    let run: Run | null = null;
    const speed = velocityTracker();
    const find = (l: TouchList) => {
      for (let i = 0; i < l.length; i++) if (l[i].identifier === start?.id) return l[i];
      return null;
    };

    const down = (e: TouchEvent) => {
      // Another finger landing mid-drag: keep following the first.
      if (start && find(e.touches)) return;
      // A drag whose end never reached the stage (it landed on a node since
      // taken away): don't leave the screen half off.
      if (run && M.current.run === run) spring(run, run.x, 0, 0);
      run = null;
      start = null;
      // The last few px of a push are as good as done.
      const cur = M.current.run;
      if (cur?.kind === 'push' && cur.x < 4) end();
      if (M.current.run || e.touches.length !== 1 || !latest.current.canSwipe()) return;
      const t = e.touches[0];
      const r = st.getBoundingClientRect();
      const fromEdge = isRTL() ? r.right - t.clientX : t.clientX - r.left;
      if (fromEdge < 0 || fromEdge > EDGE || ownsDrag(e.target, st, 'x')) return;
      const h = latest.current.history;
      if (!M.current.stills.has(h[h.length - 1])) return;
      start = { x: t.clientX, y: t.clientY, id: t.identifier, from: e.target, scale: r.width / st.offsetWidth || 1 };
    };
    const move = (e: TouchEvent) => {
      if (!start) return;
      const t = find(e.touches);
      if (!t) return;
      // Something else (Android's Back, say) took over mid-drag.
      if (run && M.current.run !== run) {
        start = null;
        run = null;
        return;
      }
      const s = isRTL() ? -1 : 1;
      const dx = (t.clientX - start.x) * s;
      if (!run) {
        const axis = gestureAxis(dx, t.clientY - start.y);
        if (!axis) return;
        const { pane, below, history } = latest.current;
        const kept = M.current.stills.get(history[history.length - 1]);
        if (axis !== 'x' || dx <= 0 || !kept || !pane.current || !below.current || M.current.run || scrollsBack(start.from, st, s < 0)) {
          start = null;
          return;
        }
        const g = geo();
        mount(kept, below.current, g);
        below.current.appendChild(dimmer());
        showPaneBg(true, g);
        run = { kind: 'swipe', top: pane.current, under: kept.layer, x: 0, width: g.width, cleanup: () => park(kept) };
        M.current.run = run;
        speed.reset();
      }
      if (e.cancelable) e.preventDefault();
      const x = Math.min(Math.max(dx / start.scale, 0), run.width);
      place(run, x);
      speed.add(x, e.timeStamp);
    };
    const up = (e: TouchEvent) => {
      if (!start || !find(e.changedTouches)) return;
      start = null;
      const r = run;
      run = null;
      if (!r || M.current.run !== r) return;
      const v = e.type === 'touchcancel' ? 0 : speed.get(e.timeStamp);
      if (e.type !== 'touchcancel' && shouldCommitSwipe(r.x, r.width, v)) {
        latest.current.haptic();
        // back() moves the stack and the data as any Back does; the pop that
        // follows picks the slide up from here, at this speed.
        M.current.handoff = { x: r.x, v };
        latest.current.back();
        // Should Back not have changed the screen after all, don't leave it half off.
        requestAnimationFrame(() => {
          M.current.handoff = null;
          if (M.current.run === r) spring(r, r.x, 0, 0);
        });
        return;
      }
      spring(r, r.x, 0, v);
    };

    st.addEventListener('touchstart', down, { passive: true });
    // Not passive: once it's a swipe, the screen mustn't scroll as well.
    st.addEventListener('touchmove', move, { passive: false });
    st.addEventListener('touchend', up, { passive: true });
    st.addEventListener('touchcancel', up, { passive: true });
    return () => {
      st.removeEventListener('touchstart', down);
      st.removeEventListener('touchmove', move);
      st.removeEventListener('touchend', up);
      st.removeEventListener('touchcancel', up);
    };
  }, [o.key, pushed]); // eslint-disable-line react-hooks/exhaustive-deps

  return screenRef;
}
