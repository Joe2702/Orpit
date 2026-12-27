import { registerPlugin } from '@capacitor/core';
import { useEffect, useRef, type RefObject } from 'react';
import { isIOS } from './platform';
import { onScreen } from './nativeBar';
import { isRTL } from '../i18n';

// Hold an item for its menu: Edit, Duplicate, Delete and what else it can do.
//
// On iPhone it's Apple's own menu (ios/App/App/Plugins/OrbitMenu.swift): the
// page says what's under a finger as it lands, and iOS does the rest. On
// Android and the web, HoldMenu.tsx draws one to match; a right click opens it
// there too. It's a shortcut: a tap on the item still opens it, and everything
// in the menu can be done from there.

/** Apple's symbol for the phone's menu, and the drawing of it for the rest. */
export const HOLD_ICONS = {
  edit: { sf: 'pencil', d: 'M12.5 3.2l3.3 3.3M3 16h3.4l9-9-3.4-3.4-9 9z' },
  copy: { sf: 'plus.square.on.square', d: 'M7 7h9v9H7zM4 12.5V4h8.5M11.5 9.5v4M9.5 11.5h4' },
  delete: { sf: 'trash', d: 'M3.5 5.5h12M7.5 5.5V3.5h4v2M5 5.5l.8 10h7.4l.8-10' },
  done: { sf: 'checkmark.circle', d: 'M9.5 2.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM6.5 9.7l2.1 2.1 4-4.4' },
  undo: { sf: 'arrow.uturn.backward', d: 'M6.5 4L3 7.5 6.5 11M3 7.5h8a4 4 0 0 1 0 8H7' },
  days: { sf: 'calendar', d: 'M3.5 5h12v11h-12zM3.5 8.5h12M6.5 3v3.5M12.5 3v3.5' },
  pause: { sf: 'pause.circle', d: 'M9.5 2.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM7.8 7v5M11.2 7v5' },
  play: { sf: 'play.circle', d: 'M9.5 2.5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM8 6.8v5.4l4.4-2.7z' },
  share: { sf: 'person.crop.circle.badge.plus', d: 'M8 9a2.8 2.8 0 1 0 0-5.6A2.8 2.8 0 0 0 8 9zM3 16a5 5 0 0 1 9-3M14.5 11.5v5M12 14h5' },
  open: { sf: 'arrow.up.right.square', d: 'M9 4H4v11h11v-5M11.5 3.5H16V8M16 3.5L9.5 10' },
} as const;

export interface HoldItem {
  label: string;
  icon: keyof typeof HOLD_ICONS;
  danger?: boolean;
  run: () => void;
}

export interface Held {
  el: HTMLElement;
  items: HoldItem[];
}

/** Set by HoldMenu.tsx while it's on the page: draws the menu. */
export const drawn: { open: ((h: Held) => void) | null; close: (() => boolean) | null } = { open: null, close: null };

interface OrbitMenuPlugin {
  arm(o: { id: number; x: number; y: number; w: number; h: number; radius: number; dark: boolean; rtl: boolean; items: { title: string; icon: string; danger: boolean }[] }): void;
  disarm(): void;
}
const Native = registerPlugin<OrbitMenuPlugin>('OrbitMenu');

let count = 0;
/** What the phone was last told is under the finger. */
let armed: (Held & { id: number }) | null = null;
/**
 * The items whose menus are up, by the id the phone was given: usually one,
 * but the next can be held while the last is still settling back. Each is
 * answered as itself. Told apart only by what's under the finger, the last
 * one's "end" went unheard, and it stayed lifted: an empty space in the list.
 */
const lifted = new Map<number, Held>();
/** Lifted off the page, an item isn't also on it (theme.css, [data-lifted]). */
const show = (el: HTMLElement) => {
  if (![...lifted.values()].some((h) => h.el === el)) el.removeAttribute('data-lifted');
};
/** A finger has landed on `el`: what the phone is told is under it. */
export function arm(el: HTMLElement, items: HoldItem[]): number {
  // Held again before it had settled back: the phone takes its picture from the page.
  el.removeAttribute('data-lifted');
  armed = { id: ++count, el, items };
  return armed.id;
}
/** The phone's answer: the menu for `id` opened, had a choice picked, or is gone. */
export function answer(id: number, phase: string, pick = -1): void {
  if (phase === 'open') {
    if (armed?.id !== id) return;
    lifted.set(id, armed);
    armed.el.setAttribute('data-lifted', '');
    return;
  }
  const held = lifted.get(id);
  if (!held) return;
  if (phase === 'end') {
    lifted.delete(id);
    show(held.el);
  } else held.items[pick]?.run();
}
if (isIOS() && typeof window !== 'undefined') {
  window.addEventListener('orpitmenu', (e) => {
    const { id, phase, pick } = e as Event & { id: number; phase: string; pick: number };
    answer(id, phase, pick);
  });
}

/** How long a finger rests before the drawn menu opens, and how far it may stray. */
const HOLD_MS = 450;
const STRAY = 10;

/** The corners an item is lifted with: its own, or soft ones for a row of a list. */
const cornersOf = (el: HTMLElement): number => Math.max(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, 16);

/**
 * A menu for `el` when it's held. `items` is asked as the finger lands, so it
 * says what's true then; none, and holding does nothing.
 */
export function useHold(el: RefObject<HTMLElement>, items: () => HoldItem[]): void {
  const latest = useRef(items);
  latest.current = items;
  useEffect(() => {
    const node = el.current;
    if (!node) return;

    if (isIOS()) {
      const land = (e: TouchEvent) => {
        const list = e.touches.length === 1 ? latest.current() : [];
        const app = document.querySelector<HTMLElement>('.orbit');
        if (!list.length || !app) return;
        const r = node.getBoundingClientRect();
        const box = onScreen({ x: r.x, y: r.y, w: r.width, h: r.height }, app.getBoundingClientRect().width, window.innerWidth);
        const id = arm(node, list);
        try {
          Native.arm({
            id, ...box, radius: cornersOf(node), dark: app.dataset.theme === 'dark', rtl: isRTL(),
            items: list.map((x) => ({ title: x.label, icon: HOLD_ICONS[x.icon].sf, danger: !!x.danger })),
          });
        } catch {
          /* an app build from before the plugin: holding does nothing */
        }
      };
      // Lifted without a menu. When one opens, the phone takes the touch away
      // instead (touchcancel), and the item stays known until it's answered.
      const lift = () => Native.disarm();
      node.addEventListener('touchstart', land, { passive: true });
      node.addEventListener('touchend', lift, { passive: true });
      return () => {
        node.removeEventListener('touchstart', land);
        node.removeEventListener('touchend', lift);
      };
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    let from = { x: 0, y: 0 };
    let opened = false;
    const open = () => {
      const list = latest.current();
      if (!list.length || !drawn.open) return false;
      drawn.open({ el: node, items: list });
      return true;
    };
    const stop = () => clearTimeout(timer);
    const land = (e: TouchEvent) => {
      stop();
      opened = false;
      if (e.touches.length !== 1) return;
      from = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      timer = setTimeout(() => (opened = open()), HOLD_MS);
    };
    const move = (e: TouchEvent) => {
      if (Math.hypot(e.touches[0].clientX - from.x, e.touches[0].clientY - from.y) > STRAY) stop();
    };
    // The finger that opened it isn't also a tap on the item.
    const lift = (e: TouchEvent) => {
      stop();
      if (opened && e.cancelable) e.preventDefault();
    };
    const right = (e: MouseEvent) => {
      if (opened || open()) e.preventDefault();
      stop();
    };
    node.addEventListener('touchstart', land, { passive: true });
    node.addEventListener('touchmove', move, { passive: true });
    node.addEventListener('touchend', lift);
    node.addEventListener('touchcancel', stop, { passive: true });
    node.addEventListener('contextmenu', right);
    return () => {
      stop();
      node.removeEventListener('touchstart', land);
      node.removeEventListener('touchmove', move);
      node.removeEventListener('touchend', lift);
      node.removeEventListener('touchcancel', stop);
      node.removeEventListener('contextmenu', right);
    };
  }, [el]);
}
