import { Capacitor, SystemBars, SystemBarsStyle, registerPlugin } from '@capacitor/core';

// The phone's status bar and Android's gesture or button bar: light or dark
// icons to suit what's behind them, and on Android the colour of the strips
// themselves, for phones whose WebView keeps the page inside the bars
// (android OrbitBars.java).

interface OrbitBarsPlugin {
  setColor(o: { color: string; keep: boolean }): Promise<void>;
}
const OrbitBars = registerPlugin<OrbitBarsPlugin>('OrbitBars');

/** Welcome, the tour and the full-screen covers are these in every theme. */
export const COVER = { welcome: '#06060a', intro: '#07070a', cover: '#0c0c0f' } as const;
export type Cover = keyof typeof COVER;

/** What's on screen under the bars: one of the dark covers, or the theme. */
export function coverOf(s: { locked: boolean; intro: boolean; report: boolean; authed: boolean; screen: string }): Cover | null {
  if (s.authed && s.locked) return 'cover';
  if (s.intro) return 'intro';
  if (s.report) return 'cover';
  return !s.authed && s.screen === 'welcome' ? 'welcome' : null;
}

// What a sheet or a question lays over the app: --panel-dim in theme.css.
const DIM = [0, 0, 0];
const DIM_BY = 0.2;

/** A colour as it looks under so many dimming layers. */
export function dimmed(hex: string, layers: number): string {
  const part = (i: number) => {
    let v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
    for (let n = 0; n < layers; n++) v = v * (1 - DIM_BY) + DIM[i] * DIM_BY;
    return Math.round(v).toString(16).padStart(2, '0');
  };
  return `#${part(0)}${part(1)}${part(2)}`;
}

/** `layers`: how many sheets and questions are dimming the app right now. */
export function paintBars(dark: boolean, cover: Cover | null, layers = 0): void {
  if (!Capacitor.isNativePlatform()) return;
  SystemBars.setStyle({ style: dark ? SystemBarsStyle.Dark : SystemBarsStyle.Light }).catch(() => {});
  if (Capacitor.getPlatform() !== 'android') return;
  const root = document.querySelector('.orbit');
  const color = cover ? COVER[cover] : root ? getComputedStyle(root).getPropertyValue('--bg').trim() : '';
  // The next launch starts from the kept colour, so never from a dimmed one.
  if (/^#[0-9a-f]{6}$/i.test(color)) OrbitBars.setColor({ color: dimmed(color, layers), keep: layers === 0 }).catch(() => {});
}
