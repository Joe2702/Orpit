import { useEffect, useRef, type RefObject } from 'react';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { isIOS } from './platform';

// Apple's own tab bar, on iPhones that have it in Liquid Glass (iOS 26 on).
//
// A page can blur what's behind it, but it can't bend it the way iPhone's glass
// does, nor magnify the tabs under a finger. So there the bar and the + are
// drawn natively over the page (OrbitGlassPlugin in
// ios/App/App/OrpitViewController.swift), and the page's own bar turns
// invisible under them. The native bar says which tab was picked; the +, the
// folded bar and VoiceOver are still the page's, and what's lit always is.
//
// Anything that covers the bar (a sheet, a question, a story) is part of the
// page, under the native bar, so while something does the page's own bar comes
// back and the native one steps aside. Everywhere else, Android and older
// iPhones included, the page's bar is the only one.

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface TabPictures {
  name: string;
  icon: string;
  iconOn: string;
  label: string;
  labelOn: string;
}

interface BarState extends Box {
  rtl: boolean;
  dark: boolean;
  folded: boolean;
  slot: number;
  press: '' | 'bar' | 'plus';
  accent: string;
}

interface OrbitGlassPlugin {
  available(): Promise<{ ok: boolean }>;
  pictures(o: { tabs: TabPictures[]; plus: string; scale: number }): Promise<void>;
  show(o: BarState): Promise<void>;
  hide(): Promise<void>;
  addListener(event: 'tab', hear: (e: { index: number }) => void): Promise<PluginListenerHandle>;
}
const OrbitGlass = registerPlugin<OrbitGlassPlugin>('OrbitGlass');

let asked: Promise<boolean> | null = null;
/** Whether this phone draws the bar's glass itself. */
export function nativeGlass(): Promise<boolean> {
  if (!isIOS()) return Promise.resolve(false);
  asked ??= OrbitGlass.available().then(
    (r) => !!r?.ok,
    () => false, // an app build from before the plugin
  );
  return asked;
}

/**
 * A box in the web view's own points. With the app zoomed (lib/textScale),
 * some versions of WebKit measure inside the zoom and some outside it; the
 * app fills the screen either way, so its own width says which.
 */
export function onScreen(box: Box, rootWidth: number, viewport: number): Box {
  const k = rootWidth > 0 ? viewport / rootWidth : 1;
  return { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k };
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
};

/** Whether a layer reaches over the middle of the bar. */
export const reaches = (layer: Box, bar: Box): boolean => {
  const x = bar.x + bar.w / 2;
  const y = bar.y + bar.h / 2;
  return layer.x <= x && layer.x + layer.w >= x && layer.y <= y && layer.y + layer.h >= y;
};

/** The bar's own place among the app's layers (App.tsx). */
const BAR_LAYER = 40;

/**
 * Whether something is over the bar. A layer of the app counts from when it's
 * there until it's gone, a sheet sliding away included; anything deeper in the
 * page (a receipt opened full screen) is found by asking what a tap would hit.
 */
function covered(bar: HTMLElement, plus: Element): boolean {
  const at = boxOf(bar);
  for (const el of Array.from(bar.parentElement?.children ?? [])) {
    if (el === bar) continue;
    const s = getComputedStyle(el);
    if (Number(s.zIndex) > BAR_LAYER && s.display !== 'none' && reaches(boxOf(el), { ...at, y: at.y + at.h / 2, h: 0 })) return true;
  }
  const p = plus.getBoundingClientRect();
  const hit = document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2);
  return !!hit && !bar.contains(hit);
}

/** Any CSS colour as #rrggbb. */
function hexOf(color: string): string {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!c) return '';
  c.fillStyle = color;
  c.fillRect(0, 0, 1, 1);
  return `#${Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const png = (c: HTMLCanvasElement) => c.toDataURL('image/png').split(',')[1] ?? '';

/** An icon's shapes as a picture `size` points wide. */
async function iconPicture(shapes: string, size: number, stroke: number, scale: number): Promise<string> {
  const px = Math.round(size * scale);
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`,
  )}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = px;
  c.getContext('2d')?.drawImage(img, 0, 0, px, px);
  return png(c);
}

/** A tab's name as a picture, in the page's own font. */
function labelPicture(text: string, family: string, size: number, weight: number, scale: number, rtl: boolean): string {
  const c = document.createElement('canvas');
  const g = c.getContext('2d');
  if (!g) return '';
  const font = `${weight} ${size * scale}px ${family}`;
  g.font = font;
  c.width = Math.ceil(g.measureText(text).width + 4 * scale);
  c.height = Math.ceil(size * 1.35 * scale);
  // Sizing a canvas resets it.
  g.font = font;
  g.direction = rtl ? 'rtl' : 'ltr';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2);
  return png(c);
}

const flag = document.documentElement.dataset;
/** 'on': the native bar is showing. 'under': it's in use, but something covers the bar. */
const mark = (v: 'on' | 'under' | null) => {
  if (v) flag.nativeBar = v;
  else delete flag.nativeBar;
};

// The pictures the phone has now, so coming back to a tab needn't send them again.
let sent = '';

// A reload leaves the native bar where it was until the page says otherwise.
if (isIOS()) window.addEventListener('pagehide', () => void OrbitGlass.hide().catch(() => {}));

export interface BarLook {
  names: string[];
  slot: number;
  folded: boolean;
  /** A tab was tapped, or the bubble let go on it. */
  pick: (slot: number) => void;
}

/** Keep the native bar in step with the page's. `bar` is the outer element, a direct child of the app. */
export function useNativeBar(bar: RefObject<HTMLDivElement>, look: BarLook): void {
  const latest = useRef(look);
  latest.current = look;
  const syncRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let live = true;
    let stop = () => {};
    void nativeGlass().then((ok) => {
      if (ok && live && bar.current) stop = follow(bar.current, () => latest.current, (f) => (syncRef.current = f));
    });
    return () => {
      live = false;
      syncRef.current = null;
      stop();
    };
  }, [bar]);

  // Whatever changed the page's bar, tell the native one.
  useEffect(() => {
    syncRef.current?.();
  });
}

function follow(bar: HTMLElement, look: () => BarLook, ready: (sync: () => void) => void): () => void {
  const row = bar.firstElementChild as HTMLElement;
  const capsule = row.firstElementChild as HTMLElement;
  const plus = row.lastElementChild as HTMLElement;
  const root = bar.parentElement as HTMLElement;
  let press: BarState['press'] = '';
  let last = '';
  let frame = 0;
  let drawing = '';
  let done = false;

  /** Draw and send the icons and names, when they aren't the ones sent last. */
  const pictures = (unit: number): boolean => {
    const { names } = look();
    const tabs = Array.from(capsule.querySelectorAll<HTMLElement>('[role=tab]'));
    // Read now: once its tab is off the page, a style answers with nothing, and
    // a name drawn in no font at all is tiny.
    const family = getComputedStyle(tabs[0] ?? capsule).fontFamily;
    const span = tabs.map((x) => x.querySelector('span')).find(Boolean);
    const size = (span ? parseFloat(getComputedStyle(span).fontSize) : 11) * unit;
    // One more than the screen needs: the bubble magnifies them.
    const scale = Math.max(2, Math.ceil(window.devicePixelRatio || 1)) + 1;
    const shapes = tabs.map((x) => x.querySelector('svg')?.innerHTML ?? '');
    // Folded, the names aren't on the page to measure, so the size stays out.
    const key = JSON.stringify([names, shapes, family, unit.toFixed(3), scale, document.documentElement.style.fontSize]);
    if (key === sent) return true;
    if (key === drawing || !family || (!span && names.length)) return false;
    drawing = key;
    const rtl = document.documentElement.dir === 'rtl';
    void (async () => {
      // A font still loading would draw as the fallback, and stay that way.
      await Promise.all(names.flatMap((n) => [500, 700].map((w) => document.fonts.load(`${w} 16px ${family}`, n)))).catch(() => {});
      const made = await Promise.all(
        names.map(async (name, i) => ({
          name,
          icon: await iconPicture(shapes[i], 22 * unit, 1.9, scale),
          iconOn: await iconPicture(shapes[i], 22 * unit, 2.2, scale),
          label: labelPicture(name, family, size, 500, scale, rtl),
          labelOn: labelPicture(name, family, size, 700, scale, rtl),
        })),
      );
      const add = await iconPicture(plus.querySelector('svg')?.innerHTML ?? '', 24 * unit, 2.3, scale);
      if (done || drawing !== key) return;
      await OrbitGlass.pictures({ tabs: made, plus: add, scale: scale * unit });
      sent = key;
      sync();
    })().catch(() => {
      // Without its pictures the native bar would be empty glass; the page's
      // own bar stays, and the next change tries again.
      if (drawing === key) drawing = '';
    });
    return false;
  };

  const sync = () => {
    if (done || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (done) return;
      const at = onScreen(boxOf(row), root.getBoundingClientRect().width, window.innerWidth);
      const unit = at.h / 62;
      if (!at.h || !pictures(unit)) return;
      if (covered(bar, plus)) {
        mark('under');
        if (last) OrbitGlass.hide().catch(() => {});
        last = '';
        return;
      }
      const l = look();
      const css = getComputedStyle(root);
      const state: BarState = {
        ...at,
        rtl: document.documentElement.dir === 'rtl',
        dark: root.dataset.theme === 'dark',
        folded: l.folded,
        slot: l.slot,
        press,
        accent: hexOf(css.getPropertyValue('--indigo').trim()),
      };
      const now = JSON.stringify(state);
      if (now === last) return;
      last = now;
      OrbitGlass.show(state).then(
        () => !done && last && mark('on'),
        () => {
          last = '';
          mark(null);
        },
      );
    });
  };

  const down = (e: PointerEvent) => {
    press = capsule.contains(e.target as Node) ? 'bar' : 'plus';
    sync();
  };
  const up = () => {
    if (!press) return;
    press = '';
    sync();
  };
  row.addEventListener('pointerdown', down);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('resize', sync);
  // Left while its pictures were being drawn, the phone may have dropped them.
  document.addEventListener('visibilitychange', sync);
  const size = new ResizeObserver(sync);
  size.observe(row);
  const layers = new MutationObserver(sync);
  layers.observe(root, { childList: true, subtree: true });
  // The theme, the skin and the text size are all set on the app itself. Its own
  // observer: one can't watch the same element in two ways.
  const looks = new MutationObserver(sync);
  looks.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-skin', 'style'] });
  const picks = OrbitGlass.addListener('tab', ({ index }) => {
    look().pick(index);
    // Even when nothing changed on the page: the bar may show otherwise.
    last = '';
    sync();
  });
  ready(sync);
  sync();

  return () => {
    done = true;
    cancelAnimationFrame(frame);
    row.removeEventListener('pointerdown', down);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    window.removeEventListener('resize', sync);
    document.removeEventListener('visibilitychange', sync);
    size.disconnect();
    layers.disconnect();
    looks.disconnect();
    void picks.then((x) => x.remove()).catch(() => {});
    mark(null);
    OrbitGlass.hide().catch(() => {});
  };
}
