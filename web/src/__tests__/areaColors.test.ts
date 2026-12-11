import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKINS } from '../lib/skins';
import { AREAS } from '../lib/areas';
import { PAST_MIX } from '../lib/charts';

// One colour per area (audit VIS-07). A bar, ring or heat square in an area's
// colour is a graphic, so it needs 3:1 against what it sits on: the card
// (--surface) and the page (--bg). Checked for light and dark and for every
// theme, with a theme's var(--teal) style mappings followed to their value.
// A past bar is the colour mixed with the card (charts.tsx PAST_MIX), so that
// mix is held to 3:1 too. The six must also look like six colours, and none
// like the accent, or a chart reads as a control. None of these colours writes
// text (that would need 4.5:1), which the last test keeps true.

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const luminance = (hex: string) => {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

type Vars = Record<string, string>;
const rules: { selector: string; vars: Vars }[] = [];
for (const file of ['theme.css', 'skins.css']) {
  const css = fs.readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const vars: Vars = {};
    for (const v of m[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[v[1]] = v[2].trim();
    rules.push({ selector: m[1].trim(), vars });
  }
}
const ruleFor = (selector: string) => rules.find((r) => r.selector === selector)?.vars ?? {};
const light = ruleFor('.orbit');
const dark = ruleFor(".orbit[data-theme='dark']");

// Follow var(--x) to a hex colour within one theme's variables.
const resolve = (vars: Vars, value: string, depth = 0): string => {
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  if (!ref || depth > 5) return value;
  return resolve(vars, vars[ref[1]] ?? '', depth + 1);
};

// color-mix(in srgb, a p%, b), as the browser mixes it.
const mix = (a: string, b: string, p: number) =>
  '#' +
  [0, 2, 4]
    .map((i) => Math.round(parseInt(a.slice(1 + i, 3 + i), 16) * p + parseInt(b.slice(1 + i, 3 + i), 16) * (1 - p)))
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('');

// sRGB hex to OKLab, where a distance reads roughly as how different two
// colours look; under about 0.08 two marks are hard to tell apart.
const oklab = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
};
const apart = (a: string, b: string) => {
  const [x, y] = [oklab(a), oklab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

// A theme's own rules only: the block whose selector list names it exactly,
// not the later rules that style something inside it (.orbit[data-skin='x'] .y).
const ownOf = (selector: string) =>
  rules.filter((r) => r.selector.split(',').some((s) => s.trim() === selector)).reduce<Vars>((a, r) => ({ ...a, ...r.vars }), {});

const themes: { name: string; vars: Vars; dark: boolean }[] = [];
for (const skin of SKINS) {
  const own = ownOf(`.orbit[data-skin='${skin.id}']`);
  const modes = skin.mode ? [skin.mode] : (['light', 'dark'] as const);
  for (const mode of modes) themes.push({ name: `${skin.id} (${mode})`, vars: { ...(mode === 'dark' ? { ...light, ...dark } : light), ...own }, dark: mode === 'dark' });
}

describe('area colours', () => {
  it('covers every theme in light and dark', () => {
    expect(themes.length).toBe(SKINS.length + 1);
    // Every theme with a palette of its own is read from its own block.
    for (const skin of SKINS) if (skin.id !== 'classic') expect(ownOf(`.orbit[data-skin='${skin.id}']`)['--surface'], skin.id).toBeTruthy();
  });

  const cases = themes.flatMap((th) => AREAS.map((area) => ({ theme: th.name, area, vars: th.vars, dark: th.dark })));
  it.each(cases)('$theme: $area reads at 3:1 on the card, the page and a sheet', ({ area, vars, dark: isDark }) => {
    const colour = resolve(vars, vars[`--area-${area}`] ?? '');
    expect(colour, `--area-${area}`).toMatch(/^#[0-9a-f]{6}$/i);
    const unders: [string, string][] = ['--surface', '--bg'].map((u) => [u, resolve(vars, vars[u] ?? '')]);
    if (isDark) {
      // In the dark a sheet lifts its page and cards (theme.css, [data-lens='sheet']):
      // the + chooser's glyphs sit on that lighter page.
      const text = resolve(vars, vars['--text'] ?? '');
      const s2 = resolve(vars, vars['--surface2'] ?? '');
      unders.push(['sheet --bg', mix(text, s2, 0.04)], ['sheet --surface', mix(text, s2, 0.08)]);
    }
    for (const [under, bg] of unders) {
      expect(bg, under).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrast(colour, bg), `${area} on ${under}`).toBeGreaterThanOrEqual(3);
    }
    // A past bar, mixed with the card it sits on.
    const card = unders[0][1];
    expect(contrast(mix(colour, card, PAST_MIX / 100), card), `${area} past bar`).toBeGreaterThanOrEqual(3);
  });

  // A done day on the Habits screen is a Habits-coloured circle with its
  // weekday letter on it, so that letter needs text contrast.
  it.each(themes)('$name: a letter on a filled Habits mark reads at 4.5:1', ({ vars }) => {
    const fill = resolve(vars, vars['--area-habits'] ?? '');
    const ink = resolve(vars, vars['--on-habits'] ?? '');
    expect(ink, '--on-habits').toMatch(/^#[0-9a-f]{6}$/i);
    expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(themes)('$name: the six areas and the accent look like seven colours', ({ vars }) => {
    const c = (k: string) => resolve(vars, vars[k] ?? '');
    const marks = [...AREAS.map((a) => [a, c(`--area-${a}`)]), ['accent', c('--indigo')]];
    for (let i = 0; i < marks.length; i++)
      for (let j = i + 1; j < marks.length; j++) expect(apart(marks[i][1], marks[j][1]), `${marks[i][0]} and ${marks[j][0]}`).toBeGreaterThanOrEqual(0.08);
  });

  // The colour pickers (HabitSheet, CategorySheets, CounterSheets, FinanceSheets…)
  // offer indigo, which is the accent, beside blue and purple. Held to Classic,
  // whose palette is a full one; Terminal and Chalk fold their colours together
  // on purpose. Dark --blue once sat 0.02 from the accent and read as the same.
  const PICKABLE = ['coral', 'teal', 'blue', 'emerald', 'purple', 'pink', 'amber', 'cyan', 'rose'];
  it.each(themes.filter((th) => th.name.startsWith('classic')))('$name: every colour a person can pick looks unlike the accent', ({ vars }) => {
    const accent = resolve(vars, vars['--indigo'] ?? '');
    for (const k of PICKABLE) {
      const c = resolve(vars, vars[`--${k}`] ?? '');
      expect(c, `--${k}`).toMatch(/^#[0-9a-f]{6}$/i);
      expect(apart(accent, c), `accent and ${k}`).toBeGreaterThanOrEqual(0.06);
    }
  });

  it('never writes text in an area colour', () => {
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') walk(p);
        } else if (e.name.endsWith('.tsx')) {
          fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
            // color: 'var(--area-…)', color: `var(--${areaKey(…)})`, and the
            // chip(label, colour) helpers that write their label in it.
            if (/[{,\s]color: [`'"]var\(--(area-|\$\{areaKey)/.test(line) || /chip\([^)]*area-/.test(line)) bad.push(`${path.relative(SRC, p)}:${i + 1}`);
          });
        }
      }
    };
    walk(SRC);
    expect(bad).toEqual([]);
  });
});
