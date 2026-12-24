import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKINS } from '@core/lib/skins';
import { AREAS } from '@core/lib/areas';
import { PAST_MIX } from '../src/charts/charts';

// Money, Workouts, Sleep and Habits each have one colour, the same on the
// website as in the phone app, in every theme. The two keep their own
// stylesheets, so this reads both and fails if either moves on its own.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
type Vars = Record<string, string>;
const read = (file: string) => {
  const css = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    on: m[1].split(',').map((x) => x.trim()),
    vars: Object.fromEntries([...m[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((v) => [v[1], v[2].trim()])) as Vars,
  }));
};
const phone = [...read('web/src/theme.css'), ...read('web/src/skins.css')];
const site = [...read('site/src/styles/app.css'), ...read('site/src/styles/skins.css')];
const own = (rules: typeof phone, selector: string) => rules.filter((r) => r.on.includes(selector)).reduce<Vars>((a, r) => ({ ...a, ...r.vars }), {});
const follow = (vars: Vars, value = '', depth = 0): string => {
  const ref = value.match(/^var\((--[\w-]+)\)$/);
  return ref && depth < 6 ? follow(vars, vars[ref[1]], depth + 1) : value;
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
const mix = (a: string, b: string, p: number) =>
  '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * p + parseInt(b.slice(i, i + 2), 16) * (1 - p)).toString(16).padStart(2, '0')).join('');

const themes = SKINS.flatMap((skin) =>
  (skin.mode ? [skin.mode] : (['light', 'dark'] as const)).map((mode) => ({
    name: `${skin.id} (${mode})`,
    phone: { ...own(phone, '.orbit'), ...(mode === 'dark' ? own(phone, ".orbit[data-theme='dark']") : {}), ...own(phone, `.orbit[data-skin='${skin.id}']`) } as Vars,
    site: { ...own(site, ':root'), ...(mode === 'light' ? own(site, "[data-theme='light']") : {}), ...own(site, `html[data-skin='${skin.id}']`) } as Vars,
  }))
);

describe('area colours on the website', () => {
  it.each(themes)('$name: every area is the colour it is on the phone', ({ phone: p, site: s }) => {
    for (const a of AREAS) {
      const want = follow(p, p[`--area-${a}`]);
      expect(want, a).toMatch(/^#[0-9a-f]{6}$/i);
      expect(follow(s, s[`--area-${a}`]), a).toBe(want);
    }
    expect(s['--on-habits']).toBe(follow(p, p['--on-habits']));
  });

  it.each(themes)('$name: a bar, now or past, reads at 3:1 on the website’s card and page', ({ site: s }) => {
    for (const a of AREAS) {
      const c = follow(s, s[`--area-${a}`]);
      for (const under of ['--panel', '--bg']) expect(contrast(c, s[under]), `${a} on ${under}`).toBeGreaterThanOrEqual(3);
      expect(contrast(mix(c, s['--panel'], PAST_MIX / 100), s['--panel']), `${a}, a past bar`).toBeGreaterThanOrEqual(3);
    }
  });

  it('draws past bars as strongly as the phone does', () => {
    const src = fs.readFileSync(path.join(ROOT, 'web/src/lib/charts.tsx'), 'utf8');
    expect(PAST_MIX).toBe(Number(src.match(/PAST_MIX = (\d+)/)![1]));
  });

  it('gives each area’s part of a page that area’s colour', () => {
    const css = own(site, "[data-area='habits']");
    expect(css['--mark']).toBe('var(--area-habits)');
    for (const a of AREAS) expect(own(site, `[data-area='${a}']`)['--mark'], a).toBe(`var(--area-${a})`);
    // Charts take whatever area they're in, never the accent by name.
    expect(fs.readFileSync(path.join(ROOT, 'site/src/charts/charts.tsx'), 'utf8')).not.toContain('var(--accent)');
    const page = (f: string) => fs.readFileSync(path.join(ROOT, 'site/src/pages', f), 'utf8');
    expect(page('money/Money.tsx')).toContain('className="page" data-area="money"');
    expect(page('Habits.tsx')).toContain('className="page" data-area="habits"');
    for (const a of ['workouts', 'sleep']) expect(page('Fitness.tsx')).toContain(`<div data-area="${a}">`);
    for (const a of ['habits', 'money', 'sleep', 'workouts']) expect(page('Overview.tsx')).toContain(`data-area="${a}"`);
  });
});
