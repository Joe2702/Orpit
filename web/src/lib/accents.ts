import type { SkinId } from './skins';

// The accent of every theme, as one hue that light and dark share (audit
// VIS-10). Apple's system colours work this way: systemIndigo keeps its hue
// from light to dark and only gets lighter and a little less vivid. Orpit's
// dark accent used to drift from royal blue to periwinkle, so the same Save
// button looked like two brands.
//
// The values are kept here in OKLCH, where lightness and chroma move without
// shifting the hue. theme.css and skins.css ship the hex they make, because
// WebViews older than Chrome 111 can't read oklch(); __tests__/accents.test.ts
// fails if the two drift apart, and checks each pair's contrast. To change an
// accent, change it here and paste accentHex()'s output into the CSS.
//
// Themes that are always light or always dark ship only that half; the other
// half is worked out too, so the theme can follow Appearance later without a
// new colour being picked by eye.

export interface Tone {
  /** OKLCH lightness, 0–1. */
  l: number;
  /** OKLCH chroma. */
  c: number;
  /** The ink written on the accent (--on-accent), 4.5:1 or better. */
  on: string;
}

export interface Accent {
  /** OKLCH hue in degrees, the same in light and dark. */
  hue: number;
  light: Tone;
  dark: Tone;
}

export const ACCENTS: Record<SkinId, Accent> = {
  classic: { hue: 271.1, light: { l: 0.501, c: 0.21, on: '#ffffff' }, dark: { l: 0.7, c: 0.15, on: '#0c0c0f' } },
  terminal: { hue: 145.8, light: { l: 0.52, c: 0.15, on: '#ffffff' }, dark: { l: 0.842, c: 0.164, on: '#04120a' } },
  kawaii: { hue: 358.9, light: { l: 0.644, c: 0.188, on: '#2b0f1f' }, dark: { l: 0.72, c: 0.15, on: '#0c0c0f' } },
  notebook: { hue: 266.5, light: { l: 0.433, c: 0.177, on: '#ffffff' }, dark: { l: 0.7, c: 0.14, on: '#0c0c0f' } },
  calm: { hue: 161.5, light: { l: 0.583, c: 0.08, on: '#08140e' }, dark: { l: 0.72, c: 0.09, on: '#0c0c0f' } },
  chalk: { hue: 98.2, light: { l: 0.52, c: 0.11, on: '#ffffff' }, dark: { l: 0.909, c: 0.127, on: '#22352a' } },
};

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

/** Linear sRGB for an OKLCH colour (Björn Ottosson's OKLab matrices); may fall outside 0–1. */
function linearRgb(l: number, c: number, h: number): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ];
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/**
 * An OKLCH colour as sRGB hex. A colour the screen can't show keeps its
 * lightness and hue and gives up chroma until it fits, so a hue never shifts
 * to stay in gamut.
 */
export function oklchToHex(l: number, c: number, h: number): string {
  let rgb = linearRgb(l, c, h);
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = c;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(linearRgb(l, mid, h))) lo = mid;
      else hi = mid;
    }
    rgb = linearRgb(l, lo, h);
  }
  return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, toGamma(v))) * 255).toString(16).padStart(2, '0')).join('');
}

/** An sRGB hex colour as OKLCH: [lightness, chroma, hue in degrees]. */
export function hexToOklch(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255));
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const l = 0.2104542553 * L + 0.793617785 * M - 0.0040720468 * S;
  const A = 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S;
  const B = 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S;
  const h = (Math.atan2(B, A) * 180) / Math.PI;
  return [l, Math.hypot(A, B), h < 0 ? h + 360 : h];
}

/** The hex a theme's accent ships as, in light or dark. */
export const accentHex = (id: SkinId, mode: 'light' | 'dark'): string => {
  const a = ACCENTS[id];
  return oklchToHex(a[mode].l, a[mode].c, a.hue);
};
