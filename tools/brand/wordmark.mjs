// Draws brand/wordmark.svg, the one 'Orpit' wordmark, from the app's display
// serif (Instrument Serif, SIL Open Font License, which allows a logo drawn
// from it). The letters are turned into outlines once, so the name looks the
// same everywhere, whatever fonts a screen or a store page has loaded. Then
// two deliberate changes make it a mark rather than typed text:
//   - tighter, hand-set spacing (a display word, not running text);
//   - the dot of the i is the orbiting planet from the icon, in the accent.
//
//   node tools/brand/wordmark.mjs        (writes brand/wordmark.svg)
//
// Run it only to redraw the mark; everything else reads the SVG it writes.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FONT = path.join(ROOT, 'web/node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff');
const OUT = path.join(ROOT, 'brand/wordmark.svg');

// Spacing after each letter, in font units (1000 per em), on top of the
// font's own advance. Set by eye at display size.
const TRACK = { O: -26, r: -14, p: -18, i: -12, t: 0 };
// The planet: a little larger than the serif's own dot, so it reads as a body.
const DOT_SCALE = 1.34;
// The default accent on the dark screens the mark is mostly seen on
// (theme.css, --indigo in dark).
const ACCENT = '#7d97fb';

function tables(woff) {
  const n = woff.readUInt16BE(12);
  const out = {};
  for (let i = 0; i < n; i++) {
    const o = 44 + i * 20;
    const tag = woff.toString('ascii', o, o + 4);
    const off = woff.readUInt32BE(o + 4), comp = woff.readUInt32BE(o + 8), orig = woff.readUInt32BE(o + 12);
    const raw = woff.subarray(off, off + comp);
    out[tag] = comp < orig ? zlib.inflateSync(raw) : raw;
  }
  return out;
}

function cmapLookup(cmap, code) {
  const n = cmap.readUInt16BE(2);
  for (let i = 0; i < n; i++) {
    const pid = cmap.readUInt16BE(4 + i * 8), eid = cmap.readUInt16BE(6 + i * 8), off = cmap.readUInt32BE(8 + i * 8);
    if (pid !== 3 || eid !== 1 || cmap.readUInt16BE(off) !== 4) continue;
    const segX2 = cmap.readUInt16BE(off + 6);
    const ends = off + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const end = cmap.readUInt16BE(ends + s * 2), start = cmap.readUInt16BE(starts + s * 2);
      if (code < start || code > end) continue;
      const delta = cmap.readInt16BE(deltas + s * 2), ro = cmap.readUInt16BE(ranges + s * 2);
      if (!ro) return (code + delta) & 0xffff;
      const g = cmap.readUInt16BE(ranges + s * 2 + ro + (code - start) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
  }
  throw new Error(`no glyph for ${String.fromCharCode(code)}`);
}

/** A glyph's contours: arrays of { x, y, on }. */
function contours(t, gid, longLoca) {
  const loca = (i) => (longLoca ? t.loca.readUInt32BE(i * 4) : t.loca.readUInt16BE(i * 2) * 2);
  const start = loca(gid), end = loca(gid + 1);
  if (start === end) return [];
  const g = t.glyf.subarray(start, end);
  const nc = g.readInt16BE(0);
  if (nc < 0) {
    // Composite: its parts, moved into place.
    const out = [];
    let at = 10, more = true;
    while (more) {
      const flags = g.readUInt16BE(at), idx = g.readUInt16BE(at + 2);
      at += 4;
      let dx, dy;
      if (flags & 1) { dx = g.readInt16BE(at); dy = g.readInt16BE(at + 2); at += 4; }
      else { dx = g.readInt8(at); dy = g.readInt8(at + 1); at += 2; }
      if (flags & 8) at += 2; else if (flags & 0x40) at += 4; else if (flags & 0x80) at += 8;
      for (const c of contours(t, idx, longLoca)) out.push(c.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })));
      more = !!(flags & 0x20);
    }
    return out;
  }
  const endPts = Array.from({ length: nc }, (_, i) => g.readUInt16BE(10 + i * 2));
  const count = endPts[nc - 1] + 1;
  let at = 10 + nc * 2;
  at += 2 + g.readUInt16BE(at);
  const flags = [];
  while (flags.length < count) {
    const f = g[at++];
    flags.push(f);
    if (f & 8) for (let r = g[at++]; r > 0; r--) flags.push(f);
  }
  const read = (short, same) => {
    let v = 0;
    return flags.map((f) => {
      if (f & short) { const d = g[at++]; v += f & same ? d : -d; }
      else if (!(f & same)) { v += g.readInt16BE(at); at += 2; }
      return v;
    });
  };
  const xs = read(2, 16), ys = read(4, 32);
  const out = [];
  let s = 0;
  for (const e of endPts) {
    out.push(flags.slice(s, e + 1).map((f, k) => ({ x: xs[s + k], y: ys[s + k], on: !!(f & 1) })));
    s = e + 1;
  }
  return out;
}

const r = (v) => Math.round(v * 10) / 10;

/** TrueType's quadratic contour as SVG path data, y flipped, moved by ox. */
function pathOf(contour, ox) {
  const P = (p) => `${r(p.x + ox)} ${r(-p.y)}`;
  const pts = contour.slice();
  // Start on an on-curve point (or the midpoint of two off-curve ones).
  let first = pts.findIndex((p) => p.on);
  if (first < 0) {
    const m = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2, on: true };
    pts.splice(1, 0, m);
    first = 1;
  }
  const ring = [...pts.slice(first), ...pts.slice(0, first)];
  let d = `M${P(ring[0])}`;
  for (let i = 1; i <= ring.length; i++) {
    const p = ring[i % ring.length];
    if (p.on) { d += `L${P(p)}`; continue; }
    let q = ring[(i + 1) % ring.length];
    if (!q.on) q = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, on: true };
    else i++;
    d += `Q${P(p)} ${P(q)}`;
  }
  return d + 'Z';
}

const woff = fs.readFileSync(FONT);
const t = tables(woff);
const longLoca = t.head.readInt16BE(50) === 1;
const nh = t.hhea.readUInt16BE(34);
const advance = (gid) => t.hmtx.readUInt16BE(Math.min(gid, nh - 1) * 4);

let x = 0;
let letters = '';
let dot = null;
const bounds = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
for (const ch of 'Orpit') {
  const gid = cmapLookup(t.cmap, ch.charCodeAt(0));
  let cs = contours(t, gid, longLoca);
  if (ch === 'i') {
    // The highest contour is the dot: it becomes the planet.
    const top = (c) => Math.min(...c.map((p) => p.y));
    const di = cs.reduce((best, c, k) => (top(c) > top(cs[best]) ? k : best), 0);
    const d = cs[di];
    const xs = d.map((p) => p.x), ys = d.map((p) => p.y);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2 + x, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    dot = { cx, cy: -cy, r: ((Math.max(...xs) - Math.min(...xs)) / 2) * DOT_SCALE };
    cs = cs.filter((_, k) => k !== di);
  }
  for (const c of cs) {
    letters += pathOf(c, x);
    for (const p of c) {
      bounds.x0 = Math.min(bounds.x0, p.x + x); bounds.x1 = Math.max(bounds.x1, p.x + x);
      bounds.y0 = Math.min(bounds.y0, -p.y); bounds.y1 = Math.max(bounds.y1, -p.y);
    }
  }
  x += advance(gid) + TRACK[ch];
}
bounds.y0 = Math.min(bounds.y0, dot.cy - dot.r);
bounds.x1 = Math.max(bounds.x1, dot.cx + dot.r);
const pad = 8;
const vb = [bounds.x0 - pad, bounds.y0 - pad, bounds.x1 - bounds.x0 + pad * 2, bounds.y1 - bounds.y0 + pad * 2].map(r);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}" width="${vb[2]}" height="${vb[3]}" role="img" aria-label="Orpit">
  <!-- Orpit's wordmark. Drawn by tools/brand/wordmark.mjs from Instrument Serif
       (OFL); the dot of the i is the icon's planet. Letters take the text
       colour (currentColor); the planet is the accent. Baseline at y=0. -->
  <path id="wordmark-letters" fill="currentColor" d="${letters}"/>
  <circle id="wordmark-planet" fill="${ACCENT}" cx="${r(dot.cx)}" cy="${r(dot.cy)}" r="${r(dot.r)}"/>
</svg>
`;
fs.writeFileSync(OUT, svg);
console.log('wrote', path.relative(ROOT, OUT), 'viewBox', vb.join(' '));
