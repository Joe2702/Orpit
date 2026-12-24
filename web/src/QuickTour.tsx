import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore, type Screen } from './store';
import { api } from './api';
import { RisingWords, reducedMotion } from './Motion';
import { Flight, around, at, besideX, stretched, whenShifted, wholeScreen, type Spot } from './lib/spotlight';
import { tourHad, tourStops } from './lib/quickTour';
import { tipsOn } from './lib/pageTips';
import { hadKey, tipEl, tipsHad } from './lib/tipRules';
import { tipsBack } from './lib/nav';
import { enabled } from './lib/modules';
import { t } from './i18n';
import { Pressable } from './ui';
import './quickTour.css';

// The quick tours, inside the app itself: the page dims but for one patch of
// light, which lands on something and says in a line what it's for. A tap
// anywhere is the next one; the last opens the light up over the page again.
//
// QuickTour is the first: along the tabs, with the app going with it, so each
// tab's real page is behind its line and the bar's own bubble travels inside
// the light. PageTips is each page's own, the first time it's opened: the page
// moves under the light to bring each thing to it, and goes back at the end.
//
// Drawn in the page over the page's own bar, so it's the same on every phone:
// where Apple draws the bar (lib/nativeBar), that one steps aside for it.

const FLY = { stiffness: 330, damping: 31, mass: 1 }; // the bar's bubble (TabLens), so the two move as one
const FIT = { stiffness: 300, damping: 24, mass: 1 };
const IRIS = { stiffness: 130, damping: 23, mass: 1 }; // no bounce: it closes in and stops
/** The page under the light: it gets there with it, and without a bounce. */
const PAGE = { stiffness: 190, damping: 27, mass: 1 };
/** How far the light reaches past what it's on: a button on the bar, and something on a page. */
const HALO = 4;
const ROOM = 6;
const STEM = 28;
/** From the light to the nearest word. */
const REACH = STEM + 16;
/** The most of the screen's height the light takes up, on a tall card. */
const TALLEST = 0.46;

interface Stop {
  at: string;
  line: string;
}

interface LightTourProps {
  label: string;
  stops: Stop[];
  /** Where a stop's thing is, given the app's layer. */
  find: (at: string, app: HTMLElement) => HTMLElement | null;
  /** The page they're on, when it has to move to show them. Without one, they're buttons on the bar. */
  page?: React.RefObject<HTMLDivElement | null>;
  onStop?: (from: number, to: number) => void;
  /** They're through with it, or skipped: remember that. */
  onLeave: (last: number) => void;
  onDone: () => void;
}

function LightTour({ label, stops, find, page, onStop, onLeave, onDone }: LightTourProps) {
  const { haptic } = useStore();
  const [i, setI] = useState(0);
  const [was, setWas] = useState<{ line: string; left: string; top: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const stop = stops[i];
  const last = i === stops.length - 1;

  const root = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const haze = useRef<HTMLDivElement>(null);

  const draw = () => {
    const el = root.current;
    if (!el || !dim.current || !ring.current) return;
    const { x, y, w, h, r, open, scroll } = flight.is;
    // A button-sized light is drawn out by its speed; a card's stays a card.
    const soft = Math.min(1, 90 / Math.max(w.x, h.x, 1));
    const s = stretched({ x: x.x, y: y.x, w: w.x + open.x, h: h.x + open.x, r: r.x + open.x }, x.v * soft, y.v * soft);
    const round = Math.min(page ? s.r : Infinity, s.w / 2, s.h / 2);
    dim.current.style.clipPath = around({ ...s, r: round }, el.clientWidth, el.clientHeight);
    ring.current.style.transform = `translate(${s.x - s.w / 2}px, ${s.y - s.h / 2}px)`;
    ring.current.style.width = `${s.w}px`;
    ring.current.style.height = `${s.h}px`;
    ring.current.style.borderRadius = `${round}px`;
    ring.current.style.opacity = String(Math.max(0, 1 - open.x / 140));
    const sc = page?.current;
    if (sc && Math.abs(sc.scrollTop - scroll.x) > 0.4) {
      sc.dataset.navScroll = ''; // not someone reading on, so the bar doesn't fold (App.tsx)
      sc.scrollTop = scroll.x;
    }
  };
  const [flight] = useState(() => new Flight({ x: at(0, FLY), y: at(0, FLY), w: at(0, FIT), h: at(0, FIT), r: at(0, FIT), open: at(0, IRIS), scroll: at(0, PAGE) }, () => draw()));

  const target = () => {
    const app = root.current?.parentElement;
    return app ? find(stop.at, app) : null;
  };

  // Aim at the stop: the light flies there, and the words are already waiting.
  // Everything is in this layer's own px: the text size zooms the app
  // (lib/textScale), so what's measured is measured against the layer.
  const begun = useRef(false);
  const from = useRef(0);
  const aim = () => {
    const el = root.current;
    const on = target();
    if (!el || !on) return;
    const [W, H] = [el.clientWidth, el.clientHeight];
    const o = el.getBoundingClientRect();
    const k = o.width ? W / o.width : 1;
    const b = on.getBoundingClientRect();
    const tall = words.current?.offsetHeight ?? 0;
    const sc = page?.current;
    if (!begun.current && sc) {
      from.current = sc.scrollTop;
      flight.is.scroll = at(sc.scrollTop, PAGE);
    }

    let s: Spot;
    let scroll = flight.is.scroll.to;
    // The words go under the light where there's room, else over it.
    let under = false;
    if (sc) {
      const l = Math.max(ROOM, (b.left - o.left) * k - ROOM);
      const r = Math.min(W - ROOM, (b.right - o.left) * k + ROOM);
      // Between the phone's own bar and the tabs, less what the words take.
      const bar = el.parentElement?.querySelector('[data-tour="plus"]')?.getBoundingClientRect();
      const floor = (bar?.height ? (bar.top - o.top) * k : H) - 20;
      const top = parseFloat(getComputedStyle(sc).paddingTop) + 12;
      const room = floor - top - REACH - tall;
      const whole = b.height * k + ROOM * 2;
      // Too tall to light whole: as many of its rows as fit, none of them cut.
      const within = (most: number) => {
        if (whole <= most) return whole;
        let list: Element = on;
        while (list.children.length === 1) list = list.children[0];
        const rows = [...list.children].map((c) => (c.getBoundingClientRect().bottom - b.top) * k + ROOM * 2).filter((v) => v <= most);
        const fits = Math.max(0, ...rows);
        return fits > most / 2 ? fits : most;
      };
      let h = within(Math.min(H * TALLEST, Math.max(48, room)));
      const y = (b.top - o.top) * k - ROOM + sc.scrollTop; // on the page, whatever it's scrolled to
      if (y - scroll < top || y - scroll + h > top + room) {
        const end = Math.max(0, sc.scrollHeight - sc.clientHeight);
        scroll = Math.round(Math.max(0, Math.min(end, y - top - Math.max(0, room - h) * 0.4)));
      }
      under = floor - (y - scroll + h) >= REACH + tall || y - scroll < REACH + tall + top;
      // At the end of the page it can't come up any further: less of it, then.
      if (under) h = Math.min(h, within(Math.max(48, floor - REACH - tall - (y - scroll))));
      const r0 = parseFloat(getComputedStyle(on).borderTopLeftRadius) || 0;
      s = { x: (l + r) / 2, y: y - scroll + h / 2, w: r - l, h, r: Math.max(14, r0 + ROOM) };
    } else {
      const h = b.height * k + HALO * 2;
      s = { x: (b.left + b.width / 2 - o.left) * k, y: (b.top + b.height / 2 - o.top) * k, w: Math.max(h, b.width * k), h, r: h / 2 };
    }

    if (!begun.current) {
      begun.current = true;
      // The whole page is lit to begin with, and the light closes in.
      Object.assign(flight.is, { x: at(s.x, FLY), y: at(s.y, FLY), w: at(s.w, FIT), h: at(s.h, FIT), r: at(s.r, FIT), open: at(wholeScreen(s.x, s.y, W, H), IRIS) });
      draw();
      flight.to({ open: 0, scroll });
    } else flight.to({ ...s, scroll });

    const [top, bottom] = [s.y - s.h / 2, s.y + s.h / 2];
    el.toggleAttribute('data-under', under);
    if (words.current) {
      words.current.style.left = `${besideX(s.x, words.current.offsetWidth, W, 24)}px`;
      words.current.style.top = `${under ? bottom + REACH : top - REACH - tall}px`;
    }
    if (haze.current) {
      const size = REACH + tall + 104;
      haze.current.style.top = `${under ? bottom : top - size}px`;
      haze.current.style.height = `${size}px`;
    }
    if (mark.current) {
      mark.current.style.left = `${s.x}px`;
      mark.current.style.top = `${top}px`;
      mark.current.style.height = `${s.h}px`;
      const grow = (v: number) => String(sc ? 1 + 22 / v : 1.32);
      for (const [name, v] of [['--w', `${s.w}px`], ['--r', `${s.r}px`], ['--gx', grow(s.w)], ['--gy', grow(s.h)]]) mark.current.style.setProperty(name, v);
    }
  };
  const aimRef = useRef(aim);
  aimRef.current = aim;
  useLayoutEffect(() => {
    if (!leaving) aimRef.current();
  }, [i, leaving]);
  // The bar unfolding, the phone turning, a font or a banner arriving: follow what moved.
  useEffect(() => {
    if (leaving) return;
    const ro = new ResizeObserver(() => aimRef.current());
    for (const el of [root.current, target(), words.current]) if (el) ro.observe(el);
    const place = () => {
      const [el, b] = [root.current, target()?.getBoundingClientRect()];
      const o = el?.getBoundingClientRect();
      return el && b && o?.width ? ((b.left + b.top - o.left - o.top) * el.clientWidth) / o.width + (page?.current?.scrollTop ?? 0) : null;
    };
    const rest = whenShifted(place, () => aimRef.current());
    return () => {
      ro.disconnect();
      rest();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stop.at, leaving]);
  useEffect(() => () => flight.stop(), [flight]);

  // ---- Moving on ----
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const finish = () => {
    if (leaving) return;
    haptic([10, 50, 14]);
    setLeaving(true);
    const el = root.current;
    const { x, y } = flight.is;
    if (el) flight.to({ open: wholeScreen(x.x, y.x, el.clientWidth, el.clientHeight), scroll: from.current });
    onLeave(i);
    // On a slow phone the page may not be back yet, and mustn't go on after.
    const done = () => {
      flight.stop();
      const sc = page?.current;
      if (sc && begun.current && Math.abs(sc.scrollTop - from.current) > 0.4) {
        sc.dataset.navScroll = '';
        sc.scrollTop = from.current;
      }
      onDone();
    };
    timer.current = window.setTimeout(done, reducedMotion() ? 0 : 560);
  };
  const goTo = (n: number) => {
    if (leaving) return;
    haptic(8);
    const el = words.current;
    // The line leaves from where it stood, above the dots that stay.
    if (el) setWas({ line: stop.line, left: el.style.left, top: el.style.top });
    setI(n);
    onStop?.(i, n);
  };
  // A tap meant for the page as the tour arrived isn't one for the tour.
  const born = useRef(performance.now());
  const next = () => {
    if (performance.now() - born.current < 450) return;
    if (last) finish();
    else goTo(i + 1);
  };
  const back = () => (i ? goTo(i - 1) : finish());
  const live = useRef({ next, back, finish });
  live.current = { next, back, finish };
  useEffect(() => {
    tipsBack.current = () => live.current.back();
    const onKey = (e: KeyboardEvent) => {
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'Escape') live.current.finish();
      else if (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) live.current.next();
      else if (e.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) live.current.back();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      tipsBack.current = null;
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div ref={root} className="tour" data-page={page ? '' : undefined} data-leaving={leaving || undefined} role="dialog" aria-modal aria-label={label}>
      <div ref={dim} className="tour-dim" />
      <div ref={haze} className="tour-haze" />
      <div ref={ring} aria-hidden className="tour-ring" />
      {/* The whole screen is the button. */}
      <Pressable autoFocus onClick={next} aria-label={last ? t('Done') : t('Next')} className="tour-tap" />
      {/* The line up to the words, and a ripple that says "here". */}
      <div key={`m${i}`} ref={mark} aria-hidden className="tour-mark" style={{ ['--late' as string]: i ? '.2s' : '.5s' }}>
        <i />
        <b style={{ height: STEM }} />
      </div>
      {was && (
        <div key={`o${i}`} aria-hidden className="tour-words tour-words-out" style={{ left: was.left, top: was.top }}>
          <div className="display tour-line">{t(was.line)}</div>
        </div>
      )}
      <div key={`w${i}`} ref={words} className="tour-words" style={{ ['--late' as string]: i ? '0s' : '.4s' }}>
        <div aria-hidden className="display tour-line">
          <RisingWords text={t(stop.line)} delay={i ? 0.14 : 0.42} step={0.05} />
        </div>
        <div className="tour-foot">
          <span aria-hidden className="tour-dots">
            {stops.map((s, n) => (
              <i key={s.at} data-on={n === i || undefined} />
            ))}
          </span>
          {/* The way out is offered once: from the next stop on, it's only a few taps away. */}
          {i === 0 && (
            <>
              <span aria-hidden className="tour-hint">{t('Tap anywhere')}</span>
              <Pressable onClick={finish} className="tour-skip">
                <span>{t('Skip')}</span>
              </Pressable>
            </>
          )}
        </div>
      </div>
      <div role="status" aria-live="polite" className="tour-said">
        {t(stop.line)}
      </div>
    </div>
  );
}

/** Once, on Today: from the + along the tabs. */
export function QuickTour({ onDone }: { onDone: () => void }) {
  const { state, applyState, go } = useStore();
  const [stops] = useState(() => tourStops(!!state && enabled(state, 'finances')));
  return (
    <LightTour
      label={t('Quick tour')}
      stops={stops}
      find={(which, app) => app.querySelector<HTMLElement>(`[data-tour="${which}"]`)}
      onStop={(from, to) => stops[to].tab !== stops[from].tab && go(stops[to].tab)}
      onLeave={(last) => {
        if (stops[last].tab !== 'home') go('home');
        if (!state) return;
        tourHad.by = state.profile.email;
        // Seen, on the account: a local edit, not the server's answer (store.tsx, applyState).
        applyState({ ...state, profile: { ...state.profile, tourPhone: true } }, false);
        api.updateMe({ tourPhone: true }).catch(() => {});
      }}
      onDone={onDone}
    />
  );
}

/** A page's own, the first time it's opened (lib/pageTips). */
export function PageTips({ screen, page, onDone }: { screen: Screen; page: React.RefObject<HTMLDivElement | null>; onDone: () => void }) {
  const { state, applyState } = useStore();
  const [stops] = useState(() => tipsOn(screen, page.current));
  // What it was going to point at went as it opened: next time, then.
  useEffect(() => {
    if (!stops.length) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!stops.length) return null;
  return (
    <LightTour
      label={t('Page tips')}
      stops={stops}
      find={(which) => (page.current ? tipEl(page.current, which) : null)}
      page={page}
      onLeave={() => {
        if (!state) return;
        const { email, tipsSeen = [] } = state.profile;
        tipsHad.add(hadKey(email, screen));
        applyState({ ...state, profile: { ...state.profile, tipsSeen: [...tipsSeen, screen] } }, false);
        api.updateMe({ tipsSeen: [screen] }).catch(() => {});
      }}
      onDone={onDone}
    />
  );
}
