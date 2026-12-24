import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HOLD_ICONS, drawn, useHold, type Held, type HoldItem } from './lib/hold';
import { isIOS } from './lib/platform';
import { useStore } from './store';
import { Pressable } from './ui';
import { t } from './i18n';

/** A row or a card with a menu when it's held (lib/hold.ts). */
export function Hold({ items, children, style }: { items: () => HoldItem[]; children: React.ReactNode; style?: React.CSSProperties }) {
  const el = useRef<HTMLDivElement>(null);
  useHold(el, items);
  return (
    <div ref={el} style={{ WebkitTouchCallout: 'none', userSelect: 'none', WebkitUserSelect: 'none', ...style }}>
      {children}
    </div>
  );
}

const WIDTH = 250;
const ROW = 48;
const GAP = 10;

/**
 * The menu where the phone has none of its own: the item lifts off a dimmed
 * page with its choices under it, or over it near the bottom, as on an iPhone.
 */
export function HoldMenu() {
  const { haptic } = useStore();
  const [held, setHeld] = useState<Held | null>(null);
  const [leaving, setLeaving] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  const lift = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);

  const close = useCallback(() => setLeaving(true), []);
  useEffect(() => {
    if (isIOS()) return;
    drawn.open = (h) => {
      haptic(12);
      back.current = document.activeElement as HTMLElement | null;
      setLeaving(false);
      setHeld(h);
    };
    return () => {
      drawn.open = null;
    };
  }, [haptic]);
  useEffect(() => {
    if (!held) return;
    drawn.close = () => {
      close();
      return true;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...(menu.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])];
      const at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      drawn.close = null;
      window.removeEventListener('keydown', key, true);
    };
  }, [held, close]);
  useEffect(() => {
    if (!leaving) return;
    const id = setTimeout(() => {
      setHeld(null);
      setLeaving(false);
      back.current?.focus?.({ preventScroll: true });
    }, 170);
    return () => clearTimeout(id);
  }, [leaving]);

  // Measured in the layer's own units, whatever the app is zoomed to (Text size).
  useLayoutEffect(() => {
    const [box, up, list] = [layer.current, lift.current, menu.current];
    if (!held || !box || !up || !list) return;
    const outer = box.getBoundingClientRect();
    const k = box.offsetWidth / (outer.width || 1);
    const r = held.el.getBoundingClientRect();
    const at = { x: (r.x - outer.x) * k, y: (r.y - outer.y) * k, w: r.width * k, h: r.height * k };
    const tall = held.items.length * ROW + 16;
    const room = box.offsetHeight - 24;
    // Lifted up just enough for the menu to fit under it; over it when there's no room for both.
    const y = Math.max(24, Math.min(at.y, room - tall - GAP - at.h));
    const over = y + at.h + GAP + tall > room;
    const copy = held.el.cloneNode(true) as HTMLElement;
    copy.removeAttribute('id');
    up.replaceChildren(copy);
    Object.assign(up.style, { left: `${at.x}px`, top: `${over ? at.y : y}px`, width: `${at.w}px`, borderRadius: `${Math.max(parseFloat(getComputedStyle(held.el.firstElementChild ?? held.el).borderTopLeftRadius) || 0, 16)}px` });
    const start = getComputedStyle(box).direction === 'rtl' ? at.x + at.w - WIDTH : at.x;
    Object.assign(list.style, {
      left: `${Math.max(12, Math.min(start, box.offsetWidth - WIDTH - 12))}px`,
      top: `${Math.max(24, over ? at.y - GAP - tall : y + at.h + GAP)}px`,
      transformOrigin: over ? 'bottom' : 'top',
    });
    list.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true });
  }, [held]);

  if (!held) return null;
  return (
    <div ref={layer} className="hold" data-leaving={leaving ? '' : undefined} onClick={close} onContextMenu={(e) => { e.preventDefault(); close(); }}>
      <div ref={lift} className="hold-lift" aria-hidden />
      <div ref={menu} role="menu" aria-label={t('Options')} className="hold-menu glass-panel" style={{ width: WIDTH }}>
        {held.items.map((it) => (
          <Pressable
            block
            key={it.label}
            role="menuitem"
            className="pressRow"
            onClick={(e) => {
              e.stopPropagation();
              haptic(8);
              close();
              it.run();
            }}
            style={{ display: 'flex', alignItems: 'center', gap: 16, minHeight: ROW, padding: '0 20px', fontSize: 'var(--t-body)', color: it.danger ? 'var(--danger)' : 'var(--text)', cursor: 'pointer' }}
          >
            <svg width="19" height="19" viewBox="0 0 19 19" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d={HOLD_ICONS[it.icon].d} />
            </svg>
            <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.label}</span>
          </Pressable>
        ))}
      </div>
    </div>
  );
}
