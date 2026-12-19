import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BRAND_INK, BRAND_LIGHT, MARK, OrbitMark } from '../OrbitMark';
import { Wordmark } from '../Wordmark';

// One brand everywhere (audit VOI-02, VOI-07, VIS-09): the icon and wordmark
// masters in brand/, the in-app mark drawn from the same numbers, and every
// generated size where the builds look for it.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p));
const icon = read('brand/icon.svg').toString();

/** Width, height and PNG colour type (2 RGB, 6 RGBA, 0 grey). */
function png(p: string) {
  const b = read(p);
  expect(b.subarray(1, 4).toString(), p).toBe('PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), type: b[25] };
}

const draw = (props: React.ComponentProps<typeof OrbitMark> = {}) => renderToStaticMarkup(React.createElement(OrbitMark, props));
/** Every stroke of the pen in a drawing, leaving out the paper's dots. */
const drawings = (svg: string) => [...svg.replace(/<path id="dots"[^>]*>/, '').matchAll(/\sd="([^"]+)"/g)].map((m) => m[1]);

describe('the mark', () => {
  it('draws in the app the two strokes of the icon master, with its pen and its gap', () => {
    // The loop, the tail, and the tail again as the gap.
    expect(new Set(drawings(draw()))).toEqual(new Set(drawings(icon)));
    expect(new Set(drawings(icon)).size).toBe(2);
    expect(icon).toContain(`stroke="#000" stroke-width="${MARK.gap}"`);
    expect(icon).toMatch(new RegExp(`<g id="mark"[^>]*stroke="${BRAND_INK}" stroke-width="${MARK.pen}"`));
  });

  it('draws the same strokes in Android’s status bar', () => {
    const stat = read('web/android/app/src/main/res/drawable/ic_stat_orbit.xml').toString();
    const nums = (d: string) => d.match(/\d+/g)!.join(' ');
    const there = [...stat.matchAll(/android:pathData="([^"]+)"/g)].map((m) => nums(m[1]));
    expect(new Set(there)).toEqual(new Set(drawings(icon).map(nums)));
  });

  it('writes in the brand’s ink on the dark brand screens, whatever the theme or skin', () => {
    for (const html of [draw({ spin: true }), renderToStaticMarkup(React.createElement(Wordmark))]) {
      expect(html).not.toContain('var(--indigo');
      expect(html).toContain(BRAND_LIGHT);
    }
    expect(read('brand/wordmark.svg').toString()).toContain(BRAND_LIGHT);
    expect(draw({ tone: 'accent' })).toContain('var(--indigo');
  });

  it('writes itself with SMIL, which WebKit repaints in a mask, from the whole mark', () => {
    const html = draw({ spin: true });
    // The loop, the tail, and the gap that goes with the tail.
    expect(html.match(/<animate /g)).toHaveLength(3);
    for (const m of html.matchAll(/values="([^"]+)"/g)) expect(m[1].startsWith('0;') && m[1].endsWith(';0')).toBe(true);
    expect(draw()).not.toContain('<animate');
  });
});

describe('generated icons', () => {
  const XC = 'web/ios/App/App/Assets.xcassets/AppIcon.appiconset';
  it('gives iOS a 1024 icon without alpha, and the dark and tinted versions', () => {
    const contents = JSON.parse(read(`${XC}/Contents.json`).toString());
    const files = contents.images.map((i: { filename: string }) => i.filename);
    expect(files).toEqual(['AppIcon-512@2x.png', 'AppIcon-Dark.png', 'AppIcon-Tinted.png']);
    const looks = contents.images.map((i: { appearances?: { value: string }[] }) => i.appearances?.[0]?.value ?? 'any');
    expect(looks).toEqual(['any', 'dark', 'tinted']);
    expect(png(`${XC}/AppIcon-512@2x.png`)).toEqual({ w: 1024, h: 1024, type: 2 });
    expect(png(`${XC}/AppIcon-Dark.png`)).toEqual({ w: 1024, h: 1024, type: 6 });
    expect(png(`${XC}/AppIcon-Tinted.png`)).toEqual({ w: 1024, h: 1024, type: 0 });
  });

  it('keeps every Android launcher file at its size', () => {
    const RES = 'web/android/app/src/main/res';
    for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
      for (const f of ['ic_launcher_background', 'ic_launcher_foreground']) expect(png(`${RES}/mipmap-${d}/${f}.png`)).toMatchObject({ w: 108 * k, h: 108 * k });
      expect(png(`${RES}/drawable-${d}/ic_launcher_monochrome.png`)).toMatchObject({ w: 108 * k });
      for (const f of ['ic_launcher', 'ic_launcher_round']) expect(png(`${RES}/mipmap-${d}/${f}.png`)).toMatchObject({ w: 48 * k, h: 48 * k });
    }
  });

  it('has the store, web and launch images at the sizes the builds use', () => {
    expect(png('store/icon-512.png')).toMatchObject({ w: 512, h: 512 });
    expect(png('web/public/icon-192.png')).toMatchObject({ w: 192, h: 192 });
    expect(png('web/public/apple-touch-icon.png')).toMatchObject({ w: 180, h: 180 });
    expect(png('web/ios/App/App/Assets.xcassets/Splash.imageset/splash.png')).toMatchObject({ w: 1280, h: 1920 });
  });
});

describe('store pictures', () => {
  // The exact sets tools/store/shots.mjs writes: a missing frame, or an old one
  // left behind, fails here.
  const IOS = ['01-today.png', '02-money.png', '03-habits.png', '04-sleep.png', '05-week.png'];
  const PLAY = ['screenshot-1-today.png', 'screenshot-2-spending.png', 'screenshot-3-habits.png', 'screenshot-4-money.png', 'screenshot-5-sleep.png', 'screenshot-6-week.png'];
  it('has the App Store and Play sets in both languages', () => {
    for (const lang of ['en', 'ar']) {
      const ios = fs.readdirSync(path.join(ROOT, 'store/ios', lang)).filter((f) => f.endsWith('.png'));
      expect(ios.sort()).toEqual(IOS);
      for (const f of ios) expect(png(`store/ios/${lang}/${f}`)).toMatchObject({ w: 1320, h: 2868 });
      const play = fs.readdirSync(path.join(ROOT, 'store', lang)).filter((f) => f.startsWith('screenshot-'));
      expect(play.sort()).toEqual(PLAY);
      for (const f of play) expect(png(`store/${lang}/${f}`)).toMatchObject({ w: 1080, h: 1920 });
      expect(png(`store/${lang}/feature-graphic.png`)).toMatchObject({ w: 1024, h: 500 });
    }
  });
});
