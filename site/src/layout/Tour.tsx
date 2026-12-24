import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Flight, around, at, wholeScreen, type Spot } from '@core/lib/spotlight';
import { reducedMotion } from '@core/Motion';
import { useStore } from '../store';
import { api } from '../api';
import { t, tk, isRTL } from '../i18n';
import { Kbd, useFocusTrap } from '../ui/kit';
import { MOD } from './nav';
import '../styles/tour.css';

// The quick tour on a computer: a second cursor, in the person's own colour,
// flies to each thing, clicks it, and carries one line and its shortcut with
// it, while the light follows. A click anywhere is the next stop.
//
// The phone has its own (web/src/QuickTour.tsx), made for a thumb and a tab
// bar; the two share only the light (web/src/lib/spotlight.ts).

interface Stop {
  /** What it's about: the element with this `data-tour`. */
  at: 'new' | 'search' | 'nav' | 'numbers' | 'account';
  line: string;
  keys?: string[];
}
const STOPS: Stop[] = [
  { at: 'new', line: tk('Add anything from here'), keys: ['N'] },
  { at: 'search', line: tk('Find anything, jump anywhere'), keys: [MOD, 'K'] },
  { at: 'nav', line: tk('Everything you track has a page') },
  { at: 'numbers', line: tk('Click a number to see what’s behind it') },
  { at: 'account', line: tk('Settings, themes and shortcuts'), keys: ['?'] },
];

const find = (which: Stop['at']) => document.querySelector<HTMLElement>(`[data-tour="${which}"]`);
const visible = (which: Stop['at']) => !!find(which)?.getClientRects().length;

const LIGHT = { stiffness: 210, damping: 27, mass: 1 };
const IRIS = { stiffness: 120, damping: 22, mass: 1 };
// Quicker across than down, so the cursor's way there is a curve, as a hand's is.
const ACROSS = { stiffness: 150, damping: 21, mass: 1 };
const DOWN = { stiffness: 82, damping: 17, mass: 1 };
/** Along the sections, slow enough to read them as it passes. */
const SWEEP = { stiffness: 15, damping: 8, mass: 1 };
const TRAIL = { stiffness: 170, damping: 20, mass: 1 };
const EDGE = 12;

export function Tour({ onDone }: { onDone: () => void }) {
  const { state, replace } = useStore();
  const [stops] = useState(() => STOPS.filter((s) => visible(s.at)));
  const [i, setI] = useState(0);
  /** The last stop the cursor has reached and clicked. */
  const [hit, setHit] = useState(-1);
  const [leaving, setLeaving] = useState(false);
  const stop = stops[i];
  const last = i === stops.length - 1;

  const root = useRef<HTMLDivElement>(null);
  const dim = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  useFocusTrap(root);

  // ---- Drawing ----
  /** The sections the cursor passes over, and the click it's on its way to. */
  const links = useRef<{ el: HTMLElement; from: number; to: number }[]>([]);
  const pending = useRef<{ n: number; x: number; y: number; sweep?: number } | null>(null);
  const draw = () => {
    const el = root.current;
    if (!el || !dim.current || !ring.current || !cursor.current || !tag.current) return;
    const { x, y, w, h, r, open, cx, cy, lx } = flight.is;
    const s: Spot = { x: x.x, y: y.x, w: w.x + open.x, h: h.x + open.x, r: r.x + open.x };
    dim.current.style.clipPath = around(s, el.clientWidth, el.clientHeight);
    Object.assign(ring.current.style, {
      transform: `translate(${s.x - s.w / 2}px, ${s.y - s.h / 2}px)`,
      width: `${s.w}px`,
      height: `${s.h}px`,
      borderRadius: `${Math.min(s.r, s.w / 2, s.h / 2)}px`,
      opacity: String(Math.max(0, 1 - open.x / 160)),
    });
    // It leans into the way it's going.
    const lean = Math.max(-16, Math.min(16, cx.v / 70));
    cursor.current.style.transform = `translate(${cx.x}px, ${cy.x}px) rotate(${lean}deg)`;
    tag.current.style.transform = `translate(${cx.x + lx.x}px, ${cy.x + 28}px)`;
    for (const l of links.current) l.el.toggleAttribute('data-lit', cx.x >= l.from && cx.x < l.to);
    const p = pending.current;
    if (p && Math.hypot(cx.x - p.x, cy.x - p.y) < 3 && Math.hypot(cx.v, cy.v) < 90) {
      pending.current = null;
      setHit(p.n);
      if (p.sweep != null) {
        cx.spring = SWEEP;
        flight.to({ cx: p.sweep });
      }
    }
  };
  const [flight] = useState(
    () => new Flight({ x: at(0, LIGHT), y: at(0, LIGHT), w: at(0, LIGHT), h: at(0, LIGHT), r: at(0, LIGHT), open: at(0, IRIS), cx: at(0, ACROSS), cy: at(0, DOWN), lx: at(0, TRAIL) }, () => draw())
  );

  // ---- Aiming ----
  const begun = useRef(false);
  const aim = (fresh: boolean) => {
    const el = root.current;
    const target = find(stop.at);
    if (!el || !target || !tag.current || !line.current) return;
    const o = el.getBoundingClientRect();
    const [W, H] = [el.clientWidth, el.clientHeight];
    // In a short window, bring it up clear of the pill; the bar stays put.
    if (fresh) window.scrollTo({ top: stop.at === 'numbers' ? Math.max(0, target.getBoundingClientRect().bottom + window.scrollY - (H - 104)) : 0 });
    const box = (n: Element) => {
      const b = n.getBoundingClientRect();
      return { l: b.left - o.left, t: b.top - o.top, w: b.width, h: b.height };
    };
    const b = box(target);
    // The sections are as tall as the bar itself: the light stays inside it.
    const h = stop.at === 'nav' ? 40 : b.h + 12;
    const spot: Spot = { x: b.l + b.w / 2, y: b.t + b.h / 2, w: b.w + 12, h, r: Math.max(10, (parseFloat(getComputedStyle(target).borderTopLeftRadius) || 0) + 6) };

    // Where the cursor clicks: on the thing itself, or the first of several.
    const parts = [...target.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getClientRects().length > 0);
    const one = stop.at === 'nav' || stop.at === 'numbers' ? box(parts[0] ?? target) : b;
    // By the lower edge, so its word or picture stays readable.
    const to = { x: one.l + one.w * 0.6, y: one.t + one.h * (stop.at === 'numbers' ? 0.6 : stop.at === 'nav' ? 0.68 : 0.82) };
    const end = stop.at === 'nav' && parts.length > 1 ? box(parts[parts.length - 1]) : null;
    const sweep = end ? end.l + end.w * 0.6 : undefined;

    const width = line.current.offsetWidth;
    tag.current.style.width = `${width}px`;
    // The line trails behind the cursor, on whichever side there's room.
    const rest = sweep ?? to.x;
    const lx = Math.max(EDGE - Math.min(rest, to.x), Math.min(W - EDGE - width - Math.max(rest, to.x), isRTL() ? 16 - width : 16));

    if (!begun.current) {
      begun.current = true;
      // The whole page is lit to begin with, and the light closes in as the
      // cursor sets off from the middle of it.
      Object.assign(flight.is, { x: at(spot.x, LIGHT), y: at(spot.y, LIGHT), w: at(spot.w, LIGHT), h: at(spot.h, LIGHT), r: at(spot.r, LIGHT), open: at(wholeScreen(spot.x, spot.y, W, H), IRIS), cx: at(W / 2, ACROSS), cy: at(H * 0.62, DOWN), lx: at(lx, TRAIL) });
      draw();
    }
    const settled = !fresh && !pending.current;
    if (fresh) {
      for (const l of links.current) l.el.removeAttribute('data-lit');
      links.current = [];
      flight.is.cx.spring = ACROSS;
    }
    if (stop.at === 'nav')
      links.current = parts.map((p) => {
        const q = box(p);
        return { el: p, from: q.l, to: q.l + q.w };
      });
    if (!settled) pending.current = { n: i, ...to, sweep };
    flight.to({ ...spot, open: 0, lx, cx: settled ? rest : to.x, cy: to.y });
  };
  const aimRef = useRef(aim);
  aimRef.current = aim;
  useLayoutEffect(() => {
    if (!leaving) aimRef.current(true);
  }, [i, leaving]);
  // The window resized, a font arrived, a number came in: follow what moved.
  useEffect(() => {
    if (leaving) return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) first = false;
      else aimRef.current(false);
    });
    for (const el of [root.current, find(stop.at), line.current]) if (el) ro.observe(el);
    return () => ro.disconnect();
  }, [stop.at, leaving]);
  useEffect(
    () => () => {
      flight.stop();
      for (const l of links.current) l.el.removeAttribute('data-lit');
    },
    [flight]
  );

  // ---- Moving on ----
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  /** `now`: something else is opening, so there's no goodbye. */
  const finish = (now = false) => {
    if (leaving || !state) return;
    setLeaving(true);
    pending.current = null;
    // Seen, on the account. Quietly: a tour isn't worth an error message.
    replace({ ...state, profile: { ...state.profile, tourDesk: true } });
    api.updateMe({ tourDesk: true }).catch(() => {});
    const el = root.current;
    const { x, y } = flight.is;
    if (el) flight.to({ open: wholeScreen(x.x, y.x, el.clientWidth, el.clientHeight) });
    if (now) onDone();
    else timer.current = window.setTimeout(onDone, reducedMotion() ? 0 : 520);
  };
  // A click meant for the page as the tour arrived isn't one for the tour.
  const born = useRef(performance.now());
  const next = () => {
    if (leaving || performance.now() - born.current < 450) return;
    if (last) finish();
    else setI(i + 1);
  };
  const back = () => {
    if (!leaving && i) setI(i - 1);
  };
  const live = useRef({ next, back, finish });
  live.current = { next, back, finish };
  useEffect(() => {
    const el = root.current;
    // Before the page's own shortcuts see the key (keys.tsx).
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const mod = e.metaKey || e.ctrlKey;
      // One of the shortcuts it's teaching: do that, and make way for it.
      if (mod ? k === 'k' : !e.altKey && (k === 'n' || k === '/' || k === '?')) return live.current.finish(true);
      if (e.key === 'Tab' || mod || e.altKey) return;
      e.stopPropagation();
      if ((k === 'enter' || k === ' ') && (e.target as HTMLElement).closest?.('.tour button')) return;
      const [ahead, behind] = isRTL() ? ['arrowleft', 'arrowright'] : ['arrowright', 'arrowleft'];
      if (k === 'escape') live.current.finish();
      else if (k === 'enter' || k === ' ' || k === ahead) e.repeat || live.current.next();
      else if (k === behind) live.current.back();
      else if (!['arrowup', 'arrowdown', 'pageup', 'pagedown', 'home', 'end'].includes(k)) return;
      e.preventDefault();
    };
    // The page holds still under the light.
    const still = (e: Event) => e.preventDefault();
    window.addEventListener('keydown', onKey, true);
    el?.addEventListener('wheel', still, { passive: false });
    el?.addEventListener('touchmove', still, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      el?.removeEventListener('wheel', still);
      el?.removeEventListener('touchmove', still);
    };
  }, []);

  return createPortal(
    <div ref={root} className="tour" data-leaving={leaving || undefined} role="dialog" aria-modal aria-label={t('Quick tour')} tabIndex={-1} onClick={next}>
      <div ref={dim} className="tour-dim" />
      <div ref={ring} className="tour-ring" />
      <div ref={tag} className="tour-tag" data-on={hit >= 0 || i > 0 || undefined}>
        <div key={i} ref={line} className="tour-line">
          <span>{t(stop.line)}</span>
          {stop.keys && (
            <span className="tour-keys" aria-hidden>
              {stop.keys.map((k) => (
                <Kbd key={k}>{k}</Kbd>
              ))}
            </span>
          )}
        </div>
      </div>
      <div ref={cursor} className="tour-cursor" aria-hidden>
        {hit === i && <i key={`p${hit}`} className="tour-ping" />}
        <svg key={`c${hit}`} data-click={hit === i || undefined} width="28" height="28" viewBox="0 0 24 24">
          <path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.43 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z" />
        </svg>
      </div>
      <div className="tour-pill" onClick={(e) => e.stopPropagation()}>
        <span className="tour-dots" aria-hidden>
          {stops.map((s, n) => (
            <i key={s.at} data-on={n === i || undefined} />
          ))}
        </span>
        <button type="button" className="tour-next" onClick={next} aria-label={last ? t('Done') : t('Next')}>
          {t('Click anywhere')}
        </button>
        <button type="button" className="tour-skip" onClick={() => finish()}>
          {last ? t('Done') : t('Skip')}
          <Kbd>Esc</Kbd>
        </button>
      </div>
      <div role="status" aria-live="polite" className="sr">
        {t(stop.line)}
      </div>
    </div>,
    document.body
  );
}
