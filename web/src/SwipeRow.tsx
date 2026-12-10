import React, { useCallback, useEffect, useRef, useState } from 'react';
import { isRTL, t } from './i18n';
import { animateSpring, stopSpring, velocityTracker } from './lib/spring';
import { Pressable } from './ui';

// Swipe a list row left to reveal Edit / Delete, the way native list apps work.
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
  disabled = false,
}: {
  children: React.ReactNode;
  onEdit?: () => void;
  onDelete: () => void;
  deleteLabel?: string;
  disabled?: boolean;
}) {
  const width = (onEdit ? BTN_W : 0) + BTN_W;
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
    if (disabled) return;
    // Ignore taps that land on the revealed buttons themselves.
    if ((e.target as HTMLElement).closest('[data-swipe-action]')) return;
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
    if (opened.current || dragging) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  const btn = (label: string, color: string, icon: React.ReactNode, fn: () => void) => (
    <Pressable
      data-swipe-action
      onClick={(e) => { e.stopPropagation(); close(); fn(); }}
      className="press92"
      aria-label={label}
      style={{ width: BTN_W, flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, background: color, color: '#fff', fontSize: 'var(--t-cap2)', fontWeight: 700, cursor: 'pointer' }}
    >
      {icon}
      {label}
    </Pressable>
  );

  return (
    <div style={{ position: 'relative', overflow: 'hidden', borderRadius: 'calc(18px * var(--sq))' }}>
      {/* Action strip, revealed as the row slides off it. Rendered only while
          the row is actually moving: --surface is translucent, so a strip
          sitting underneath a resting row shows through it. */}
      {moved && (
      <div style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'flex-end' }}>
        {onEdit &&
          btn(t('Edit'), 'var(--indigo)', (
            <svg width="19" height="19" style={{ fill: 'none', stroke: '#fff', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M12.5 3.2l3.3 3.3M3 16h3.4l9-9-3.4-3.4-9 9z" />
            </svg>
          ), onEdit)}
        {btn(deleteLabel, 'var(--danger)', (
          <svg width="19" height="19" style={{ fill: 'none', stroke: '#fff', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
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
