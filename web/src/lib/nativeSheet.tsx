import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { installDigitShaper } from '../i18n';
import { installKeyActivation } from './a11y';
import { isIOS } from './platform';

// Orpit's sheets and questions in Apple's own, on iPhones with Liquid Glass
// (iOS 26 on). Everywhere else the page draws them (App.tsx, lib/sheetDrag).
//
// The phone draws the sheet (ios/App/App/Plugins/OrbitSheet.swift): the glass,
// the grabber, the dimmed page, the pull to close and the room it makes for the
// keyboard are all the system's. What's in it is still the page's: a second
// window, opened by the page and see-through, fills the sheet, and React draws
// into it with a portal, so a sheet's own code is the same everywhere.
//
// Two things to know when writing something that shows in a sheet: `document`
// is the page's, not the sheet's (ask an element for its ownerDocument), and
// the sheet's elements aren't this window's HTMLElement, so no instanceof.

interface Look {
  /** In points: how tall what's in the sheet is. */
  height: number;
  dark: boolean;
  /** Opens at half the screen and pulls up to all of it. */
  steps: boolean;
  /** Can't be pulled away just now: 'tried' says when someone does. */
  stay: boolean;
  /** #rrggbbaa for a theme with solid panels; '' is glass. */
  fill: string;
  /** For a theme with square corners; left out, the phone's own. */
  radius?: number;
}

interface OrbitSheetPlugin {
  available(): Promise<{ ok: boolean }>;
  show(o: Look): Promise<void>;
  drop(): Promise<void>;
  hold(o: { on: boolean }): Promise<void>;
  cover(o: { on: boolean }): Promise<void>;
  ask(o: { title: string; message?: string; yes: string; no: string; danger: boolean; dark: boolean; rtl: boolean; tint: string }): Promise<{ yes: boolean }>;
  addListener(event: 'closed', fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'tried', fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'step', fn: (e: { tall: boolean }) => void): Promise<PluginListenerHandle>;
}
const OrbitSheet = registerPlugin<OrbitSheetPlugin>('OrbitSheet');
const quiet = () => {};

/** A CSS colour as the browser computes it, in parts: 0–255 and 0–1. */
export function partsOf(color: string): [number, number, number, number] | null {
  const n = color.match(/^rgba?\(([^)]+)\)$/)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return n && n.length >= 3 && n.every(Number.isFinite) ? [n[0], n[1], n[2], n[3] ?? 1] : null;
}
const hex = (p: number[]) => `#${p.map((v, i) => Math.round(i === 3 ? v * 255 : v).toString(16).padStart(2, '0')).join('')}`;

/** What a theme's panels are filled with, or '' where they're glass: Terminal's and Chalkboard's are all but solid. */
export function fillOf(panel: string): string {
  const p = partsOf(panel);
  return p && p[3] >= 0.9 ? hex(p) : '';
}

/** The sheet's corners for how round a theme is (--sq): the phone's own, unless the theme's are squarer. */
export function cornersOf(sq: number): number | undefined {
  return Number.isFinite(sq) && sq < 0.9 ? Math.round(34 * sq) : undefined;
}

// ---- The sheet's window ----

/** The app's root in the sheet's window. */
let root: HTMLElement | null = null;

/** Opens the window and keeps it looking like this one: styles, language, theme and text size. */
function openWindow(app: HTMLElement): HTMLElement | null {
  const win = window.open('', 'orpit-sheet');
  const doc = win?.document;
  if (!win || !doc) return null;
  // Written afresh: a blank window has no doctype and lays out by old rules,
  // and after a reload the one from before is still there, with what it showed.
  doc.open();
  doc.write('<!doctype html><html data-sheet-window><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover"><title>Orpit</title></head><body></body></html>');
  doc.close();

  const copies = new Set<Node>();
  const styles = () => {
    document.head.querySelectorAll<HTMLElement>('link[rel=stylesheet], style').forEach((n) => {
      if (copies.has(n)) return;
      copies.add(n);
      const c = doc.importNode(n, true);
      if (n.tagName === 'LINK') (c as HTMLLinkElement).href = (n as HTMLLinkElement).href;
      doc.head.append(c);
    });
  };
  styles();
  // A theme's fonts and a screen's own styles come later.
  new MutationObserver(styles).observe(document.head, { childList: true });

  const mine = doc.createElement('div');
  doc.body.append(mine);
  const look = () => {
    const from = document.documentElement;
    const to = doc.documentElement;
    to.lang = from.lang;
    to.dir = from.dir;
    to.style.fontSize = from.style.fontSize;
    mine.className = app.className;
    mine.dataset.theme = app.dataset.theme;
    mine.dataset.skin = app.dataset.skin;
    mine.style.setProperty('zoom', app.style.getPropertyValue('zoom'));
  };
  look();
  const looks = new MutationObserver(look);
  looks.observe(app, { attributes: true });
  looks.observe(document.documentElement, { attributes: true });
  installDigitShaper(mine);
  installKeyActivation(doc);
  letDrag(doc);
  // The keyboard came up and took the bottom of the sheet: keep the field
  // being typed in above it. Again a moment later: the keyboard takes its room
  // in two goes, and says so only for the first.
  const keepInView = () => {
    const at = doc.activeElement;
    if (!at || !/^(INPUT|TEXTAREA)$/.test(at.tagName)) return;
    const box = at.getBoundingClientRect();
    if (box.top < 72 || box.bottom > win.innerHeight - 24) at.scrollIntoView({ block: 'center' });
  };
  let later = 0;
  win.addEventListener('resize', () => {
    keepInView();
    clearTimeout(later);
    later = window.setTimeout(keepInView, 200);
  });
  return mine;
}

/** Whether a touch on this drags something of its own, so the sheet must stay put. */
export function dragsItself(el: Element | null): boolean {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    if ((n as HTMLElement).dataset?.ownSwipe !== undefined) return true;
    if (n.tagName === 'INPUT' && (n as HTMLInputElement).type === 'range') return true;
    if (n.ownerDocument.defaultView?.getComputedStyle(n).touchAction === 'none') return true;
  }
  return false;
}

function letDrag(doc: Document): void {
  let on = false;
  const hold = (v: boolean) => {
    if (v !== on) void OrbitSheet.hold({ on: (on = v) }).catch(quiet);
  };
  doc.addEventListener('touchstart', (e) => hold(dragsItself(e.target as Element)), { capture: true, passive: true });
  for (const end of ['touchend', 'touchcancel']) doc.addEventListener(end, () => hold(false), { capture: true, passive: true });
}

let asked: Promise<boolean> | null = null;
/** Whether the phone draws sheets and questions; opens the sheet's window the first time. */
function available(app: HTMLElement): Promise<boolean> {
  if (!isIOS()) return Promise.resolve(false);
  asked ??= OrbitSheet.available().then(
    (r) => {
      if (!r?.ok) return false;
      root = openWindow(app);
      return !!root;
    },
    () => false, // an app build from before the plugin
  );
  return asked;
}

// A reload leaves the sheet up, showing a page that's gone.
if (isIOS()) window.addEventListener('pagehide', () => void OrbitSheet.drop().catch(quiet));

/**
 * Whether the phone draws the sheets. Settled only while none is showing
 * (`idle`), so a sheet never changes hands halfway. `known` once the phone has
 * answered: a link that opens the app on a sheet waits for it.
 */
export function useNativeSheets(idle: boolean): { on: boolean; known: boolean } {
  const [ready, setReady] = useState<boolean | null>(root ? true : isIOS() ? null : false);
  const [on, setOn] = useState(!!ready);
  const asking = useRef(false);
  // Every render until it's asked: the app's root isn't there while it loads.
  useEffect(() => {
    if (asking.current) return;
    const app = document.querySelector<HTMLElement>('.orbit');
    if (!app) return;
    asking.current = true;
    void available(app).then(setReady);
  });
  useEffect(() => {
    if (ready && idle) setOn(true);
  }, [ready, idle]);
  return { on, known: ready === false || on };
}

/** Draws over what's in the sheet, for a message that comes while it's open. */
export const overSheet = (node: React.ReactNode): React.ReactNode => (root ? createPortal(node, root) : null);

/** While the app is locked, nothing of a sheet or a question shows over the lock. */
export function useSheetCover(native: boolean, on: boolean): void {
  useLayoutEffect(() => {
    if (native) void OrbitSheet.cover({ on }).catch(quiet);
  }, [native, on]);
}

interface SheetProps {
  /** Up while true; then it slides away, still showing its content, until `onGone`. */
  on: boolean;
  steps?: boolean;
  /** Holds it up against a pull or a tap outside; `onTried` says there was one. */
  stay?: boolean;
  onTried?: () => void;
  /** Pulled down, or tapped outside. */
  onPulled: () => void;
  onGone: () => void;
  children: React.ReactNode;
}

export function NativeSheet({ on, steps = false, stay = false, onTried, onPulled, onGone, children }: SheetProps) {
  const head = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const latest = useRef({ on, steps, stay, onTried, onPulled, onGone });
  latest.current = { on, steps, stay, onTried, onPulled, onGone };

  // At half the screen what's in it doesn't scroll: a pull up anywhere takes
  // the sheet up instead.
  const [up, setUp] = useState(false);

  const tall = () => (head.current?.offsetHeight ?? 0) + (inner.current?.offsetHeight ?? 0);
  const show = () => {
    if (!root) return Promise.resolve();
    const css = root.ownerDocument.defaultView!.getComputedStyle(inner.current ?? root);
    // Measured inside the app's zoom (lib/textScale); the sheet's size is in points.
    const zoom = parseFloat(root.style.getPropertyValue('zoom')) || 1;
    return OrbitSheet.show({
      // offsetHeight is rounded, so zoomed it can come out a point short.
      height: Math.ceil(zoom === 1 ? tall() : (tall() + 1) * zoom),
      dark: root.dataset.theme === 'dark',
      steps: latest.current.steps,
      stay: latest.current.stay,
      fill: fillOf(paint(root, css.getPropertyValue('--glass-bg-strong'))),
      radius: cornersOf(parseFloat(css.getPropertyValue('--sq'))),
    }).catch(quiet);
  };

  useLayoutEffect(() => {
    if (!on) {
      // Nothing in it keeps the keyboard while it goes.
      (root?.ownerDocument.activeElement as HTMLElement | null)?.blur?.();
      void OrbitSheet.drop()
        .catch(quiet)
        .then(() => {
          if (!latest.current.on) latest.current.onGone();
        });
      return;
    }
    // A sheet whose code is still loading has nothing to measure yet: it opens
    // once there is, or shortly after either way.
    let frame = 0;
    const by = performance.now() + 500;
    const open = () => {
      if (inner.current && inner.current.offsetHeight < 40 && performance.now() < by) {
        frame = requestAnimationFrame(open);
        return;
      }
      void show().then(() => {
        // A field that took focus before the sheet was up has no keyboard yet.
        const at = root?.ownerDocument.activeElement as HTMLElement | null;
        if (!latest.current.on || !at || !/^(INPUT|TEXTAREA)$/.test(at.tagName)) return;
        at.blur();
        at.focus();
      });
    };
    open();
    return () => cancelAnimationFrame(frame);
  }, [on]); // eslint-disable-line react-hooks/exhaustive-deps

  // It changes with what's in it, and with the theme (which one sheet picks).
  useEffect(() => {
    const again = () => {
      if (latest.current.on && tall() >= 40) void show();
    };
    const win = root?.ownerDocument.defaultView as (Window & typeof globalThis) | null | undefined;
    // The sheet's own observer: this window's only looks when this window redraws.
    const sizes = win ? new win.ResizeObserver(again) : null;
    if (head.current) sizes?.observe(head.current);
    if (inner.current) sizes?.observe(inner.current);
    const looks = new MutationObserver(again);
    if (root) looks.observe(root, { attributes: true });
    let live = true;
    const off: PluginListenerHandle[] = [];
    const keep = (h: PluginListenerHandle) => void (live ? off.push(h) : h.remove());
    OrbitSheet.addListener('closed', () => {
      latest.current.onPulled();
      latest.current.onGone();
    }).then(keep, quiet);
    OrbitSheet.addListener('tried', () => latest.current.onTried?.()).then(keep, quiet);
    OrbitSheet.addListener('step', (e) => setUp(e.tall)).then(keep, quiet);
    return () => {
      live = false;
      sizes?.disconnect();
      looks.disconnect();
      off.forEach((h) => void h.remove());
      // Taken away while it's up (a sign-out, say).
      if (latest.current.on) void OrbitSheet.drop().catch(quiet);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (latest.current.on && tall() >= 40) void show();
  }, [steps, stay]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!root) return null;
  return createPortal(
    <div data-lens="sheet" className="native-sheet">
      {/* Room for the phone's own grabber. */}
      <div ref={head} style={{ flex: 'none', paddingTop: 20 }}>
        <div id="sheet-head" />
      </div>
      <div className="native-sheet-body" style={steps && !up ? { overflowY: 'hidden' } : undefined}>
        <div ref={inner}>{children}</div>
      </div>
    </div>,
    root,
  );
}

/** Any CSS colour as the browser computes it. */
function paint(on: HTMLElement, color: string): string {
  const probe = on.ownerDocument.createElement('i');
  probe.style.color = color;
  on.append(probe);
  const out = on.ownerDocument.defaultView!.getComputedStyle(probe).color;
  probe.remove();
  return out;
}

// ---- Questions ----

export interface Question {
  title: string;
  message?: string;
  yes: string;
  no: string;
  danger: boolean;
}

/**
 * Asks in the phone's own box. True while it does; false when the page has to
 * ask by itself.
 */
export function useNativeQuestion(native: boolean, q: Question | null, answer: (yes: boolean) => void): boolean {
  const [failed, setFailed] = useState(false);
  const latest = useRef(answer);
  latest.current = answer;
  const key = q ? JSON.stringify(q) : '';
  useEffect(() => {
    setFailed(false);
    if (!native || !q || !root) return;
    let live = true;
    const css = getComputedStyle(root.ownerDocument.body.firstElementChild ?? root);
    OrbitSheet.ask({ ...q, dark: root.dataset.theme === 'dark', rtl: document.documentElement.dir === 'rtl', tint: hex((partsOf(paint(root, css.getPropertyValue('--indigo'))) ?? [61, 78, 216]).slice(0, 3)) }).then(
      (r) => live && latest.current(!!r?.yes),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [native, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return native && !failed;
}
