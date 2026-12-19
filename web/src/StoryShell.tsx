import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Glyph, type GlyphName } from './lib/appIcons';
import { reducedMotion } from './Motion';
import { t } from './i18n';
import { Pressable } from './Pressable';

// How long each slide stays before moving on by itself. Holding a finger
// down pauses it, the way stories do.
const SLIDE_MS = 6000;
const CLOSE_AT = 120; // px pulled down that counts as "close"

/**
 * The player under a full-screen story (the monthly recap, and the week,
 * month and year reports): tap the right side for the next slide and the left
 * for the one before, hold to pause, swipe across, pull down to close. What's
 * on each slide, and behind it, is the caller's.
 */
export function StoryShell({
  count, label, backdrop, corner, showClose, overlay, pad, hold = false, hint = true, ending = 'close', ms = SLIDE_MS, haptic, onClose, children,
}: {
  count: number;
  /** What the slide is called, for VoiceOver. */
  label: (i: number) => string;
  /** Behind every slide, kept from one to the next so it can move between them. */
  backdrop: (i: number) => React.ReactNode;
  /** Buttons at the top, opposite the reading edge. Mark them data-no-drag. */
  corner?: () => React.ReactNode;
  /** A cross to close it with. Pulling down and Back always do. */
  showClose?: boolean;
  /** Below the slide and above the tap zones, for a slide with something to press. */
  overlay?: (i: number) => React.ReactNode;
  /** A slide's own padding, where the usual doesn't suit. */
  pad?: (i: number) => string | undefined;
  /** Stay on this slide for now: something over it is open. */
  hold?: boolean;
  /** Say how to pull it closed, on the first slide. */
  hint?: boolean;
  /** What going on from the last slide does. */
  ending?: 'close' | 'stay';
  ms?: number;
  /** The phone's tap, where there is one. */
  haptic?: (ms?: number) => void;
  onClose: () => void;
  children: (i: number) => React.ReactNode;
}) {
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [held, setHeld] = useState(false);
  const [dy, setDy] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  const still = reducedMotion();

  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    haptic?.(8);
    setTimeout(onClose, still ? 0 : 260);
  }, [closing, haptic, onClose, still]);
  const next = useCallback(() => {
    if (i < count - 1) {
      setDir(1);
      setI(i + 1);
    } else if (ending === 'close') close();
  }, [i, count, close, ending]);
  const prev = useCallback(() => {
    setDir(-1);
    setI(Math.max(0, i - 1));
  }, [i]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') (document.dir === 'rtl' ? prev : next)();
      else if (e.key === 'ArrowLeft') (document.dir === 'rtl' ? next : prev)();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, prev, close]);

  // ---- Touch: tap, hold, swipe across, pull down ----
  const g = useRef<{ x: number; y: number; t: number; lastY: number; lastT: number; mode: '' | 'down' | 'side'; id: number } | null>(null);
  const swallowClick = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    g.current = { x: e.clientX, y: e.clientY, t: performance.now(), lastY: e.clientY, lastT: performance.now(), mode: '', id: e.pointerId };
    swallowClick.current = false;
    setHeld(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const ddy = e.clientY - s.y;
    if (!s.mode) {
      if (ddy > 10 && ddy > Math.abs(dx) * 1.2) {
        s.mode = 'down';
        setDragging(true);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } else if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(ddy)) s.mode = 'side';
    }
    if (s.mode === 'down') {
      // A little resistance, so it feels attached to the finger, not loose.
      setDy(Math.max(0, ddy * 0.92));
      s.lastY = e.clientY;
      s.lastT = performance.now();
    }
  };
  const onUp = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    setHeld(false);
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const ddy = e.clientY - s.y;
    const long = performance.now() - s.t > 380;
    if (s.mode === 'down') {
      swallowClick.current = true;
      setDragging(false);
      const v = (e.clientY - s.lastY) / Math.max(1, performance.now() - s.lastT); // px per ms
      if (ddy > CLOSE_AT || v > 0.55) close();
      else setDy(0);
    } else if (s.mode === 'side') {
      swallowClick.current = true;
      const forward = document.dir === 'rtl' ? dx > 0 : dx < 0;
      if (Math.abs(dx) > 50) (forward ? next : prev)();
    } else if (long) {
      // A hold was a pause, not a tap.
      swallowClick.current = true;
    }
  };
  const tap = (fn: () => void) => () => {
    if (swallowClick.current) {
      swallowClick.current = false;
      return;
    }
    fn();
  };

  const pull = Math.min(dy, 500);
  const paused = hold || held || dragging || closing;

  return (
    <>
      {/* What shows behind the story while it's pulled down: the app, dimmed. */}
      <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 119, background: 'rgba(0,0,0,.55)', opacity: closing ? 0 : 1 - pull / 420, transition: dragging ? 'none' : 'opacity .3s' }} />
      <div
        role="dialog"
        aria-modal
        aria-label={label(i)}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 120,
          overflow: 'hidden',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          background: '#0c0c0f',
          color: '#f0f0f3',
          display: 'flex',
          flexDirection: 'column',
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          borderRadius: closing ? 'var(--r-xl)' : Math.min(pull / 3, 36),
          transform: closing ? `translateY(${Math.max(pull, 80) + window.innerHeight * 0.9}px) scale(.85)` : `translateY(${pull}px) scale(${1 - pull / 1800})`,
          opacity: closing ? 0 : 1,
          transition: dragging ? 'none' : closing ? 'transform .3s cubic-bezier(.4,0,1,1), opacity .3s, border-radius .3s' : 'transform .45s cubic-bezier(.2,1.25,.4,1), border-radius .45s',
          // 'backwards': once open, the animation lets go, so the pull can move it.
          animation: still ? undefined : 'storyOpen .42s cubic-bezier(.2,.9,.3,1) backwards',
        }}
      >
        {backdrop(i)}

        {/* Tap zones: the first third goes back, the rest goes on. */}
        <div style={{ position: 'absolute', inset: 0, display: 'flex', zIndex: 2 }}>
          <Pressable aria-label={t('Previous')} onClick={tap(prev)} style={{ width: '33%', cursor: 'pointer' }} />
          <Pressable aria-label={t('Next')} onClick={tap(next)} style={{ flex: 1, cursor: 'pointer' }} />
        </div>

        {/* Progress, and the corner buttons (above the tap zones). */}
        <div style={{ position: 'relative', zIndex: 3, pointerEvents: 'none' }}>
          <div style={{ display: 'flex', gap: 4, padding: '12px 16px 0' }}>
            {Array.from({ length: count }, (_, idx) => (
              <div key={idx} style={{ flex: 1, height: 3, borderRadius: 'var(--r-pill)', background: 'rgba(255,255,255,.2)', overflow: 'hidden' }}>
                {idx < i || (idx === i && still) ? (
                  <div style={{ height: '100%', background: '#f0f0f3' }} />
                ) : idx === i ? (
                  <div
                    key={i}
                    onAnimationEnd={() => i < count - 1 && next()}
                    style={{
                      height: '100%',
                      background: '#f0f0f3',
                      transformOrigin: document.dir === 'rtl' ? 'right' : 'left',
                      animation: `storyBar ${ms}ms linear both`,
                      animationPlayState: paused ? 'paused' : 'running',
                    }}
                  />
                ) : null}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 4, padding: '8px 12px 0', opacity: paused ? 0.4 : 1, transition: 'opacity .25s' }}>
            {corner?.()}
            {showClose ? (
              <Pressable data-no-drag onClick={close} className="press92 hit" aria-label={t('Close story')} style={{ width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', pointerEvents: 'auto' }}>
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: '#fff', strokeWidth: 2.2, strokeLinecap: 'round' }}>
                  <path d="M4 4l12 12M16 4L4 16" />
                </svg>
              </Pressable>
            ) : (
              // Pull down, or Back, closes it. This one is for keyboards and screen readers.
              <button
                data-no-drag
                onClick={close}
                aria-label={t('Close story')}
                style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', border: 0, pointerEvents: 'auto' }}
              />
            )}
          </div>
        </div>

        {/* The slide (behind the tap zones, so all of it is tappable). */}
        <div
          key={i}
          style={{
            position: 'relative',
            zIndex: 1,
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            padding: pad?.(i) ?? '0 32px 56px',
            animation: still ? undefined : `${dir > 0 ? 'storyNext' : 'storyPrev'} .5s cubic-bezier(.2,.8,.2,1) backwards`,
            opacity: 1 - pull / 700,
          }}
        >
          {children(i)}
        </div>

        {overlay?.(i)}

        {/* On the first slide, how to get out. */}
        {hint && i === 0 && (
          <div aria-hidden style={{ position: 'absolute', insetInline: 0, bottom: 'calc(env(safe-area-inset-bottom) + 22px)', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'rgba(240,240,243,.6)', animation: 'storyRise .6s ease 1.2s backwards', opacity: 1 - pull / 120 }}>
            <svg width="18" height="12" viewBox="0 0 18 12" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', animation: 'storyHint 1.6s ease-in-out infinite' }}>
              <path d="M3 3l6 6 6-6" />
            </svg>
            {t('Pull down to close')}
          </div>
        )}
      </div>
    </>
  );
}

/** The first and last slides: the icon with two orbits going round it. */
export function Orbiting({ color, icon, burst }: { color: string; icon: GlyphName; burst: boolean }) {
  return (
    <div style={{ position: 'relative', width: 128, height: 128, animation: 'storyPop .8s cubic-bezier(.3,1.4,.5,1) both' }}>
      {[
        { s: 128, d: '9s', o: 0.22, dot: 7 },
        { s: 92, d: '6s', o: 0.35, dot: 6 },
      ].map((r, k) => (
        <div key={k} style={{ position: 'absolute', left: (128 - r.s) / 2, top: (128 - r.s) / 2, width: r.s, height: r.s, borderRadius: '50%', border: `1.5px solid rgba(255,255,255,${r.o})`, animation: `storyOrbit ${r.d} linear infinite ${k ? 'reverse' : ''}` }}>
          <span style={{ position: 'absolute', top: -r.dot / 2, left: '50%', marginLeft: -r.dot / 2, width: r.dot, height: r.dot, borderRadius: '50%', background: k ? '#f0f0f3' : color, boxShadow: `0 0 12px ${k ? 'rgba(255,255,255,.6)' : color}` }} />
        </div>
      ))}
      <div style={{ position: 'absolute', inset: 40, borderRadius: '50%', background: 'rgba(255,255,255,.08)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Glyph name={icon} size={24} color="#f0f0f3" sw={1.7} />
      </div>
      {/* The last slide ends with a small burst of light. */}
      {burst &&
        Array.from({ length: 14 }, (_, k) => {
          const a = (k / 14) * Math.PI * 2;
          const dist = 90 + (k % 3) * 24;
          return (
            <span
              key={k}
              aria-hidden
              style={
                {
                  position: 'absolute',
                  left: 62,
                  top: 62,
                  width: k % 2 ? 4 : 6,
                  height: k % 2 ? 4 : 6,
                  borderRadius: '50%',
                  background: k % 3 ? '#f0f0f3' : color,
                  ['--bx']: `${Math.cos(a) * dist}px`,
                  ['--by']: `${Math.sin(a) * dist}px`,
                  animation: `storyBurst 1.4s cubic-bezier(.1,.8,.3,1) ${0.35 + (k % 4) * 0.05}s both`,
                } as React.CSSProperties
              }
            />
          );
        })}
    </div>
  );
}
