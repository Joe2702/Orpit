import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isRTL, t } from './i18n';
import { animateSpring, stopSpring, velocityTracker } from './lib/spring';
import { Pressable } from './ui';

// Swipe a list row left to reveal Edit / Delete, the way native list apps work.
// A row that can't be changed reveals Locked instead, which says why. The
// swipe is a shortcut: every row that has one also does the same on a tap,
// so keyboards and screen readers reach it without the gesture.
//
// The gesture rides on `touch-action: pan-y`: the browser keeps handling
// vertical scrolling itself and hands us the horizontal axis, so we never have
// to preventDefault or fight the scroll container. Pointer events cover touch,
// pen and mouse from one code path.

const BTN_W = 74;
// Let go faster than this (px/s) and it's treated as this: enough to carry a
// row open, not so much it sails past the buttons and shows a gap.
const MAX_FLING = 1500;

// Only one row may sit open at a time — opening a second closes the first,
// which is what every native list does and what stops the UI feeling untidy.
let closeOthers: (() => void) | null = null;

export function SwipeRow({
  children,
  onEdit,
  onDelete,
  deleteLabel = t('Delete'),
  onLocked,
  disabled = false,
  style,
}: {
  children: React.ReactNode;
  onEdit?: () => void;
  onDelete?: () => void;
  deleteLabel?: string;
  /** For a row that can't be edited: a Locked action, which explains. */
  onLocked?: () => void;
  disabled?: boolean;
  /** For the clipping frame: a row's own shadow goes here, as the frame's
   *  overflow: hidden would cut off a shadow drawn by the row inside it. */
  style?: React.CSSProperties;
}) {
  const width = [onEdit, onDelete, onLocked].filter(Boolean).length * BTN_W;
  // Whether the row is off its resting place (React only hears when that
  // changes; the moving itself is written straight to the row).
  const [moved, setMoved] = useState(false);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; base: number } | null>(null);
  const opened = useRef(false);
  // Where the row sits (also its spring's key), and how fast it's been moving.
  const pos = useRef(0);
  const fling = useRef(velocityTracker());
  const row = useRef<HTMLDivElement>(null);
  const movedRef = useRef(false);
  // Whether this press turned into a drag. A mouse fires click after the drag
  // too (touch doesn't), by when `dragging` is already false again.
  const swiped = useRef(false);

  const paint = useCallback((x: number) => {
    pos.current = x;
    const el = row.current;
    if (el) el.style.transform = x ? `translateX(${isRTL() ? -x : x}px)` : '';
    if ((x !== 0) !== movedRef.current) {
      movedRef.current = x !== 0;
      setMoved(x !== 0);
    }
  }, []);

  // Released rows spring to where they're going, carrying the row's speed.
  const settle = useCallback((to: number, velocity?: number) => {
    animateSpring(pos, { from: pos.current, to, velocity, spring: 'snappy', onUpdate: paint });
  }, [paint]);

  const close = useCallback((velocity?: number) => {
    opened.current = false;
    settle(0, velocity);
    if (closeOthers === close) closeOthers = null;
  }, [settle]);

  // Leaving the screen (or unmounting) shouldn't strand a row half-open.
  useEffect(() => () => { stopSpring(pos); if (closeOthers === close) closeOthers = null; }, [close]);

  const down = (e: React.PointerEvent) => {
    if (disabled || !width) return;
    // Ignore taps that land on the revealed buttons themselves.
    if ((e.target as HTMLElement).closest('[data-swipe-action]')) return;
    swiped.current = false;
    start.current = { x: e.clientX, base: pos.current };
  };

  const move = (e: React.PointerEvent) => {
    if (!start.current) return;
    // Measured along the reading direction: in Arabic the actions sit on the
    // left and the row is pulled to the right to show them.
    const dir = isRTL() ? -1 : 1;
    const delta = (e.clientX - start.current.x) * dir;
    if (!dragging) {
      if (Math.abs(delta) < 6) return; // let small jitters through as taps
      setDragging(true);
      swiped.current = true;
      if (!opened.current && closeOthers) closeOthers();
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      // Caught while still springing: carry on from where it is.
      const cur = stopSpring(pos);
      if (cur) start.current.base = cur.x - delta;
      fling.current.reset();
    }
    // Clamp to the action strip, with a little rubber-band past each end.
    const raw = start.current.base + delta;
    paint(raw > 0 ? raw * 0.18 : raw < -width ? -width + (raw + width) * 0.18 : raw);
    fling.current.add(pos.current, e.timeStamp);
  };

  const up = (e: React.PointerEvent) => {
    if (!start.current) return;
    start.current = null;
    if (!dragging) return;
    setDragging(false);
    // The mouse's click comes right after this, in the same task; a touch
    // drag has none, so don't let the flag outlive it and eat a later tap.
    setTimeout(() => (swiped.current = false));
    // A finger that stopped before lifting isn't flicking.
    const v = Math.max(-MAX_FLING, Math.min(MAX_FLING, fling.current.get(e.timeStamp)));
    // Past the halfway mark (or flicked there), commit to open — otherwise spring shut.
    if (pos.current + v * 0.15 < -width / 2) {
      opened.current = true;
      settle(-width, v);
      closeOthers = close;
    } else {
      close(v);
    }
  };

  // While open, the first tap anywhere on the row closes it instead of firing
  // whatever the row itself does — a tap should never be a surprise edit.
  const clickCapture = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-swipe-action]')) return;
    // The click that ends a mouse drag is part of the drag: it neither fires
    // the row nor shuts the row the drag just opened.
    if (swiped.current) {
      swiped.current = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (opened.current || dragging) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const btn = (label: string, color: string, ink: string, icon: React.ReactNode, fn: () => void) => (
    <Pressable
      data-swipe-action
      onClick={(e) => { e.stopPropagation(); close(); fn(); }}
      className="press92"
      aria-label={label}
      style={{ width: BTN_W, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, background: color, color: ink, fontSize: 'var(--t-cap2)', fontWeight: 700, cursor: 'pointer' }}
    >
      {icon}
      {label}
    </Pressable>
  );

  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 'calc(var(--r-lg) * var(--sq))', ...style }}>
      {/* Action strip, revealed as the row slides off it. Rendered only while
          the row is actually moving: --surface is translucent, so a strip
          sitting underneath a resting row shows through it. */}
      {moved && (
      <div style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'flex-end' }}>
        {onLocked &&
          // Muted, as a disabled control is: the card colour on the secondary
          // text colour (on --text3 the label fell under 4.5:1 in Kawaii and Calm).
          btn(t('Locked'), 'var(--text2)', 'var(--surface)', (
            <svg width="19" height="19" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <rect x="4" y="8.5" width="11" height="8" rx="2" />
              <path d="M6.5 8.5V6.5a3 3 0 0 1 6 0v2" />
            </svg>
          ), onLocked)}
        {onEdit &&
          // The accent's own label colour: white failed on the dark theme's lighter accent.
          btn(t('Edit'), 'var(--indigo)', 'var(--on-accent)', (
            <svg width="19" height="19" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M12.5 3.2l3.3 3.3M3 16h3.4l9-9-3.4-3.4-9 9z" />
            </svg>
          ), onEdit)}
        {onDelete &&
          btn(deleteLabel, 'var(--danger)', '#fff', (
            <svg width="19" height="19" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M3.5 5.5h12M7.5 5.5V3.5h4v2M5 5.5l.8 10h7.4l.8-10" />
            </svg>
          ), onDelete)}
      </div>
      )}

      <div
        ref={row}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClickCapture={clickCapture}
        // Once this row owns the gesture, hide the touch stream from the
        // ancestors — otherwise swiping a row would also flip the app to the
        // next tab. Before the drag threshold everything still bubbles, so
        // pull-to-refresh continues to work when starting on top of a row.
        onTouchMove={(e) => { if (dragging) e.stopPropagation(); }}
        onTouchEnd={(e) => { if (dragging) e.stopPropagation(); }}
        style={{
          position: 'relative',
          touchAction: 'pan-y',
          willChange: moved ? 'transform' : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
}
