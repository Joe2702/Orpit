import type { Page, PageLook, PageMeta, Stroke } from '../types';
import { PICK_COLORS } from './palette';
import { t, tk } from '../i18n';

// The notes journal ("Notes"): a page of paper for every day.
//
// A page is free writing in a font, size and colour of the person's choosing,
// on white or a pale wash of one of the seven colours, with what they drew on
// it by hand (the pencil and the highlighter) kept as vector strokes. Strokes
// are stored in page units, 1000 across whatever the screen, so a drawing
// keeps its shape on any phone. The rules here mirror server/src/journal.ts,
// which the guest store (lib/guest.ts) stands in for.

export const PAGE_W = 1000;
export const PAGE_MAX_Y = 30000;
export const PAGE_MAX = 20000;
export const MAX_STROKES = 1500;
export const MAX_POINTS = 40000;

export const PAGE_FONTS = [
  { id: 'serif', label: tk('Serif'), css: "'Instrument Serif', 'Noto Naskh Arabic Variable', Georgia, serif" },
  { id: 'sans', label: tk('Sans'), css: "'Geist Variable', 'Geist', 'Noto Sans Arabic Variable', system-ui, sans-serif" },
  { id: 'hand', label: tk('Hand'), css: "'Caveat Variable', 'Aref Ruqaa', cursive" },
  { id: 'mono', label: tk('Mono'), css: "'JetBrains Mono Variable', 'IBM Plex Sans Arabic', ui-monospace, monospace" },
] as const;
export const PAGE_SIZES = [
  { id: 'sm', label: tk('Small') },
  { id: 'md', label: tk('Medium') },
  { id: 'lg', label: tk('Large') },
] as const;
/** Text and pencil colours. */
export const INKS = ['ink', ...PICK_COLORS] as const;
/** Paper colours. */
export const PAPERS = ['white', ...PICK_COLORS] as const;

export const DEFAULT_LOOK: PageLook = { typeface: 'serif', size: 'md', ink: 'ink', paper: 'white' };
/** The colours by name, for a screen reader. */
export const INK_NAMES: Record<string, string> = {
  ink: tk('Ink'), indigo: tk('Indigo'), teal: tk('Teal'), emerald: tk('Green'), amber: tk('Amber'), coral: tk('Coral'), rose: tk('Rose'), purple: tk('Purple'),
};

/** A colour's name, for a screen reader. */
export const colorName = (c: string) => t(INK_NAMES[c] ?? c);

const LOOK_KEY = 'orbit_page_look';
/** The look the last page was given, for the next new one. */
export function lastLook(): PageLook {
  try {
    const v = JSON.parse(localStorage.getItem(LOOK_KEY) || 'null');
    if (!v || typeof v !== 'object') return DEFAULT_LOOK;
    const c = cleanPage('', v);
    return { typeface: c.typeface, size: c.size, ink: c.ink, paper: c.paper };
  } catch {
    return DEFAULT_LOOK;
  }
}
export function keepLook(l: PageLook): void {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(l));
  } catch {
    /* the next page starts plain */
  }
}

// The seven colours as they're printed on paper: their light-theme shades,
// fixed, since paper is always light whatever the app's theme or look.
const HEX: Record<string, string> = {
  ink: '#1f2024',
  indigo: '#3d4ed8',
  teal: '#1f9d8c',
  emerald: '#23926a',
  amber: '#c98420',
  coral: '#d9654e',
  rose: '#cf4a5f',
  purple: '#7c55d6',
};

/** A colour of ink on paper. */
export const inkHex = (c: string): string => HEX[c] ?? HEX.ink;

/** `hex` mixed into white: `amount` 0 is white, 1 is the colour. */
export function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const mix = (v: number) => Math.round(255 + (v - 255) * amount);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => mix(v).toString(16).padStart(2, '0')).join('')}`;
}

/** The paper itself: white, or a pale wash of one of the seven. */
export const paperHex = (p: string): string => (p === 'white' || !HEX[p] ? '#ffffff' : tint(HEX[p], 0.1));
/** The dots of the grid, a shade darker than the paper. */
export const dotHex = (p: string): string => (p === 'white' || !HEX[p] ? '#c9cbd2' : tint(HEX[p], 0.42));

export const fontCss = (f: string): string => (PAGE_FONTS.find((x) => x.id === f) ?? PAGE_FONTS[0]).css;

let fontsAsked = false;
/** The handwriting and typewriter faces are only fetched once a page wants them. */
export function loadPageFonts(typeface: string): void {
  if (fontsAsked || (typeface !== 'hand' && typeface !== 'mono')) return;
  fontsAsked = true;
  void Promise.all([
    import('@fontsource-variable/caveat'),
    import('@fontsource/aref-ruqaa/arabic-400.css'),
    import('@fontsource-variable/jetbrains-mono'),
    import('@fontsource/ibm-plex-sans-arabic/arabic-400.css'),
  ]).catch(() => (fontsAsked = false));
}

const pick = <T extends string>(v: unknown, from: readonly T[], def: T): T => (typeof v === 'string' && (from as readonly string[]).includes(v) ? (v as T) : def);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Strokes kept as far as they make sense, within the limits (as the server keeps them). */
export function cleanStrokes(v: unknown): Stroke[] {
  if (!Array.isArray(v)) return [];
  const out: Stroke[] = [];
  let points = 0;
  for (const s of v.slice(0, MAX_STROKES)) {
    if (!s || typeof s !== 'object') continue;
    const raw = (s as { p?: unknown }).p;
    if (!Array.isArray(raw) || raw.length < 2) continue;
    const t = (s as { t?: unknown }).t === 'hl' ? 'hl' : 'pen';
    const p: number[] = [];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const x = Number(raw[i]);
      const y = Number(raw[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      p.push(Math.round(clamp(x, 0, PAGE_W)), Math.round(clamp(y, 0, PAGE_MAX_Y)));
    }
    if (!p.length) continue;
    if (points + p.length / 2 > MAX_POINTS) break;
    points += p.length / 2;
    const w = Number((s as { w?: unknown }).w);
    out.push({ t, c: pick((s as { c?: unknown }).c, INKS, t === 'hl' ? 'amber' : 'ink'), w: Number.isFinite(w) ? clamp(Math.round(w * 10) / 10, 1, 60) : t === 'hl' ? 24 : 4, p });
  }
  return out;
}

/** A page as it's saved: known choices only, text cut to length, trailing blank lines dropped. */
export function cleanPage(day: string, b: Partial<Page>, now = Date.now()): Page {
  return {
    day,
    body: typeof b.body === 'string' ? b.body.replace(/\r\n?/g, '\n').slice(0, PAGE_MAX).replace(/\s+$/, '') : '',
    typeface: pick(b.typeface, PAGE_FONTS.map((f) => f.id), 'serif'),
    size: pick(b.size, PAGE_SIZES.map((f) => f.id), 'md'),
    ink: pick(b.ink, INKS, 'ink'),
    paper: pick(b.paper, PAPERS, 'white'),
    strokes: cleanStrokes(b.strokes),
    ts: now,
  };
}

/** Nothing written and nothing drawn: not kept. */
export const isBlank = (p: Pick<Page, 'body' | 'strokes'>): boolean => !p.body.trim() && !p.strokes.length;

export const wordCount = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** The outline the list of notes shows, as the server makes it. */
export function pageMeta(p: Page): PageMeta {
  return {
    day: p.day, typeface: p.typeface, size: p.size, ink: p.ink, paper: p.paper,
    chars: p.body.length, words: wordCount(p.body), preview: p.body.trim().slice(0, 90), marks: p.strokes.length, ts: p.ts,
  };
}

// ---- Drawing ------------------------------------------------------------------

/**
 * Fewer points for the same line (Ramer–Douglas–Peucker): a finger or an
 * Apple Pencil reports a point every few milliseconds, most of them on a
 * straight run. `tol` is in page units; half a unit is invisible on a phone.
 */
export function simplify(p: number[], tol = 0.6): number[] {
  const n = p.length / 2;
  if (n <= 2) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let far = -1, best = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((p[i * 2] - ax) * dy - (p[i * 2 + 1] - ay) * dx) / len;
      if (d > best) {
        best = d;
        far = i;
      }
    }
    if (far >= 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}

/** A smooth SVG path through a stroke's points: quadratic curves through the midpoints. */
export function strokePath(p: number[]): string {
  if (p.length < 4) return p.length === 2 ? `M${p[0]} ${p[1]}h0.01` : '';
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i + 2 < p.length; i += 2) {
    const mx = (p[i] + p[i + 2]) / 2;
    const my = (p[i + 1] + p[i + 3]) / 2;
    d += `Q${p[i]} ${p[i + 1]} ${mx} ${my}`;
  }
  return `${d}L${p[p.length - 2]} ${p[p.length - 1]}`;
}

/** Whether a stroke passes within `r` page units of (x, y): what the eraser takes. */
export function strokeNear(s: Stroke, x: number, y: number, r: number): boolean {
  const reach = r + s.w / 2;
  const p = s.p;
  if (p.length === 2) return Math.hypot(p[0] - x, p[1] - y) <= reach;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= reach) return true;
  }
  return false;
}

/** How far down the page anything is drawn, in page units. */
export const inkBottom = (strokes: Stroke[]): number => strokes.reduce((m, s) => { for (let i = 1; i < s.p.length; i += 2) m = Math.max(m, s.p[i] + s.w); return m; }, 0);

/**
 * How long the paper should be after scrolling down it, in px: another sheet
 * (most of a screen) once the end is near, up to as far down as a page can be
 * drawn on. `left` is how much there still is to scroll.
 */
export const morePaper = (h: number, left: number, screen: number, max: number): number => (left < screen * 0.4 ? Math.max(h, Math.min(max, h + screen * 0.9)) : h);

// ---- The folders ----------------------------------------------------------------

/** Notes → year → month → day: the years that have pages, newest first, each with its months. */
export function pageTree(pages: PageMeta[]): { year: number; months: { month: number; pages: PageMeta[] }[] }[] {
  const years = new Map<number, Map<number, PageMeta[]>>();
  for (const p of pages) {
    const y = Number(p.day.slice(0, 4));
    const m = Number(p.day.slice(5, 7)) - 1;
    if (!years.has(y)) years.set(y, new Map());
    const months = years.get(y)!;
    if (!months.has(m)) months.set(m, []);
    months.get(m)!.push(p);
  }
  return [...years.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, months]) => ({
      year,
      months: [...months.entries()].sort((a, b) => b[0] - a[0]).map(([month, list]) => ({ month, pages: list.sort((a, b) => (a.day < b.day ? 1 : -1)) })),
    }));
}

// ---- Pages kept on this phone ----------------------------------------------------

// The state carries only each page's outline, so a page opened once is kept
// here too, and can be read again (and written in) with no connection. The
// newest few are kept, and all of them go at sign-out with the rest of the
// account's copy.
const CACHE = 'orbit_page:';
/** { day: ts } for every page kept, so keeping one more doesn't mean reading them all. */
const INDEX = 'orbit_pages_kept';
const KEEP = 30;

function index(): Record<string, number> {
  try {
    const v = JSON.parse(localStorage.getItem(INDEX) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export function cachedPage(day: string): Page | null {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE + day) || 'null');
    return v && typeof v === 'object' && v.day === day ? cleanPage(day, v, Number(v.ts) || 0) : null;
  } catch {
    return null;
  }
}

export function cachePage(p: Page): void {
  try {
    localStorage.setItem(CACHE + p.day, JSON.stringify(p));
    const kept = { ...index(), [p.day]: p.ts };
    const days = Object.keys(kept).sort((a, b) => kept[b] - kept[a]);
    for (const d of days.slice(KEEP)) {
      localStorage.removeItem(CACHE + d);
      delete kept[d];
    }
    localStorage.setItem(INDEX, JSON.stringify(kept));
  } catch {
    /* full: the page is still on the server */
  }
}

export function uncachePage(day: string): void {
  try {
    localStorage.removeItem(CACHE + day);
    const kept = index();
    delete kept[day];
    localStorage.setItem(INDEX, JSON.stringify(kept));
  } catch {
    /* nothing kept */
  }
}

/** At sign-out: no page stays for whoever signs in next. */
export function forgetPages(): void {
  try {
    const all: string[] = [INDEX];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(CACHE)) all.push(k);
    }
    all.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* nothing kept */
  }
}
