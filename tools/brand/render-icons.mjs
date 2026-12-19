// Makes every icon and launch image from the two brand masters, brand/icon.svg
// and brand/wordmark.svg, by drawing them in headless Chrome. Nothing here is
// drawn by hand, so the icon on a phone, in a store and in a browser tab can't
// drift apart again. Every file name and size is one the builds already use.
//
//   node tools/brand/render-icons.mjs            (from the repo root)
//   CHROME=/path/to/chrome node tools/brand/render-icons.mjs
//   ICON_OUT=/some/dir node tools/brand/render-icons.mjs   (a preview set there instead)
//
// Replaces tools/make-icons.py, which drew the old ring and sun pixel by pixel.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../lib/chrome.mjs';
import { decode, encode } from '../lib/png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.env.ICON_OUT || ROOT;
const ICON = fs.readFileSync(path.join(ROOT, 'brand/icon.svg'), 'utf8');
const WORDMARK = fs.readFileSync(path.join(ROOT, 'brand/wordmark.svg'), 'utf8');

// The launch screens' colour: the app's loading screen (App.tsx), lock screen
// and Capacitor's own backgroundColor, so the hand-over is seamless.
const LAUNCH_BG = '#0c0c0f';
const INK = '#f0f0f3';

// The mark in the master's 1024 units: half its width with a hair to spare, and its reach from the
// centre (the end of the tail). Android's adaptive icon must keep it inside
// the 66 dp safe circle of its 108 dp canvas. At 33 dp the 72 dp a launcher
// shows is the 1024 icon's own proportion, as on iOS and the legacy icons, so
// one phone never shows two sizes of the mark. A web app's maskable icon must
// keep it inside 80% of its width, so there the paper runs a little wider.
const HALF = 396;
const REACH = 472;
const ADAPTIVE_HALF = (REACH * 54) / 33;
const MASKABLE_HALF = REACH / 0.8;
/** The mark on dark (web/src/OrbitMark.tsx, BRAND_LIGHT). */
const LIGHT = '#a59bff';
const VB_FULL = '0 0 1024 1024';
const VB_ADAPTIVE = `${512 - ADAPTIVE_HALF} ${512 - ADAPTIVE_HALF} ${2 * ADAPTIVE_HALF} ${2 * ADAPTIVE_HALF}`;
const VB_MASKABLE = `${512 - MASKABLE_HALF} ${512 - MASKABLE_HALF} ${2 * MASKABLE_HALF} ${2 * MASKABLE_HALF}`;
const VB_MARK = `${512 - HALF} ${512 - HALF} ${2 * HALF} ${2 * HALF}`;

/** The icon SVG with another viewBox and some layers restyled. */
function icon({ viewBox = VB_FULL, css = '' } = {}) {
  return ICON.replace(/<svg ([^>]*?)viewBox="[^"]*" width="\d+" height="\d+">/, `<svg $1viewBox="${viewBox}" width="100%" height="100%" preserveAspectRatio="xMidYMid meet"><style>${css}</style>`);
}
const NO_PAPER = '#background{display:none}';
/** Below a couple of hundred pixels the paper's dots are only noise. */
const PLAIN = '#dots{display:none}';
const ON_DARK = `${NO_PAPER} #mark{stroke:${LIGHT}}`;
// Android's themed icon and the status bar want a flat silhouette.
const SILHOUETTE = `${NO_PAPER} #mark{stroke:#fff}`;
// iOS tints by brightness: white ink takes the tint whole.

const page = (body, bg = 'transparent') =>
  `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;background:${bg};overflow:hidden}</style></head><body>${body}</body></html>`;

const VARIANTS = {
  full: () => page(icon()),
  dark: () => page(icon({ css: ON_DARK })),
  tinted: () => page(icon({ css: SILHOUETTE }), '#000'),
  maskable: () => page(icon({ viewBox: VB_MASKABLE })),
  small: () => page(icon({ css: PLAIN })),
  adaptiveBackground: () => page(icon({ viewBox: VB_ADAPTIVE, css: '#mark{display:none}' })),
  adaptiveForeground: () => page(icon({ viewBox: VB_ADAPTIVE, css: NO_PAPER })),
  monochrome: () => page(icon({ viewBox: VB_ADAPTIVE, css: SILHOUETTE })),
  squircle: () => page(`<div style="width:100%;height:100%;border-radius:22%;overflow:hidden">${icon({ css: PLAIN })}</div>`),
  round: () => page(`<div style="width:100%;height:100%;border-radius:50%;overflow:hidden">${icon({ css: PLAIN })}</div>`),
};

/**
 * A launch image: the mark over the wordmark on the loading screen's colour,
 * sized as the loading screen draws them (a 96 pt mark, the name under it) on
 * a phone about 956 pt along its long side.
 */
function splash(w, h) {
  const unit = Math.max(w, h) / 956;
  const wm = WORDMARK.replace(/width="[\d.]+" height="[\d.]+"/, `height="${(40 * unit).toFixed(1)}"`);
  return page(
    `<div style="height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;color:${INK}">
      <div style="width:${96 * unit}px;height:${96 * unit}px;margin-bottom:${32 * unit}px">${icon({ viewBox: VB_MARK, css: ON_DARK })}</div>
      ${wm}
    </div>`,
    LAUNCH_BG
  );
}

const jobs = [];
const add = (file, w, h, html, mode) => jobs.push({ file, w, h, html, mode });

// iOS: one 1024 universal icon (no alpha, as the App Store requires) and the
// iOS 18 dark and tinted versions, which the system puts on its own background.
const XC = 'web/ios/App/App/Assets.xcassets';
add(`${XC}/AppIcon.appiconset/AppIcon-512@2x.png`, 1024, 1024, VARIANTS.full(), 'rgb');
add(`${XC}/AppIcon.appiconset/AppIcon-Dark.png`, 1024, 1024, VARIANTS.dark(), 'rgba');
add(`${XC}/AppIcon.appiconset/AppIcon-Tinted.png`, 1024, 1024, VARIANTS.tinted(), 'grey');
add(`${XC}/Splash.imageset/splash.png`, 1280, 1920, splash(1280, 1920), 'rgb');

// Android: the adaptive icon's layers (108 dp), its themed-icon silhouette, the
// legacy launcher icons (48 dp) and the launch images.
const RES = 'web/android/app/src/main/res';
const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const SPLASH = { mdpi: [320, 480], hdpi: [480, 800], xhdpi: [720, 1280], xxhdpi: [960, 1600], xxxhdpi: [1280, 1920] };
for (const [d, s] of Object.entries(DENS)) {
  const a = 108 * s, l = 48 * s;
  add(`${RES}/mipmap-${d}/ic_launcher_background.png`, a, a, VARIANTS.adaptiveBackground(), 'rgba');
  add(`${RES}/mipmap-${d}/ic_launcher_foreground.png`, a, a, VARIANTS.adaptiveForeground(), 'rgba');
  add(`${RES}/drawable-${d}/ic_launcher_monochrome.png`, a, a, VARIANTS.monochrome(), 'rgba');
  add(`${RES}/mipmap-${d}/ic_launcher.png`, l, l, VARIANTS.squircle(), 'rgba');
  add(`${RES}/mipmap-${d}/ic_launcher_round.png`, l, l, VARIANTS.round(), 'rgba');
  const [w, h] = SPLASH[d];
  add(`${RES}/drawable-port-${d}/splash.png`, w, h, splash(w, h), 'rgb');
  add(`${RES}/drawable-land-${d}/splash.png`, h, w, splash(h, w), 'rgb');
}
add(`${RES}/drawable/splash.png`, 480, 320, splash(480, 320), 'rgb');

// The web app (PWA icons; 512 is also its maskable icon), the website, and the
// Play Store (32-bit, opaque).
for (const dir of ['web/public', 'site/public']) {
  add(`${dir}/icon-192.png`, 192, 192, VARIANTS.small(), 'rgba');
  add(`${dir}/icon-512.png`, 512, 512, dir === 'web/public' ? VARIANTS.maskable() : VARIANTS.full(), 'rgba');
}
add('web/public/apple-touch-icon.png', 180, 180, VARIANTS.small(), 'rgba');
add('store/icon-512.png', 512, 512, VARIANTS.full(), 'rgba');

const browser = await launch();
try {
  const tab = await browser.newPage({ transparent: true });
  let html = '';
  await tab.serve('http://brand.local/', () => ({ body: html, type: 'text/html' }));
  for (const j of jobs) {
    html = j.html;
    await tab.size(j.w, j.h, 1);
    await tab.goto(`http://brand.local/?${encodeURIComponent(j.file)}`);
    const img = decode(await tab.png());
    if (img.width !== j.w || img.height !== j.h) throw new Error(`${j.file}: got ${img.width}x${img.height}, wanted ${j.w}x${j.h}`);
    const file = path.join(OUT, j.file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encode(img, j.mode));
    console.log(`  ${j.file}  ${j.w}x${j.h} ${j.mode}`);
  }
  // A vector favicon for browsers that take one; the PNGs stay for the rest.
  // A tab is dark or light, so it keeps the paper, as a rounded tile.
  const favicon = ICON.replace(/<rect id="paper"[^>]*\/>/, '<rect id="paper" width="1024" height="1024" rx="226" fill="#f7f6fd"/>').replace(/\s*<path id="dots"[^>]*\/>/, '');
  for (const dir of ['web/public', 'site/public']) {
    fs.mkdirSync(path.join(OUT, dir), { recursive: true });
    fs.writeFileSync(path.join(OUT, dir, 'favicon.svg'), favicon);
    console.log(`  ${dir}/favicon.svg`);
  }
} finally {
  await browser.close();
}
