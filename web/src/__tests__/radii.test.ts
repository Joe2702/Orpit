import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Corners, kept to five sizes and a pill (audit VIS-11).
//
// They had grown to about fourteen base radii, each times the squircle
// multiplier, plus 22, 31, 34 and 999 written by hand: 22 different corners
// on one screen. Every corner now names a token from theme.css, either
// calc(var(--r-md) * var(--sq)) where it may be drawn as a squircle or
// var(--r-pill), and this reads every inline style and stylesheet in the app
// and fails on a corner written as a number, naming the file and line.
//
// Allowed without a token: circles ('50%'), 0 and inherit; marks of 4px or
// less, which are the shape of a piece of data rather than of a surface (a
// bar's top, a heat-map square, a legend swatch, a 3px track); and the few
// exceptions below.

const TOKENS = { '--r-sm': '10px', '--r-md': '14px', '--r-lg': '20px', '--r-xl': '28px', '--r-sheet': '34px', '--r-pill': '999px' };
const MARK = 4;
const EXCEPTIONS: { file: string; value: number; why: string }[] = [
  // The tab bar folds down to a 62px circle, so it's written at exactly half
  // its height.
  { file: 'App.tsx', value: 31, why: 'tab bar' },
  // Half the height it swells to, round in every skin like the bar it's in.
  { file: 'theme.css', value: 38, why: 'the tab bar’s bubble' },
  // The phone drawn around the app on a desktop browser, at a real phone's corners.
  { file: 'App.tsx', value: 56, why: 'desktop phone frame' },
  { file: 'App.tsx', value: 44, why: 'desktop phone screen' },
];
// Illustrated scenes draw miniature phones and posters at their own sizes
// (designScale.test.ts skips them too).
const SKIP = new Set(['screens/IntroScenes.tsx', 'screens/StoryReport.tsx']);

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files: { name: string; css: boolean; lines: string[] }[] = [];
const walk = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__' && e.name !== 'i18n') walk(p);
    } else if (/\.(tsx?|css)$/.test(e.name)) {
      const name = path.relative(SRC, p).split(path.sep).join('/');
      if (!SKIP.has(name)) files.push({ name, css: e.name.endsWith('.css'), lines: fs.readFileSync(p, 'utf8').split('\n') });
    }
  }
};
walk(SRC);

const TOKEN = /calc\(var\(--r-(?:sm|md|lg|xl|sheet)\) \* var\(--sq\)\)|var\(--r-(?:sm|md|lg|xl|sheet|pill)\)/g;

/** The numbers a corner is written with once its tokens are taken out; 50% counts as a circle. */
function literals(expr: string, css: boolean): number[] {
  const e = expr.replace(TOKEN, '').replace(/\b50%/g, '').trim();
  if (css) return [...e.matchAll(/(?<![\w-])(\d+(?:\.\d+)?)(?:px|%)?/g)].map((m) => Number(m[1]));
  if (/^-?\d+(\.\d+)?$/.test(e)) return [Number(e)];
  const out: number[] = [];
  // A ternary's branches: n > 16 ? 3 : 4 (but not the 16 it tests).
  for (const m of e.matchAll(/[?:]\s*(-?\d+(?:\.\d+)?)(?=\s*(?::|$))/g)) out.push(Number(m[1]));
  for (const s of e.matchAll(/(['"`])([^'"`]*)\1/g)) for (const m of s[2].matchAll(/(?<![\w-])(\d+(?:\.\d+)?)(?:px|%)?/g)) out.push(Number(m[1]));
  return out;
}

const JS_PROP = /\b(?:borderRadius|border(?:Top|Bottom|Start|End)(?:Left|Right|Start|End)Radius)\s*:\s*([^,}\n]+)/g;
const CSS_PROP = /\bborder(?:-[a-z]+)*-radius\s*:\s*([^;}\n]+)/g;

describe('Corner radii', () => {
  it('defines the five sizes and the pill', () => {
    const css = fs.readFileSync(path.join(SRC, 'theme.css'), 'utf8');
    for (const [k, v] of Object.entries(TOKENS)) expect(css, k).toMatch(new RegExp(`${k}:\\s*${v};`));
  });

  it('writes every corner with a token', () => {
    const bad: string[] = [];
    for (const f of files)
      f.lines.forEach((line, i) => {
        for (const m of line.matchAll(f.css ? CSS_PROP : JS_PROP))
          for (const v of literals(m[1], f.css))
            if (v > MARK && !EXCEPTIONS.some((x) => x.file === f.name && x.value === v)) bad.push(`${f.name}:${i + 1} ${v}`);
      });
    expect(bad).toEqual([]);
  });

  it('catches a corner written by hand', () => {
    expect(literals("'calc(16px * var(--sq))'", false)).toEqual([16]);
    expect(literals('999', false)).toEqual([999]);
    expect(literals("on ? 18 : 'var(--r-sm)'", false)).toEqual([18]);
    expect(literals("'calc(var(--r-md) * var(--sq))'", false)).toEqual([]);
    expect(literals("n > 16 ? 3 : 4", false)).toEqual([3, 4]);
    expect(literals("'50%'", false)).toEqual([]);
    expect(literals('calc(12px * var(--sq))', true)).toEqual([12]);
    expect(literals('var(--r-xl)', true)).toEqual([]);
  });
});
