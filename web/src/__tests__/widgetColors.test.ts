import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The Android home-screen widgets draw in native colours (res/values*/
// widget_colors.xml), and their picker previews are drawn by
// scripts/widget-previews.mjs. Neither reads theme.css, so when the accent
// changed (VIS-10) the night previews kept the old one. These keep the three
// in step for the colours the widgets share with the app.

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const cssVars = (selector: string) => {
  const css = fs.readFileSync(path.join(WEB, 'src', 'theme.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const vars: Record<string, string> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim() !== selector) continue;
    for (const v of m[2].matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[v[1]] = v[2].trim().toLowerCase();
  }
  return vars;
};

const xmlColour = (dir: string, name: string) => {
  const xml = fs.readFileSync(path.join(WEB, 'android/app/src/main/res', dir, 'widget_colors.xml'), 'utf8');
  const m = xml.match(new RegExp(`name="${name}">#FF([0-9A-Fa-f]{6})<`));
  return m ? `#${m[1].toLowerCase()}` : undefined;
};

const previewColour = (mode: 'light' | 'dark', key: string) => {
  const src = fs.readFileSync(path.join(WEB, 'scripts/widget-previews.mjs'), 'utf8');
  const line = src.split('\n').find((l) => l.trim().startsWith(`${mode}: {`)) ?? '';
  return line.match(new RegExp(`\\b${key}: '(#[0-9A-Fa-f]{6})'`))?.[1].toLowerCase();
};

const modes = [
  { mode: 'light' as const, dir: 'values', vars: cssVars('.orbit') },
  { mode: 'dark' as const, dir: 'values-night', vars: cssVars(".orbit[data-theme='dark']") },
];

describe('widget colours', () => {
  it.each(modes)('$mode: the widgets and their previews use the app’s accent and sleep violet', ({ mode, dir, vars }) => {
    for (const [xml, preview, css] of [
      ['w_accent', 'accent', '--indigo'],
      ['w_on_accent', 'onAccent', '--on-accent'],
      ['w_sleep', 'sleep', '--area-sleep'],
    ]) {
      expect(vars[css], css).toMatch(/^#[0-9a-f]{6}$/);
      expect(xmlColour(dir, xml), `${dir}/${xml}`).toBe(vars[css]);
      expect(previewColour(mode, preview), `widget-previews ${mode}.${preview}`).toBe(vars[css]);
    }
  });
});
