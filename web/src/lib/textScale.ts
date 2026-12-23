import { Capacitor, registerPlugin } from '@capacitor/core';

// Text size that follows the phone.
//
// The phone's own text size (Android's font scale; Dynamic Type on iOS) times
// the in-app choice, which is relative to it: Default, where everyone new
// starts, is a little smaller than the rest of the phone, Large matches it,
// and the last two are larger. A value saved when the picker was absolute
// (0.9 to 1.2 of a fixed size) keeps its number and now reads as "this much
// more than the phone", which is what someone who picked it with their phone
// at 100% was asking for.
//
// It's applied in two layers. CSS zoom on the app root scales everything,
// layout included, but every point of zoom takes width from the layout, so it
// only goes as far as leaves the layout 320 CSS px wide, the narrowest phone
// the screens are built for. The rest goes into the root font size, which
// only the rem-based type ramp (theme.css) follows: text keeps growing while
// the layout keeps its width.

/** The range the two together may reach. */
export const TEXT_MIN = 0.85;
export const TEXT_MAX = 1.6;
/** The narrowest layout, in CSS px, that zoom may leave. */
export const MIN_LAYOUT = 320;

/** The in-app steps, relative to the phone. */
export const TEXT_CHOICES = [0.9, 1, 1.1, 1.2] as const;
/** Where someone new starts (the server's column default is the same), and the size of the pages before sign-in. */
export const TEXT_DEFAULT = TEXT_CHOICES[0];

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const sane = (v: unknown, fallback = 1) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback);

/** The phone's scale times the in-app choice, within TEXT_MIN–TEXT_MAX. */
export function effectiveScale(phone: number, choice: number): number {
  return clamp(sane(phone) * sane(choice), TEXT_MIN, TEXT_MAX);
}

/**
 * Split a scale into zoom on the app root and the root font size (a factor
 * of the browser's default). zoom × root = scale.
 */
export function splitScale(scale: number, viewportWidth: number): { zoom: number; root: number } {
  const s = sane(scale);
  const cap = Math.max(1, sane(viewportWidth, MIN_LAYOUT) / MIN_LAYOUT);
  const zoom = Math.min(s, cap);
  return { zoom, root: s / zoom };
}

/** The step a saved value shows as selected: the nearest one. */
export function choiceIndex(saved: number | null | undefined): number {
  const v = sane(saved);
  let best = 0;
  TEXT_CHOICES.forEach((c, i) => {
    if (Math.abs(c - v) < Math.abs(TEXT_CHOICES[best] - v)) best = i;
  });
  return best;
}

/** "130%" — how the phone's size is shown. */
export const percent = (scale: number) => `${Math.round(sane(scale) * 100)}%`;

/** Apply a split to the page: zoom on the app root, the rest on <html>. */
export function applyScale(root: HTMLElement | null, html: HTMLElement, { zoom, root: rootFont }: { zoom: number; root: number }): void {
  if (root) root.style.setProperty('zoom', zoom === 1 ? '' : String(Number(zoom.toFixed(4))));
  // A percentage, so on the web 1rem keeps following the browser's own
  // font-size setting.
  html.style.fontSize = Math.abs(rootFont - 1) < 0.001 ? '' : `${Number((rootFont * 100).toFixed(2))}%`;
}

interface OrbitTextPlugin {
  fontScale(): Promise<{ fontScale: number }>;
}
const OrbitText = registerPlugin<OrbitTextPlugin>('OrbitText');

/**
 * The phone's text size as a factor (1 = 100%), from the OrbitText plugin.
 * Android's also stops the WebView scaling text on its own. iOS's maps the
 * Dynamic Type size (UIApplication.preferredContentSizeCategory) to the body
 * text's point size over its default 17 (ios/App/App/Plugins/OrbitText.swift):
 * WKWebView doesn't follow it by itself. On the web it's 1: rem already
 * follows the browser's setting.
 */
export async function phoneScale(): Promise<number> {
  if (!Capacitor.isNativePlatform()) return 1;
  let v = 1;
  try {
    const r = await OrbitText.fontScale();
    v = sane(r?.fontScale);
  } catch {
    // An app build from before the plugin: the phone's size isn't known, so 100%
  }
  try {
    localStorage.setItem(PHONE_KEY, String(v));
  } catch {
    /* private mode: the first frame just starts at 100% */
  }
  return v;
}

const PHONE_KEY = 'orpit_phone_text';

/**
 * The phone's scale as last read, for the first frame: the bridge answers
 * a moment after launch, and starting at 100% made the text jump.
 */
export function lastPhoneScale(): number {
  try {
    return sane(Number(localStorage.getItem(PHONE_KEY)));
  } catch {
    return 1;
  }
}

const CHOICE_KEY = 'orpit_text_choice';

/** Keep the account's choice on the phone, for the next launch's first frame. */
export function rememberChoice(choice: number): void {
  try {
    localStorage.setItem(CHOICE_KEY, String(choice));
  } catch {
    /* private mode: the first frame just starts at 100% */
  }
}

/**
 * The choice to use until the account has loaded, so its text doesn't jump.
 * With none kept, whoever is signed in has been since before new accounts
 * started smaller, when it was 1.
 */
export function lastChoice(): number {
  try {
    return sane(Number(localStorage.getItem(CHOICE_KEY)));
  } catch {
    return 1;
  }
}
