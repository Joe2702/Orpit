import type { Recap } from './recap';
import { skipMessage } from './reflection';
import { money0 } from './format';
import { date, inLanguage, num, t, tData, tn, type Lang } from '../i18n';

// The monthly recap as a picture: 1080 × 1920, a story's shape, in English or
// Arabic whatever the app is in, drawn on a canvas so it comes out the same on
// every phone and can be handed to any app as a PNG. Laid out from the reading
// edge, so in Arabic everything mirrors: text from the right, bars filling
// from the right.

export const CARD_W = 1080;
export const CARD_H = 1920;
const M = 80; // the card's margin
const PAD = 40; // inside a section
const GAP = 24; // between sections

// The colours on the card's night sky: the dark theme's shades, which read on it.
const SHADE: Record<string, string> = {
  indigo: '#7d97fb', teal: '#4cc2b2', emerald: '#4dbb8f', amber: '#e5a94e', coral: '#ea8a76', rose: '#f07b8c', purple: '#ab92f5',
  blue: '#91b7ff', pink: '#e57fb4', cyan: '#56bfd8', success: '#4dbb8f', warning: '#e0ac55', danger: '#f2685e',
};
const shade = (c: string) => SHADE[c] ?? SHADE.indigo;

const UI = (ar: boolean) => (ar ? "'Noto Sans Arabic Variable', 'Geist Variable', system-ui, sans-serif" : "'Geist Variable', 'Noto Sans Arabic Variable', system-ui, sans-serif");
const DISPLAY = (ar: boolean) => (ar ? "'Noto Naskh Arabic Variable', 'Noto Naskh Latin', Georgia, serif" : "'Instrument Serif', 'Noto Naskh Arabic Variable', Georgia, serif");

/** The words on the card, worked out in the card's language. */
interface Words {
  kicker: string;
  title: string;
  steps?: { label: string; value: string; unit: string; line: string; source: string };
  money?: { label: string; value: string; line: string | null };
  habits?: { label: string; rows: { name: string; pct: string; frac: number; color: string }[]; more: string | null };
  note?: { label: string; line: string; quote: string };
  reflect: { label: string; value: string; line: string | null };
  footer: string;
}

function words(r: Recap): Words {
  const month = new Date(r.year, r.month, 15);
  const hidden = Math.max(0, r.habits.length - 5);
  const c = r.reflections;
  return {
    kicker: t('Monthly recap'),
    title: date(month, { month: 'long', year: 'numeric' }),
    steps: r.steps
      ? {
          label: t('Steps'),
          value: num(r.steps.total),
          unit: tn(r.steps.avg, 'one a day on average', '{n} a day on average'),
          line: t('More than about {pct}% of people', { pct: r.steps.percentile }),
          source: t('Estimate: your average day against 717,000 people’s phones (Althoff et al., Nature, 2017).'),
        }
      : undefined,
    money: r.money
      ? {
          label: t('Spent'),
          value: money0(r.money.spent),
          line: r.money.topCat ? t('Most on {cat} · {amount}', { cat: tData(r.money.topCat), amount: money0(r.money.topAmount) }) : null,
        }
      : undefined,
    habits: r.habits.length
      ? {
          label: t('Habits done'),
          rows: r.habits.slice(0, 5).map((h) => ({ name: tData(h.name), pct: t('{n}%', { n: h.pct }), frac: h.pct / 100, color: shade(h.color) })),
          more: hidden ? tn(hidden, 'and one more habit', 'and {n} more habits') : null,
        }
      : undefined,
    note: r.note
      ? {
          label: t('Longest note'),
          line: t('{date} · {words}', { date: date(new Date(`${r.note.day}T12:00:00`), { month: 'long', day: 'numeric' }), words: tn(r.note.words, 'one word', '{n} words') }),
          quote: r.note.preview.replace(/\s+/g, ' ').trim(),
        }
      : undefined,
    reflect: {
      label: t('Get better tomorrow'),
      value: c.days ? tn(c.skipped, 'Skipped one day of {days}', 'Skipped {n} days of {days}', { days: c.days }) : t('Starts tonight'),
      line: skipMessage(c),
    },
    footer: t('Made with Orpit'),
  };
}

/** The direction of a piece of text, from its first letter: Arabic (or Hebrew) reads right to left. */
export function textDir(s: string): 'ltr' | 'rtl' {
  const m = s.match(/[A-Za-z\u00C0-\u024F\u0590-\u08FF]/);
  return m && /[\u0590-\u08FF]/.test(m[0]) ? 'rtl' : 'ltr';
}

/** A picture of the recap, as a PNG data URL. */
export async function drawRecapCard(r: Recap, lang: Lang): Promise<string> {
  const ar = lang === 'ar';
  await loadFonts(ar);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  // Everything worked out and drawn in the card's language, in one go.
  await inLanguage(lang, () => paint(ctx, words(r), ar, r.year * 12 + r.month));
  return canvas.toDataURL('image/png');
}

async function loadFonts(ar: boolean): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  const sample = ar ? 'أبج 123' : 'Abc 123';
  const wait = Promise.all([
    document.fonts.load(`400 110px ${DISPLAY(ar)}`, sample),
    document.fonts.load(`700 80px ${UI(ar)}`, sample),
    document.fonts.load(`500 34px ${UI(ar)}`, sample),
  ]).catch(() => undefined);
  // A font that can't be had in a couple of seconds isn't worth the wait.
  await Promise.race([wait, new Promise((ok) => setTimeout(ok, 2500))]);
}

// ---- Drawing --------------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;
interface Section {
  h: number;
  /** Drawn at `y`; `h` stretches it to match the panel beside it. */
  draw: (y: number, h?: number) => void;
}

function paint(ctx: Ctx, w: Words, ar: boolean, seed: number): void {
  ctx.direction = ar ? 'rtl' : 'ltr';
  ctx.textBaseline = 'alphabetic';
  // From the reading edge: x is measured from it, and mirrored in Arabic.
  const X = (x: number) => (ar ? CARD_W - x : x);
  const font = (size: number, weight = 400, display = false) => `${weight} ${size}px ${display ? DISPLAY(ar) : UI(ar)}`;
  const text = (s: string, x: number, y: number, size: number, color: string, o: { weight?: number; display?: boolean; align?: 'start' | 'end' | 'center'; dir?: 'ltr' | 'rtl' } = {}) => {
    ctx.font = font(size, o.weight, o.display);
    ctx.fillStyle = color;
    ctx.textAlign = o.align === 'center' ? 'center' : o.align === 'end' ? (ar ? 'left' : 'right') : ar ? 'right' : 'left';
    // A line in the other script (an English note on an Arabic card) is
    // laid out in its own direction, so its quote marks and ellipsis land
    // where that language puts them; it still starts from the card's edge.
    if (o.dir) ctx.direction = o.dir;
    ctx.fillText(s, o.align === 'center' ? x : X(x), y);
    ctx.direction = ar ? 'rtl' : 'ltr';
  };
  const width = (s: string, size: number, weight = 400, display = false) => {
    ctx.font = font(size, weight, display);
    return ctx.measureText(s).width;
  };
  /** The largest size, down to `min`, at which `s` fits `max` across. */
  const fit = (s: string, size: number, max: number, weight = 700, min = 40, display = false) => {
    while (size > min && width(s, size, weight, display) > max) size -= 4;
    return size;
  };
  /** `s` broken into lines that fit `max`, at most `lines` of them, the last cut with an ellipsis. */
  const wrap = (s: string, size: number, max: number, lines: number, weight = 400, display = false): string[] => {
    const out: string[] = [];
    let cur = '';
    const parts = s.split(/\s+/).filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const next = cur ? `${cur} ${parts[i]}` : parts[i];
      if (width(next, size, weight, display) <= max || !cur) cur = next;
      else {
        out.push(cur);
        cur = parts[i];
        if (out.length === lines) break;
      }
    }
    if (cur && out.length < lines) out.push(cur);
    const used = out.join(' ').split(/\s+/).filter(Boolean).length;
    if (used < parts.length && out.length) {
      let last = out[out.length - 1];
      while (last && width(`${last}…`, size, weight, display) > max) last = last.slice(0, -1);
      out[out.length - 1] = `${last.trimEnd()}…`;
    }
    return out;
  };
  const panel = (x: number, y: number, wd: number, h: number) => {
    ctx.beginPath();
    ctx.roundRect(ar ? CARD_W - x - wd : x, y, wd, h, 40);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.stroke();
  };
  const bar = (x: number, y: number, wd: number, frac: number, color: string) => {
    const left = (bx: number, bw: number) => (ar ? CARD_W - bx - bw : bx);
    ctx.beginPath();
    ctx.roundRect(left(x, wd), y, wd, 14, 7);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fill();
    const f = Math.max(0, Math.min(1, frac));
    if (f > 0) {
      ctx.beginPath();
      ctx.roundRect(left(x, Math.max(14, wd * f)), y, Math.max(14, wd * f), 14, 7);
      ctx.fillStyle = color;
      ctx.fill();
    }
  };

  // ---- The sky ----
  const sky = ctx.createLinearGradient(0, 0, 0, CARD_H);
  sky.addColorStop(0, '#0d1030');
  sky.addColorStop(0.55, '#141447');
  sky.addColorStop(1, '#1d1240');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  const glow = ctx.createRadialGradient(CARD_W * (ar ? 0.15 : 0.85), 120, 0, CARD_W * (ar ? 0.15 : 0.85), 120, 760);
  glow.addColorStop(0, 'rgba(125,151,251,0.42)');
  glow.addColorStop(1, 'rgba(125,151,251,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // A few stars, the same ones every time for the same month.
  let r = seed * 9301 + 49297;
  const rand = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 70; i++) {
    ctx.beginPath();
    ctx.arc(rand() * CARD_W, rand() * CARD_H, rand() * 2.2 + 0.6, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${(0.15 + rand() * 0.45).toFixed(2)})`;
    ctx.fill();
  }
  // An orbit, around the month.
  ctx.save();
  ctx.translate(CARD_W * (ar ? 0.2 : 0.8), 230);
  ctx.rotate(-0.35);
  ctx.beginPath();
  ctx.ellipse(0, 0, 300, 90, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(260, -45, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#e5a94e';
  ctx.fill();
  ctx.restore();

  // ---- The heading ----
  const inner = CARD_W - 2 * M;
  text(w.kicker.toLocaleUpperCase(), M, 160, 32, 'rgba(255,255,255,0.62)', { weight: 600 });
  const titleSize = fit(w.title, 120, inner, 400, 72, true);
  text(w.title, M, 282, titleSize, '#ffffff', { display: true });

  // ---- The sections, measured first so they fit ----
  const top = 336;
  // Where the step estimate comes from, in small print above the footer.
  const source = w.steps ? wrap(w.steps.source, 24, inner, 2) : [];
  const bottom = CARD_H - 150 - source.length * 32;
  const col = (inner - GAP) / 2;

  const statBlock = (x: number, wd: number, label: string, value: string, lines: string[], note: string[]): Section => {
    const h = PAD + 34 + 12 + 76 + lines.length * 46 + note.length * 34 + (note.length ? 12 : 0) + PAD - 8;
    return {
      h,
      draw: (y, tall = h) => {
        panel(x, y, wd, tall);
        let yy = y + PAD + 30;
        text(label, x + PAD, yy, 32, 'rgba(255,255,255,0.62)', { weight: 600 });
        yy += 12 + 74;
        text(value, x + PAD, yy, fit(value, 76, wd - 2 * PAD), '#ffffff', { weight: 700 });
        for (const l of lines) text(l, x + PAD, (yy += 46), 31, 'rgba(255,255,255,0.82)', { weight: 500 });
        if (note.length) yy += 12;
        for (const l of note) text(l, x + PAD, (yy += 34), 24, 'rgba(255,255,255,0.5)');
      },
    };
  };

  const build = (habitRows: number, quoteLines: number): Section[] => {
    const out: Section[] = [];
    // Steps and money side by side when there are both.
    const both = !!w.steps && !!w.money;
    const sw = both ? col : inner;
    const parts: Section[] = [];
    if (w.steps) {
      const lineMax = sw - 2 * PAD;
      parts.push(statBlock(M, sw, w.steps.label, w.steps.value, [...wrap(w.steps.unit, 31, lineMax, 2, 500), ...wrap(w.steps.line, 31, lineMax, 2, 500)], []));
    }
    if (w.money) parts.push(statBlock(both ? M + col + GAP : M, sw, w.money.label, w.money.value, w.money.line ? wrap(w.money.line, 31, sw - 2 * PAD, 2, 500) : [], []));
    if (parts.length === 2) {
      // Side by side, both the height of the taller.
      const h = Math.max(parts[0].h, parts[1].h);
      out.push({ h, draw: (y) => parts.forEach((p) => p.draw(y, h)) });
    } else out.push(...parts);

    if (w.habits) {
      const rows = w.habits.rows.slice(0, habitRows);
      const more = w.habits.more || (w.habits.rows.length > rows.length ? tn(w.habits.rows.length - rows.length, 'and one more habit', 'and {n} more habits') : null);
      const h = PAD + 34 + rows.length * 78 + (more ? 46 : 0) + PAD;
      out.push({
        h,
        draw: (y) => {
          panel(M, y, inner, h);
          let yy = y + PAD + 30;
          text(w.habits!.label, M + PAD, yy, 32, 'rgba(255,255,255,0.62)', { weight: 600 });
          for (const row of rows) {
            yy += 50;
            const pw = width(row.pct, 33, 700);
            text(wrap(row.name, 33, inner - 2 * PAD - pw - 24, 1, 500)[0] ?? '', M + PAD, yy, 33, '#ffffff', { weight: 500 });
            text(row.pct, CARD_W - M - PAD, yy, 33, '#ffffff', { weight: 700, align: 'end' });
            bar(M + PAD, yy + 14, inner - 2 * PAD, row.frac, row.color);
            yy += 28;
          }
          if (more) text(more, M + PAD, (yy += 44), 29, 'rgba(255,255,255,0.6)', { weight: 500 });
        },
      });
    }

    if (w.note && quoteLines > 0) {
      const rtl = textDir(w.note.quote) === 'rtl';
      const quote = wrap(rtl ? `«${w.note.quote}»` : `“${w.note.quote}”`, 38, inner - 2 * PAD, quoteLines, 400, true);
      const h = PAD + 34 + 12 + 40 + quote.length * 48 + PAD;
      out.push({
        h,
        draw: (y) => {
          panel(M, y, inner, h);
          let yy = y + PAD + 30;
          text(w.note!.label, M + PAD, yy, 32, 'rgba(255,255,255,0.62)', { weight: 600 });
          text(w.note!.line, M + PAD, (yy += 52), 33, '#ffffff', { weight: 600 });
          for (const l of quote) text(l, M + PAD, (yy += 48), 38, 'rgba(255,255,255,0.86)', { display: true, dir: rtl ? 'rtl' : 'ltr' });
        },
      });
    }

    const msg = w.reflect.line ? wrap(w.reflect.line, 31, inner - 2 * PAD, 2, 500) : [];
    const rh = PAD + 34 + 12 + 52 + msg.length * 44 + PAD;
    out.push({
      h: rh,
      draw: (y) => {
        panel(M, y, inner, rh);
        let yy = y + PAD + 30;
        text(w.reflect.label, M + PAD, yy, 32, 'rgba(255,255,255,0.62)', { weight: 600 });
        text(w.reflect.value, M + PAD, (yy += 64), fit(w.reflect.value, 48, inner - 2 * PAD), '#ffffff', { weight: 700 });
        for (const l of msg) text(l, M + PAD, (yy += 44), 31, 'rgba(255,255,255,0.82)', { weight: 500 });
      },
    });
    return out;
  };

  // Fewer habit rows, then a shorter quote, until it all fits.
  let sections: Section[] = [];
  const tries: [number, number][] = [[5, 3], [5, 2], [4, 2], [4, 1], [3, 2], [3, 1], [2, 1], [2, 0]];
  for (const [rows, lines] of tries) {
    sections = build(rows, lines);
    if (sections.reduce((a, s) => a + s.h, 0) + GAP * (sections.length - 1) <= bottom - top) break;
  }
  const used = sections.reduce((a, s) => a + s.h, 0);
  // What room is left goes between the sections, up to a point, and the rest above and below.
  const spare = Math.max(0, bottom - top - used - GAP * (sections.length - 1));
  const gap = GAP + Math.min(32, sections.length > 1 ? spare / (sections.length - 1) : 0);
  let y = top + Math.max(0, (bottom - top - used - gap * (sections.length - 1)) / 2) * 0.4;
  for (const s of sections) {
    s.draw(y);
    y += s.h + gap;
  }

  source.forEach((l, i) => text(l, M, CARD_H - 136 - (source.length - 1 - i) * 32, 24, 'rgba(255,255,255,0.5)'));

  // ---- The footer ----
  // A small planet before the words, on their reading side.
  const side = ar ? 1 : -1;
  ctx.beginPath();
  ctx.arc(CARD_W / 2 + side * (width(w.footer, 30, 600) / 2 + 24), CARD_H - 82, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#7d97fb';
  ctx.fill();
  text(w.footer, CARD_W / 2 - side * 8, CARD_H - 72, 30, 'rgba(255,255,255,0.72)', { weight: 600, align: 'center' });
}
