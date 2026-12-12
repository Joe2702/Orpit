import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MARK, OrbitMark } from '../OrbitMark';
import { Wordmark } from '../Wordmark';
import { claudeSetup } from '../lib/assistant';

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

describe('the mark', () => {
  const num = (re: RegExp) => Number(icon.match(re)![1]);
  it('draws the in-app mark with the icon master’s geometry', () => {
    expect(num(/<circle cx="512" cy="512" r="(\d+)" fill="none" stroke="url\(#ringLight\)"/)).toBe(MARK.ring);
    expect(num(/stroke="url\(#ringLight\)" stroke-width="(\d+)"/)).toBe(MARK.width);
    expect(num(/<circle id="planet"[^>]* r="(\d+)"/)).toBe(MARK.planet);
    expect(num(/<mask id="gap"[\s\S]*?<circle[^>]* r="(\d+)"/)).toBe(MARK.gap);
    const cx = num(/<circle id="planet" cx="([\d.]+)"/);
    const cy = num(/<circle id="planet" cx="[\d.]+" cy="([\d.]+)"/);
    const a = (MARK.angle * Math.PI) / 180;
    expect(cx).toBeCloseTo(MARK.c + MARK.ring * Math.sin(a), 0);
    expect(cy).toBeCloseTo(MARK.c - MARK.ring * Math.cos(a), 0);
  });

  it('keeps the ring about 14% of the icon and solid', () => {
    expect(MARK.width / 1024).toBeGreaterThan(0.13);
    expect(MARK.width / 1024).toBeLessThan(0.15);
    expect(icon).not.toMatch(/id="ring"[^>]*opacity/);
  });

  it('has no gold left in it', () => {
    expect(icon.toLowerCase()).not.toMatch(/#ffd28f|#ffb05e/);
  });

  it('keeps the icon’s planet on the dark brand screens, whatever the theme or skin', () => {
    expect(icon.toLowerCase()).toContain('#7d97fb');
    for (const html of [renderToStaticMarkup(React.createElement(OrbitMark, { spin: true })), renderToStaticMarkup(React.createElement(Wordmark))]) {
      expect(html).not.toContain('var(--indigo');
      expect(html).toContain('#7d97fb');
    }
    expect(renderToStaticMarkup(React.createElement(OrbitMark, { tone: 'accent' }))).toContain('var(--indigo');
  });

  it('spins the gap and the planet together with SMIL, which WebKit repaints in a mask', () => {
    const html = renderToStaticMarkup(React.createElement(OrbitMark, { spin: true }));
    expect(html.match(/<animateTransform/g)).toHaveLength(2);
    expect(html).not.toContain('orbitSpin');
    expect(renderToStaticMarkup(React.createElement(OrbitMark))).not.toContain('animateTransform');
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

describe('the Claude setup', () => {
  it('asks for the brief in the app’s language', () => {
    expect(claudeSetup('k', 'https://x', 'ar')).toMatch(/in Arabic/);
    expect(claudeSetup('k', 'https://x', 'en')).toMatch(/in English/);
    expect(claudeSetup('k', 'https://x', 'en')).toContain('POST https://x/api/assistant/brief');
  });
});
