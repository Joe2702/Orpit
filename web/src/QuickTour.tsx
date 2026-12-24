import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { api } from './api';
import { RisingWords, reducedMotion } from './Motion';
import { Flight, around, at, besideX, stretched, wholeScreen, type Spot } from './lib/spotlight';
import { tourHad, tourStops, type TourStop } from './lib/quickTour';
import { tipsBack } from './lib/nav';
import { enabled } from './lib/modules';
import { t } from './i18n';
import { Pressable } from './ui';
import './quickTour.css';

// The quick tour, inside the app itself: the page dims but for one patch of
// light, which lands on the +, then slides along the tabs. The app goes with
// it, so each tab's real page is behind its line and the bar's own bubble
// travels inside the light. A tap anywhere is the next stop; the last one
// opens the light up over Today.
//
// Drawn in the page over the page's own bar, so it's the same on every phone:
// where Apple draws the bar (lib/nativeBar), that one steps aside for it.

const FLY = { stiffness: 330, damping: 31, mass: 1 }; // the bar's bubble (TabLens), so the two move as one
const FIT = { stiffness: 300, damping: 24, mass: 1 };
const IRIS = { stiffness: 130, damping: 23, mass: 1 }; // no bounce: it closes in and stops
/** How far the light reaches past what it's on. */
const HALO = 4;
const STEM = 28;

export function QuickTour({ onDone }: { onDone: () => void }) {
  const { state, applyState, go, haptic } = useStore();
  const [stops] = useState(() => tourStops(!!state && enabled(state, 'finances')));
  const [i, setI] = useState(0);
  const [was, setWas] = useState<{ line: string; left: string; bottom: string } | null>(null);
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
    const { x, y, w, h, open } = flight.is;
    const s = stretched({ x: x.x, y: y.x, w: w.x + open.x, h: h.x + open.x, r: Infinity }, x.v, y.v);
    dim.current.style.clipPath = around({ ...s, r: Math.min(s.w, s.h) / 2 }, el.clientWidth, el.clientHeight);
    ring.current.style.transform = `translate(${s.x - s.w / 2}px, ${s.y - s.h / 2}px)`;
    ring.current.style.width = `${s.w}px`;
    ring.current.style.height = `${s.h}px`;
    ring.current.style.opacity = String(Math.max(0, 1 - open.x / 140));
  };
  const [flight] = useState(() => new Flight({ x: at(0, FLY), y: at(0, FLY), w: at(0, FIT), h: at(0, FIT), open: at(0, IRIS) }, () => draw()));

  /** Where a stop is, in this layer's own px. The text size zooms the app (lib/textScale), so it's measured against the layer. */
  const spotOf = (which: TourStop['at']): Spot | null => {
    const el = root.current;
    const target = el?.parentElement?.querySelector(`[data-tour="${which}"]`);
    if (!el || !target) return null;
    const o = el.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    const k = o.width ? el.clientWidth / o.width : 1;
    const h = b.height * k + HALO * 2;
    return { x: (b.left + b.width / 2 - o.left) * k, y: (b.top + b.height / 2 - o.top) * k, w: Math.max(h, b.width * k), h, r: h / 2 };
  };

  // Aim at the stop: the light flies there, and the words are already waiting.
  const begun = useRef(false);
  const aim = () => {
    const s = spotOf(stop.at);
    const el = root.current;
    if (!s || !el) return;
    if (!begun.current) {
      begun.current = true;
      // The whole page is lit to begin with, and the light closes in.
      Object.assign(flight.is, { x: at(s.x, FLY), y: at(s.y, FLY), w: at(s.w, FIT), h: at(s.h, FIT), open: at(wholeScreen(s.x, s.y, el.clientWidth, el.clientHeight), IRIS) });
      draw();
      flight.to({ open: 0 });
    } else flight.to({ x: s.x, y: s.y, w: s.w, h: s.h });
    const above = el.clientHeight - (s.y - s.h / 2);
    if (words.current) {
      words.current.style.left = `${besideX(s.x, words.current.offsetWidth, el.clientWidth, 24)}px`;
      words.current.style.bottom = `${above + STEM + 16}px`;
    }
    if (haze.current) {
      haze.current.style.bottom = `${above}px`;
      haze.current.style.height = `${STEM + (words.current?.offsetHeight ?? 0) + 120}px`;
    }
    if (mark.current) {
      mark.current.style.left = `${s.x}px`;
      mark.current.style.bottom = `${above - s.h}px`;
      mark.current.style.height = `${s.h}px`;
      mark.current.style.setProperty('--w', `${s.w}px`);
    }
  };
  const aimRef = useRef(aim);
  aimRef.current = aim;
  useLayoutEffect(() => {
    if (!leaving) aimRef.current();
  }, [i, leaving]);
  // The bar unfolding, the phone turning, a font arriving: follow what moved.
  useEffect(() => {
    const el = root.current;
    const target = el?.parentElement?.querySelector(`[data-tour="${stop.at}"]`);
    if (!el || leaving) return;
    const ro = new ResizeObserver(() => aimRef.current());
    ro.observe(el);
    if (target) ro.observe(target);
    if (words.current) ro.observe(words.current);
    return () => ro.disconnect();
  }, [stop.at, leaving]);
  useEffect(() => () => flight.stop(), [flight]);

  // ---- Moving on ----
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const finish = () => {
    if (leaving || !state) return;
    haptic([10, 50, 14]);
    setLeaving(true);
    if (stop.tab !== 'home') go('home');
    const el = root.current;
    const { x, y } = flight.is;
    if (el) flight.to({ open: wholeScreen(x.x, y.x, el.clientWidth, el.clientHeight) });
    tourHad.by = state.profile.email;
    // Seen, on the account: a local edit, not the server's answer (store.tsx, applyState).
    applyState({ ...state, profile: { ...state.profile, tourPhone: true } }, false);
    api.updateMe({ tourPhone: true }).catch(() => {});
    timer.current = window.setTimeout(onDone, reducedMotion() ? 0 : 560);
  };
  const goTo = (n: number) => {
    if (leaving) return;
    haptic(8);
    const el = words.current;
    const line = el?.firstElementChild as HTMLElement | null | undefined;
    // The line leaves from where it stood, above the dots that stay.
    if (el && line) setWas({ line: stop.line, left: el.style.left, bottom: `${parseFloat(el.style.bottom) + el.offsetHeight - line.offsetHeight}px` });
    setI(n);
    if (stops[n].tab !== stop.tab) go(stops[n].tab);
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
    <div ref={root} className="tour" data-leaving={leaving || undefined} role="dialog" aria-modal aria-label={t('Quick tour')}>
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
        <div key={`o${i}`} aria-hidden className="tour-words tour-words-out" style={{ left: was.left, bottom: was.bottom }}>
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
