import express from 'express';
import { query, one } from './db.js';
import { requireAuth } from './auth.js';
import { wrapper } from './wrap.js';
import { buildState } from './state.js';

// The two things written rather than logged: the evening reflection ("Get
// better tomorrow") and the notes journal's pages. Both are one row per day,
// keyed by the person's own calendar day, and both are saved whole with a PUT,
// so the phone can send the same save again after a lost connection and get
// the same result.
//
// The rules mirror web/src/lib/pages.ts and the guest store (lib/guest.ts);
// the duplication is deliberate, as the server can't trust what a phone sent.

export const journalRouter = express.Router();

const wrap = wrapper('[journal]');

// ---- The shared vocabulary ----------------------------------------------------

/** The seven colours anyone can pick (web/src/lib/palette.ts). */
const PICK = ['indigo', 'teal', 'emerald', 'amber', 'coral', 'rose', 'purple'];
export const FONTS = ['serif', 'sans', 'hand', 'mono'];
export const SIZES = ['sm', 'md', 'lg'];
/** Text and pencil colours: near-black ink, or one of the seven. */
export const INKS = ['ink', ...PICK];
/** Paper: white, or a pale wash of one of the seven. */
export const PAPERS = ['white', ...PICK];

export const SUMMARY_MAX = 140;
export const REFLECTION_MAX = 2000;
export const PAGE_MAX = 20000;
/** Page units across: strokes are stored at this width whatever the screen. */
export const PAGE_W = 1000;
export const PAGE_MAX_Y = 30000;
export const MAX_STROKES = 1500;
export const MAX_POINTS = 40000;

export interface Stroke {
  /** pen: the pencil; hl: the highlighter. */
  t: 'pen' | 'hl';
  c: string;
  w: number;
  /** x0, y0, x1, y1, …: whole page units. */
  p: number[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day, not too far ahead: the phone's today can be the server's tomorrow. */
export function dayOk(v: unknown): v is string {
  if (typeof v !== 'string' || !DAY.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return false;
  return d.getTime() > Date.UTC(1990, 0, 1) && d.getTime() < Date.now() + 2 * 86_400_000;
}

const clean = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
const pick = (v: unknown, from: string[], def: string): string => (typeof v === 'string' && from.includes(v) ? v : def);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Strokes as the phone sent them, kept only as far as they make sense, within the limits. */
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
    out.push({
      t,
      c: pick((s as { c?: unknown }).c, INKS, t === 'hl' ? 'amber' : 'ink'),
      w: Number.isFinite(w) ? clamp(Math.round(w * 10) / 10, 1, 60) : t === 'hl' ? 24 : 4,
      p,
    });
  }
  return out;
}

/** A reflection as saved: null for a part left empty. */
export function cleanReflection(b: Record<string, unknown>): { summary: string | null; body: string | null; good: string | null; mood: number | null } {
  const mood = Number(b.mood);
  return {
    summary: clean(b.summary, SUMMARY_MAX).replace(/\n+/g, ' ') || null,
    body: clean(b.body, REFLECTION_MAX) || null,
    good: clean(b.good, REFLECTION_MAX) || null,
    mood: Number.isInteger(mood) && mood >= 1 && mood <= 5 ? mood : null,
  };
}

/** A page as saved. */
export function cleanPage(b: Record<string, unknown>) {
  return {
    body: typeof b.body === 'string' ? b.body.replace(/\r\n?/g, '\n').slice(0, PAGE_MAX).replace(/\s+$/, '') : '',
    typeface: pick(b.typeface, FONTS, 'serif'),
    size: pick(b.size, SIZES, 'md'),
    ink: pick(b.ink, INKS, 'ink'),
    paper: pick(b.paper, PAPERS, 'white'),
    strokes: cleanStrokes(b.strokes),
  };
}

// ---- Get better tomorrow --------------------------------------------------------

// Save the day's reflection whole. Every part empty takes the day back to not
// written, which is what the recap counts as skipped. A version of the app from
// before the mood and "What went well" doesn't send them: what's there stays.
journalRouter.put(
  '/api/reflections/:day',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const day = req.params.day;
    if (!dayOk(day)) return res.status(400).json({ error: 'Pick a date' });
    const b = req.body || {};
    const r = cleanReflection(b);
    const had = await one('SELECT good, mood FROM reflections WHERE user_id = $1 AND day = $2', [uid, day]);
    const good = 'good' in b ? r.good : had?.good ?? null;
    const mood = 'mood' in b ? r.mood : had?.mood ?? null;
    if (!r.summary && !r.body && !good && !mood) await query('DELETE FROM reflections WHERE user_id = $1 AND day = $2', [uid, day]);
    else
      await query(
        `INSERT INTO reflections (user_id, day, summary, body, good, mood) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, day) DO UPDATE SET summary = EXCLUDED.summary, body = EXCLUDED.body, good = EXCLUDED.good,
           mood = EXCLUDED.mood, updated_at = now()`,
        [uid, day, r.summary, r.body, good, mood]
      );
    res.json(await buildState(uid));
  })
);

journalRouter.delete(
  '/api/reflections/:day',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    if (!dayOk(req.params.day)) return res.status(400).json({ error: 'Pick a date' });
    await query('DELETE FROM reflections WHERE user_id = $1 AND day = $2', [uid, req.params.day]);
    res.json(await buildState(uid));
  })
);

// ---- Notes ----------------------------------------------------------------------

/** One page in full: its text and its strokes, which the state bundle leaves out. */
journalRouter.get(
  '/api/pages/:day',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    if (!dayOk(req.params.day)) return res.status(400).json({ error: 'Pick a date' });
    const page = await one(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, body, typeface, size, ink, paper, strokes,
              (EXTRACT(EPOCH FROM updated_at) * 1000)::float8 AS ts
       FROM pages WHERE user_id = $1 AND day = $2`,
      [uid, req.params.day]
    );
    if (!page) return res.status(404).json({ error: 'No page for that day' });
    res.json(page);
  })
);

// Save a page whole. One with no words and nothing drawn isn't kept: an empty
// day is simply a day without a page.
journalRouter.put(
  '/api/pages/:day',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const day = req.params.day;
    if (!dayOk(day)) return res.status(400).json({ error: 'Pick a date' });
    const p = cleanPage(req.body || {});
    if (!p.body.trim() && !p.strokes.length) await query('DELETE FROM pages WHERE user_id = $1 AND day = $2', [uid, day]);
    else
      await query(
        `INSERT INTO pages (user_id, day, body, typeface, size, ink, paper, strokes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (user_id, day) DO UPDATE SET body = EXCLUDED.body, typeface = EXCLUDED.typeface, size = EXCLUDED.size,
           ink = EXCLUDED.ink, paper = EXCLUDED.paper, strokes = EXCLUDED.strokes, updated_at = now()`,
        [uid, day, p.body, p.typeface, p.size, p.ink, p.paper, JSON.stringify(p.strokes)]
      );
    res.json(await buildState(uid));
  })
);

journalRouter.delete(
  '/api/pages/:day',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    if (!dayOk(req.params.day)) return res.status(400).json({ error: 'Pick a date' });
    await query('DELETE FROM pages WHERE user_id = $1 AND day = $2', [uid, req.params.day]);
    res.json(await buildState(uid));
  })
);
