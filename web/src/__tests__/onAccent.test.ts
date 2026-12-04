import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Labels on the accent. Every filled accent button (Save, Sign up, Find me a
// partner) writes its label in --on-accent, which each theme sets so the label
// reads at 4.5:1 or better: white on a dark accent, dark ink on a light one.
// Hard-coded white failed in dark mode, where the accent is a light periwinkle
// (2.7:1). These check every theme's pair, and that no button goes back to
// writing white straight onto the accent.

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

// Every rule in theme.css and skins.css that sets the accent, with its label colour.
const pairs: { rule: string; accent: string; on?: string }[] = [];
for (const file of ['theme.css', 'skins.css']) {
  const css = fs.readFileSync(path.join(SRC, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const accent = m[2].match(/--indigo:\s*(#[0-9a-f]{6})/i)?.[1];
    if (accent) pairs.push({ rule: `${file}: ${m[1].trim()}`, accent, on: m[2].match(/--on-accent:\s*(#[0-9a-f]{6})/i)?.[1] });
  }
}

describe('text on the accent', () => {
  it('finds the light, dark and theme accents', () => {
    expect(pairs.length).toBeGreaterThanOrEqual(8);
  });

  it.each(pairs)('$rule sets --on-accent at 4.5:1 or better', ({ accent, on }) => {
    expect(on, 'sets --on-accent next to --indigo').toBeTruthy();
    expect(contrast(accent, on!)).toBeGreaterThanOrEqual(4.5);
  });

  it('no button writes white straight onto the accent', () => {
    const bad: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) {
          if (e.name !== '__tests__') walk(p);
        } else if (e.name.endsWith('.tsx')) {
          fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
            if (/background: 'var\(--indigo\)'/.test(line) && /(color|stroke): '#fff'/.test(line)) bad.push(`${path.relative(SRC, p)}:${i + 1}`);
          });
        }
      }
    };
    walk(SRC);
    expect(bad).toEqual([]);
  });
});
