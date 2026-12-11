import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RAMP, STAT_STEPS, fitStep, sharedStep } from '../lib/typeRamp';

// One type ramp (theme.css, --t-*), in rem so it follows the phone's text
// size (lib/textScale.ts). A numeric fontSize in a style, or a px font-size
// in a stylesheet, is fixed to the pixel and quietly ignores that, so both
// fail here, naming the file and line. Sizes go through the ramp:
// fontSize: 'var(--t-body)'. The rule is the other way round from a list of
// bad units: a size must be built from var(--t-*) (alone, or inside clamp()
// or min() with vw), or be inherit. So rem, em, pt, keywords, a variable, a
// template literal and the font: shorthand all fail too, as does a px line
// height, which wouldn't grow with the text it holds.

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAMES = new Set(Object.keys(RAMP));

// The genuine exceptions: drawings whose text is part of the picture and has
// to keep its size relative to it, not to the reader's text size.
// `numbers`: the entry only excuses bare numbers, so anything else written
// in that file is still checked.
const ALLOW: { file: string; has?: string; numbers?: boolean; why: string }[] = [
  { file: 'screens/IntroScenes.tsx', numbers: true, why: 'the onboarding animation draws miniature phones at their own scale' },
  { file: 'ui.tsx', has: 'size * 0.38', why: "an avatar's initial is sized to its circle" },
  { file: 'screens/Settings.tsx', has: 'fontSize: 84', why: 'a faint decorative glyph behind a card' },
  { file: 'SleepDial.tsx', has: 'fontSize: 13', why: "the dial's hour labels are in SVG user units, scaled with the drawing" },
  { file: 'App.tsx', has: 'min(var(--t-cap2), 12px)', why: "tab-bar labels stop at 12px, as iOS's don't follow Dynamic Type: four tabs have no room to grow" },
  { file: 'lib/md.tsx', has: 'rem(', why: 'Markdown takes a px size from the website and turns it into rem' },
  { file: 'lib/md.tsx', has: "fontSize: '.9em'", why: 'inline code is a little smaller than the text around it, whatever that is' },
];
const allowed = (file: string, line: string, why: string) =>
  ALLOW.some((a) => a.file === file && (!a.has || line.includes(a.has)) && (!a.numbers || why === 'number'));

const files: { name: string; css: boolean; lines: string[] }[] = [];
const walk = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__' && e.name !== 'i18n') walk(p);
    } else if (/\.(tsx?|css)$/.test(e.name)) {
      const name = path.relative(SRC, p).split(path.sep).join('/');
      files.push({ name, css: e.name.endsWith('.css'), lines: fs.readFileSync(p, 'utf8').split('\n') });
    }
  }
};
walk(SRC);

const RAMPED = /var\(--t-[a-z0-9]+\)/;
const KEYWORD = /^(inherit|initial|unset)$/;

/** What's wrong with one fontSize / font-size / font value, or null. */
function problem(expr: string, css: boolean): string | null {
  const e = expr.trim().replace(/^\{|\}$/g, '').trim();
  for (const m of e.matchAll(/var\(--t-([a-z0-9]+)\)/g)) if (!NAMES.has(m[1])) return `unknown style --t-${m[1]}`;
  if (css) {
    if (KEYWORD.test(e)) return null;
    if (/(?:\d(?:\.\d+)?|\})px/.test(e)) return 'px';
    return RAMPED.test(e) ? null : 'not on the ramp';
  }
  if (/^-?\d+(\.\d+)?$/.test(e)) return 'number';
  // A ternary's branches: `long ? 22 : 28`.
  if (/[?:]\s*-?\d+(?:\.\d+)?(?=\s*(?::|$))/.test(e)) return 'number';
  for (const s of e.matchAll(/(['"`])((?:(?!\1).)*)\1/g)) {
    // A string compared against (`lang === 'ar' ? …`) isn't a size.
    const before = e.slice(0, s.index);
    const after = e.slice(s.index! + s[0].length);
    if (/[=!]==?\s*$/.test(before) || /^\s*[=!]==?/.test(after)) continue;
    if (/(?:\d(?:\.\d+)?|\})px/.test(s[2])) return 'px';
    if (!RAMPED.test(s[2]) && !KEYWORD.test(s[2])) return 'not on the ramp';
  }
  // A variable or a call: `size`, `rem(size)`.
  if (!RAMPED.test(e) && !/^(['"])(inherit|initial|unset)\1$/.test(e)) return 'not on the ramp';
  return null;
}

// A quoted value is read whole, commas and all ('clamp(a, 6vw, b)');
// anything else up to the end of the property.
const VALUE = String.raw`('[^']*'|"[^"]*"|\`[^\`]*\`|\{[^}\n]*\}|[^,}\n]+)`;
const TSX_PROPS = [new RegExp(String.raw`(?<!\.)\bfontSize\s*(?::|=(?=\s*[{'"]))\s*` + VALUE, 'g'), new RegExp(String.raw`\bfont\s*:\s*` + VALUE, 'g')];
const CSS_PROPS = [/(?:^|[\s;{])font-size\s*:\s*([^;}]+)/g, /(?:^|[\s;{])font\s*:\s*([^;}]+)/g];

describe('Type ramp', () => {
  it('sizes every piece of text with the ramp', () => {
    const bad: string[] = [];
    for (const f of files)
      f.lines.forEach((line, i) => {
        for (const prop of f.css ? CSS_PROPS : TSX_PROPS)
          for (const m of line.matchAll(prop)) {
            const why = problem(m[1], f.css);
            if (why && !allowed(f.name, line, why)) bad.push(`${f.name}:${i + 1} ${m[1].trim()} (${why})`);
          }
        // A px line height stays put while the text in it grows.
        const lh = f.css ? /(?:^|[\s;{])line-height\s*:\s*[\d.]+px/ : /\blineHeight\s*:\s*(['"`])[\d.]+px/;
        if (lh.test(line)) bad.push(`${f.name}:${i + 1} px line height`);
      });
    expect(bad).toEqual([]);
  });

  it('defines every style in theme.css, in rem', () => {
    const css = fs.readFileSync(path.join(SRC, 'theme.css'), 'utf8');
    for (const [name, px] of Object.entries(RAMP)) {
      const m = css.match(new RegExp(`--t-${name}:\\s*([\\d.]+)rem`));
      expect(m, `--t-${name}`).not.toBeNull();
      expect(Number(m![1]) * 16).toBeCloseTo(px, 5);
      expect(css).toMatch(new RegExp(`--lh-${name}:`));
    }
  });

  it('keeps the allowlist short and honest', () => {
    expect(ALLOW.length).toBeLessThanOrEqual(8);
    for (const a of ALLOW) {
      const f = files.find((x) => x.name === a.file);
      expect(f, a.file).toBeDefined();
      if (a.has) expect(f!.lines.some((l) => l.includes(a.has!)), `${a.file}: ${a.has}`).toBe(true);
    }
  });
});

describe('fitStep', () => {
  const md = STAT_STEPS.md; // 22, 20, 17

  it('keeps the largest step when the figure fits', () => {
    expect(fitStep(md, 0, 60, 100)).toBe(0);
  });

  it('steps down by the ratio of the sizes', () => {
    // 110px at 22 is 100px at 20 and 85px at 17.
    expect(fitStep(md, 0, 110, 100)).toBe(1);
    expect(fitStep(md, 0, 110, 90)).toBe(2);
  });

  it('measures from whichever step is showing', () => {
    // 85px at 17 is 110px at 22: room for 22 again once the column is wider.
    expect(fitStep(md, 2, 85, 120)).toBe(0);
  });

  it('says when even the smallest step is too wide', () => {
    expect(fitStep(md, 0, 200, 100)).toBe(md.length);
  });

  it('keeps the largest step before anything is laid out', () => {
    expect(fitStep(md, 0, 0, 0)).toBe(0);
  });
});

describe('the checker itself', () => {
  const tsx = (v: string) => problem(v, false);
  it('accepts the ramp and nothing else', () => {
    expect(tsx("'var(--t-body)'")).toBeNull();
    expect(tsx("'clamp(var(--t-title2), 7vw, var(--t-title1))'")).toBeNull();
    expect(tsx("getLang() === 'ar' ? 'var(--t-body)' : 'var(--t-title2)'")).toBeNull();
    expect(tsx("'inherit'")).toBeNull();
    expect(tsx('13')).toBe('number');
    expect(tsx("long ? 22 : 'var(--t-body)'")).toBe('number');
    expect(tsx("'13px'")).toBe('px');
    expect(tsx('`${n}px`')).toBe('px');
    expect(tsx("'min(var(--t-cap2), 12px)'")).toBe('px');
    expect(tsx("'0.875rem'")).toBe('not on the ramp');
    expect(tsx("'1.1em'")).toBe('not on the ramp');
    expect(tsx("'small'")).toBe('not on the ramp');
    expect(tsx('size')).toBe('not on the ramp');
    expect(tsx('{12}')).toBe('number');
    expect(tsx("'600 12.5px/1.2 system-ui, sans-serif'")).toBe('px');
    expect(tsx("'var(--t-huge)'")).toBe('unknown style --t-huge');
  });
  it('reads stylesheets the same way', () => {
    expect(problem('var(--t-sub)', true)).toBeNull();
    expect(problem('inherit', true)).toBeNull();
    expect(problem('14px', true)).toBe('px');
    expect(problem('0.8rem', true)).toBe('not on the ramp');
  });
});

describe('sharedStep', () => {
  it('is the smallest size any figure in the row needs', () => {
    expect(sharedStep([0, 2, 1])).toBe(2);
    expect(sharedStep([0, 0])).toBe(0);
    expect(sharedStep([])).toBe(0);
  });
});
