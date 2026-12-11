import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKINS } from '../lib/skins';
import { ACCENTS, accentHex, hexToOklch, oklchToHex } from '../lib/accents';

// One accent hue per theme (audit VIS-10). Each accent is kept in OKLCH in
// lib/accents.ts and shipped as hex in the CSS. These check that the CSS is
// what the source makes, that light and dark share the hue, and that every
// accent works as a control: 3:1 against the card and the page it sits on
// (WCAG 1.4.11, non-text contrast), with its --on-accent label at 4.5:1.

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
// color-mix(in srgb, a p%, b), as theme.css lifts a sheet's cards in the dark.
const mix = (a: string, b: string, p: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');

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
const own = (selector: string) =>
  rules.filter((r) => r.selector.split(',').some((s) => s.trim() === selector)).reduce<Vars>((a, r) => ({ ...a, ...r.vars }), {});
const light = own('.orbit');
const dark = { ...light, ...own(".orbit[data-theme='dark']") };

/** What a theme's accent sits on: the card and the page, and in the dark a sheet's lifted card. */
const unders = (vars: Vars, isDark: boolean): [string, string][] => {
  const u: [string, string][] = [
    ['card', vars['--surface']],
    ['page', vars['--bg']],
  ];
  if (isDark) u.push(['sheet card', mix(vars['--text'], vars['--surface2'], 0.08)]);
  return u;
};

const cases = SKINS.flatMap((skin) =>
  (['light', 'dark'] as const).map((mode) => {
    const shipped = skin.id === 'classic' || skin.mode === mode;
    // Classic is theme.css itself; a theme's own block sits over it. A half a
    // theme doesn't ship is held against Classic's surfaces for that mode.
    const base = mode === 'dark' ? dark : light;
    const vars = skin.id === 'classic' || !shipped ? base : { ...base, ...own(`.orbit[data-skin='${skin.id}']`) };
    return { name: `${skin.id} (${mode})`, id: skin.id, mode, shipped, vars };
  })
);

describe('accents', () => {
  it('has a light and dark pair for every theme', () => {
    expect(Object.keys(ACCENTS).sort()).toEqual(SKINS.map((s) => s.id).sort());
  });

  it.each(cases.filter((c) => c.shipped))('$name: the CSS ships what lib/accents.ts makes', ({ id, mode, vars }) => {
    expect(vars['--indigo']?.toLowerCase()).toBe(accentHex(id, mode));
    expect(vars['--on-accent']?.toLowerCase()).toBe(ACCENTS[id][mode].on);
  });

  it("the theme picker's Classic preview matches Classic", () => {
    expect(own(".skin-tile[data-skin='classic']")['--indigo']).toBe(accentHex('classic', 'light'));
  });

  it.each(SKINS)('$id keeps one hue in light and dark', ({ id }) => {
    const [, , hl] = hexToOklch(accentHex(id, 'light'));
    const [, , hd] = hexToOklch(accentHex(id, 'dark'));
    const diff = Math.abs(((hl - hd + 540) % 360) - 180);
    // Hex rounds each channel to 1/255, which moves a hue a degree or so.
    expect(diff).toBeLessThanOrEqual(2);
    expect(Math.abs(((hl - ACCENTS[id].hue + 540) % 360) - 180)).toBeLessThanOrEqual(2);
  });

  it.each(cases)('$name reaches 3:1 as a control, with its label at 4.5:1', ({ id, mode, vars }) => {
    const accent = accentHex(id, mode);
    for (const [what, bg] of unders(vars, mode === 'dark')) {
      expect(bg, what).toMatch(/^#[0-9a-f]{6}$/i);
      expect(contrast(accent, bg), `accent on the ${what}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(accent, ACCENTS[id][mode].on), '--on-accent on the accent').toBeGreaterThanOrEqual(4.5);
  });

  it('turns OKLCH into hex and back', () => {
    expect(oklchToHex(0.501, 0.21, 271.1)).toBe('#3d4ed8');
    const [l, c, h] = hexToOklch('#3d4ed8');
    expect(l).toBeCloseTo(0.501, 3);
    expect(c).toBeCloseTo(0.21, 2);
    expect(h).toBeCloseTo(271.1, 0);
    // Out of gamut: chroma gives way, lightness and hue hold.
    const [l2, , h2] = hexToOklch(oklchToHex(0.9, 0.4, 145));
    expect(l2).toBeCloseTo(0.9, 2);
    expect(Math.abs(h2 - 145)).toBeLessThan(2);
  });
});
