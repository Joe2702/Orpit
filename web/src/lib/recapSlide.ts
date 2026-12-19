import type { PageLook } from '../types';
import type { Recap } from './recap';
import { CARD_H, CARD_W, DISPLAY, UI, loadFonts, textDir } from './recapCard';
import { dotHex, fontCss, inkHex, paperHex } from './pages';
import { skipMessage } from './reflection';
import { money0 } from './format';
import { date, getLang, num, t, tData, tn } from '../i18n';

// One slide of the monthly recap's story (screens/RecapStory.tsx) as a picture
// of its own, for sharing just that one: the same colour, words and figure,
// without the story's buttons and bars, in a story's shape.

export type SlideKey = 'intro' | 'steps' | 'crowd' | 'money' | 'top' | 'habits' | 'note' | 'reflect' | 'card';

/** Each slide's colour, one of the seven, deepened so white reads on it. */
const COLOUR: Record<SlideKey, string> = {
  intro: 'indigo', steps: 'teal', crowd: 'emerald', money: 'amber', top: 'coral', habits: 'purple', note: 'rose', reflect: 'indigo', card: 'purple',
};
export function slideGround(k: SlideKey): string {
  const n = parseInt(inkHex(COLOUR[k]).slice(1), 16);
  const to = [7, 7, 15];
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v * 0.72 + to[i] * 0.28).toString(16).padStart(2, '0')).join('')}`;
}

export const slideTitle = (k: SlideKey): string =>
  ({
    intro: t('Your month in Orpit'), steps: t('Your steps'), crowd: t('Your steps'), money: t('You spent'), top: t('Most of it went on'),
    habits: t('Habits done'), note: t('Longest note'), reflect: t('Get better tomorrow'), card: t('Monthly recap'),
  })[k];

const GOLD = '#ffd27a';
const SOFT = 'rgba(255,255,255,0.86)';
const MAX = CARD_W - 2 * 96;

/** A PNG of the slide, as a data URL. `look` is the note's own page. */
export async function drawSlide(r: Recap, k: SlideKey, look?: Pick<PageLook, 'typeface' | 'ink' | 'paper'>): Promise<string> {
  const ar = getLang() === 'ar';
  await loadFonts(ar);
  if (k === 'note' && r.note && look) await document.fonts?.load?.(`400 60px ${fontCss(look.typeface)}`, r.note.preview).catch(() => undefined);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  paint(ctx, r, k, ar, look);
  return canvas.toDataURL('image/png');
}

function paint(ctx: CanvasRenderingContext2D, r: Recap, k: SlideKey, ar: boolean, look?: Pick<PageLook, 'typeface' | 'ink' | 'paper'>): void {
  const mid = CARD_W / 2;
  ctx.direction = ar ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  const face = (size: number, weight: number, family = UI(ar)) => (ctx.font = `${weight} ${size}px ${family}`);
  const wide = (s: string) => ctx.measureText(s).width;
  const centre = (s: string, y: number, size: number, o: { weight?: number; display?: boolean; color?: string; max?: number; min?: number } = {}) => {
    const family = o.display ? DISPLAY(ar) : UI(ar);
    let z = size;
    face(z, o.weight ?? (o.display ? 400 : 600), family);
    while (z > (o.min ?? 40) && wide(s) > (o.max ?? MAX)) face((z -= 4), o.weight ?? (o.display ? 400 : 600), family);
    ctx.textAlign = 'center';
    ctx.fillStyle = o.color ?? '#fff';
    ctx.fillText(s, mid, y);
  };
  /** `s` in lines that fit, in the face already set. */
  const wrap = (s: string, max: number, most: number): string[] => {
    const out: string[] = [];
    let cur = '';
    for (const w of s.split(/\s+/).filter(Boolean)) {
      const next = cur ? `${cur} ${w}` : w;
      if (!cur || wide(next) <= max) cur = next;
      else {
        out.push(cur);
        cur = w;
      }
    }
    if (cur) out.push(cur);
    if (out.length > most) {
      out.length = most;
      out[most - 1] = `${out[most - 1].replace(/…$/, '')}…`;
    }
    return out;
  };
  const block = (s: string, y: number, size: number, gap: number, o: { weight?: number; display?: boolean; color?: string; most?: number } = {}) => {
    face(size, o.weight ?? (o.display ? 400 : 500), o.display ? DISPLAY(ar) : UI(ar));
    ctx.textAlign = 'center';
    ctx.fillStyle = o.color ?? '#fff';
    const lines = wrap(s, MAX, o.most ?? 3);
    lines.forEach((l, i) => ctx.fillText(l, mid, y + i * gap));
    return y + (lines.length - 1) * gap;
  };
  const ring = (y: number, frac: number, inside: string) => {
    const R = 230;
    ctx.lineWidth = 42;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(mid, y, R, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mid, y, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.01, Math.min(1, frac)));
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    centre(inside, y + 42, 124, { display: true, max: 330 });
  };

  // ---- The ground, with the story's orbits ----
  ctx.fillStyle = slideGround(k);
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const [gx, gy] = ar ? [240, 1480] : [840, 1480];
  const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, 760);
  glow.addColorStop(0, 'rgba(255,255,255,0.18)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(255,255,255,0.15)';
  for (const R of [560, 920]) {
    ctx.beginPath();
    ctx.arc(gx, gy, R, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(gx + (ar ? 1 : -1) * 560 * Math.cos(0.2), gy + 560 * Math.sin(0.2), 24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,210,122,0.5)';
  ctx.fill();

  const month = date(new Date(r.year, r.month, 15), { month: 'long', year: 'numeric' });
  centre(month, 210, 44, { color: SOFT });

  // ---- The slide ----
  if (k === 'intro') {
    centre(slideTitle(k), 840, 64);
    centre(month, 1030, 170, { display: true });
  } else if (k === 'steps' && r.steps) {
    centre(slideTitle(k), 800, 64);
    centre(num(r.steps.total), 1040, 250, { display: true, min: 110 });
    centre(tn(r.steps.avg, 'one a day on average', '{n} a day on average'), 1170, 56, { weight: 500, color: SOFT });
  } else if (k === 'crowd' && r.steps) {
    const p = r.steps.percentile;
    const end = block(t('You walked more than about {pct}% of people', { pct: p }), 500, 112, 128, { display: true });
    const D = 46, G = 24;
    const left = mid - (10 * D + 9 * G) / 2;
    for (let i = 0; i < 100; i++) {
      // Filled from the bottom row up.
      const n = 99 - i;
      const col = i % 10;
      const x = left + (ar ? 9 - col : col) * (D + G) + D / 2;
      const y = end + 130 + Math.floor(i / 10) * (D + G);
      if (n === p) {
        ctx.beginPath();
        ctx.arc(x, y, D / 2 + 11, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,210,122,0.4)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(x, y, D / 2, 0, Math.PI * 2);
      ctx.fillStyle = n === p ? GOLD : n < p ? '#fff' : 'rgba(255,255,255,0.24)';
      ctx.fill();
    }
    block(t('Estimate: your average day against 717,000 people’s phones (Althoff et al., Nature, 2017).'), end + 130 + 10 * (D + G) + 50, 34, 48, { color: SOFT });
  } else if (k === 'money' && r.money) {
    centre(slideTitle(k), 830, 64);
    centre(money0(r.money.spent), 1070, 250, { display: true, min: 100 });
  } else if (k === 'top' && r.money?.topCat) {
    centre(slideTitle(k), 520, 64);
    centre(tData(r.money.topCat), 690, 160, { display: true, min: 80 });
    const frac = r.money.topAmount / r.money.spent;
    ring(1040, frac, t('{n}%', { n: Math.round(frac * 100) }));
    centre(money0(r.money.topAmount), 1430, 64, { weight: 500, color: SOFT });
  } else if (k === 'habits') {
    const rows = r.habits.slice(0, 5);
    const more = r.habits.length - rows.length;
    let y = 960 - (rows.length * 170) / 2;
    centre(slideTitle(k), y - 120, 120, { display: true });
    const x0 = (CARD_W - MAX) / 2;
    for (const h of rows) {
      face(52, 600);
      const pct = t('{n}%', { n: h.pct });
      const pw = wide(pct);
      let name = tData(h.name);
      if (wide(name) > MAX - pw - 40) {
        while (name && wide(`${name}…`) > MAX - pw - 40) name = name.slice(0, -1);
        name = `${name.trimEnd()}…`;
      }
      ctx.fillStyle = '#fff';
      ctx.textAlign = ar ? 'right' : 'left';
      ctx.fillText(name, ar ? x0 + MAX : x0, y);
      ctx.textAlign = ar ? 'left' : 'right';
      ctx.fillText(pct, ar ? x0 : x0 + MAX, y);
      const bar = (w: number, c: string) => {
        ctx.beginPath();
        ctx.roundRect(ar ? x0 + MAX - w : x0, y + 28, w, 30, 15);
        ctx.fillStyle = c;
        ctx.fill();
      };
      bar(MAX, 'rgba(255,255,255,0.2)');
      if (h.pct > 0) bar(Math.max(30, (MAX * h.pct) / 100), '#fff');
      y += 170;
    }
    if (more > 0) centre(tn(more, 'and one more habit', 'and {n} more habits'), y + 20, 48, { weight: 500, color: SOFT });
  } else if (k === 'note' && r.note) {
    const own = look ?? { typeface: 'serif', ink: 'ink', paper: 'white' };
    centre(slideTitle(k), 560, 64);
    const W = 820;
    face(66, 400, fontCss(own.typeface));
    const lines = wrap(r.note.preview, W - 144, 6);
    const H = lines.length * 98 + 150;
    const top = 980 - H / 2;
    ctx.save();
    ctx.translate(mid, 980);
    ctx.rotate(-0.05);
    ctx.translate(-mid, -980);
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = 80;
    ctx.shadowOffsetY = 40;
    ctx.beginPath();
    ctx.roundRect(mid - W / 2, top, W, H, 48);
    ctx.fillStyle = paperHex(own.paper);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.clip();
    ctx.fillStyle = dotHex(own.paper);
    for (let x = mid - W / 2 + 30; x < mid + W / 2; x += 58)
      for (let y = top + 30; y < top + H; y += 58) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    const rtl = textDir(r.note.preview) === 'rtl';
    ctx.direction = rtl ? 'rtl' : 'ltr';
    ctx.textAlign = rtl ? 'right' : 'left';
    ctx.fillStyle = inkHex(own.ink);
    face(66, 400, fontCss(own.typeface));
    lines.forEach((l, i) => ctx.fillText(l, rtl ? mid + W / 2 - 72 : mid - W / 2 + 72, top + 138 + i * 98));
    ctx.restore();
    ctx.direction = ar ? 'rtl' : 'ltr';
    centre(
      t('{date} · {words}', { date: date(new Date(`${r.note.day}T12:00:00`), { month: 'long', day: 'numeric' }), words: tn(r.note.words, 'one word', '{n} words') }),
      980 + H / 2 + 150, 52, { weight: 500, color: SOFT }
    );
  } else if (k === 'reflect') {
    const c = r.reflections;
    centre(slideTitle(k), 560, 64);
    ring(930, c.days ? c.written / c.days : 0, `${num(c.written)}/${num(c.days)}`);
    const end = block(tn(c.skipped, 'Skipped one day of {days}', 'Skipped {n} days of {days}', { days: c.days }), 1320, 56, 74, { weight: 600 });
    const said = skipMessage(c);
    if (said) block(said, end + 92, 50, 68, { color: SOFT });
  }

  // ---- The footer ----
  const made = t('Made with Orpit');
  face(38, 600);
  const side = ar ? 1 : -1;
  ctx.beginPath();
  ctx.arc(mid + side * (wide(made) / 2 + 28), CARD_H - 133, 12, 0, Math.PI * 2);
  ctx.fillStyle = GOLD;
  ctx.fill();
  centre(made, CARD_H - 120, 38, { color: SOFT });
}
