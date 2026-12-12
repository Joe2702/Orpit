// Makes the store pictures from the real app, so they can't fall behind it
// again (audit VOI-06: the old ones showed a tab bar the app no longer had).
//
// It builds the web demo (VITE_TOUR=1 VITE_DEMO=1: fourteen months of sample
// data, no server, no real person's money), opens it in headless Chrome at an
// iPhone 6.9-inch screen, walks to each screen with window.__orbit, photographs
// it, and sets the photograph in a frame: the wordmark, one benefit in the
// display serif, and the screen, cropped and large. English and Arabic.
//
//   node tools/store/shots.mjs                 (from the repo root)
//   STORE_DIST=web/dist-demo node tools/store/shots.mjs   (reuse a demo build)
//   ONLY=ios|play|feature node tools/store/shots.mjs
//   CHROME=/path/to/chrome node tools/store/shots.mjs
//   STORE_OUT=/some/dir node tools/store/shots.mjs   (a preview set there instead)
//   STORE_NOW=2026-11-19T10:00:00+02:00 STORE_TZ=Africa/Cairo   (the defaults)
//
// The page's clock and time zone are pinned (STORE_NOW, STORE_TZ), so a rerun
// draws the same pictures on any day. The App Store set is taken from the demo
// as an iPhone has it, with nothing that only bank messages produce (IA-10);
// the Play set keeps them.
//
// Writes:
//   store/ios/{en,ar}/NN-name.png     App Store iPhone 6.9-inch, 1320 × 2868
//   store/{en,ar}/screenshot-N-name.png   Google Play phone, 1080 × 1920
//   store/{en,ar}/feature-graphic.png     Google Play feature graphic, 1024 × 500
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, TYPES } from '../lib/chrome.mjs';
import { decode, encode } from '../lib/png.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const WEB = path.join(ROOT, 'web');
const STORE = process.env.STORE_OUT ? path.resolve(process.env.STORE_OUT) : path.join(ROOT, 'store');
// Two thirds into a month, so the month views are mostly full and Safe to
// spend still has days to spread over; mid-morning, after the day's first
// entries.
const NOW = Date.parse(process.env.STORE_NOW || '2026-11-19T10:00:00+02:00');
const TZ = process.env.STORE_TZ || 'Africa/Cairo';
if (Number.isNaN(NOW)) throw new Error(`STORE_NOW: not a date: ${process.env.STORE_NOW}`);
const ONLY = process.env.ONLY || '';
const read = (p) => fs.readFileSync(path.join(ROOT, p));

// One benefit a frame, four to six words. iOS never leads with bank messages
// (they can't exist there, audit IA-10), so its second frame sells Safe to
// spend instead; on Android the bank messages get one frame.
const CAPTIONS = {
  day: { en: 'Your day, at a glance', ar: 'يومك في لمحة' },
  logged: { en: 'Spending, logged for you', ar: 'إنفاقك يُسجَّل تلقائيًا' },
  safe: { en: 'Know what’s safe to spend', ar: 'اعرف المتاح للإنفاق' },
  habits: { en: 'Habits that bend, not break', ar: 'عادات تلين ولا تنكسر' },
  healthIos: { en: 'Sleep, straight from Apple Health', ar: 'نومك مباشرة من تطبيق صحتي' },
  healthAndroid: { en: 'Sleep, straight from Health Connect', ar: 'نومك مباشرة من Health Connect' },
  // No-break spaces keep 'in one minute' together: two lines break at the comma.
  week: { en: 'Your week, in\u00a0one\u00a0minute', ar: 'أسبوعك في دقيقة واحدة' },
};

// The demo (tools/richstate.mjs) carries some of the founder's own to-dos
// and lists. Public pictures show neutral, believable ones instead, swapped
// in on screen before each photograph, in both languages.
const DEMO_EN = {
  'Uni': 'Work',
  'SAC': 'Home',
  'Training': 'Health',
  'Finish the database lab report': 'Finish the quarterly report',
  'Section 3 and the ER diagram': 'Sections 2 and 3, then the charts',
  'Read chapter 6 for Macroeconomics': 'Prepare slides for Monday’s meeting',
  'Email the TA about the group project': 'Email the client about the timeline',
  'Register for spring courses': 'Submit the expense report',
  'Print the stats formula sheet': 'Print the contract',
  'Approve the hoodie samples': 'Pay the electricity bill',
  'Check the stitching on the cuffs': 'Before the 15th',
  'Plan content for the next drop': 'Plan the weekend trip',
  'Reply to the manufacturer’s quote': 'Call the plumber',
  'Shoot product photos': 'Fix the balcony light',
  'Update the size guide': 'Return the library books',
};

// The demo's sample entries are English, as someone typed them. An Arabic
// speaker types Arabic, so the Arabic pictures show the same entries in
// Arabic: only the person's own words, never the app's (those come from
// web/src/i18n/ar.ts). Anything Latin still on screen is listed when it runs.
const DEMO_AR = {
  'Uni': 'العمل',
  'SAC': 'البيت',
  'Training': 'الصحة',
  'Finish the database lab report': 'إنهاء التقرير الربع سنوي',
  'Section 3 and the ER diagram': 'القسمان 2 و3، ثم الرسوم البيانية',
  'Read chapter 6 for Macroeconomics': 'تجهيز عرض اجتماع الإثنين',
  'Email the TA about the group project': 'مراسلة العميل بشأن الجدول الزمني',
  'Register for spring courses': 'تقديم تقرير المصروفات',
  'Print the stats formula sheet': 'طباعة العقد',
  'Approve the hoodie samples': 'دفع فاتورة الكهرباء',
  'Check the stitching on the cuffs': 'قبل يوم 15',
  'Plan content for the next drop': 'التخطيط لرحلة نهاية الأسبوع',
  'Reply to the manufacturer’s quote': 'الاتصال بالسباك',
  'Shoot product photos': 'إصلاح إضاءة الشرفة',
  'Update the size guide': 'إعادة كتب المكتبة',
  'Read 20 pages': 'قراءة 20 صفحة',
  'Morning stretch': 'تمدد الصباح',
  'No phone after midnight': 'لا هاتف بعد منتصف الليل',
  'In bed, before I pick up my phone': 'في السرير، قبل أن أمسك هاتفي',
  'After my morning coffee': 'بعد قهوة الصباح',
  'Finish 24 books this year': 'إنهاء 24 كتابًا هذا العام',
  'Book a physio session': 'حجز جلسة علاج طبيعي',
  'Buy new running shoes': 'شراء حذاء جري جديد',
  'Plan a deload week': 'تخطيط أسبوع تمارين خفيفة',
  'Renew the gym membership': 'تجديد اشتراك الجيم',
  'Pages read': 'الصفحات المقروءة',
  'Pull-ups': 'العقلة',
  'Glasses of water': 'أكواب الماء',
  'No sugar': 'بلا سكر',
  'Together': 'معًا',
  'Since born': 'منذ الولادة',
  'CIB card': 'بطاقة CIB',
  'Main Bank → Savings': 'من البنك الرئيسي إلى المدخرات',
  'Netflix': 'نتفليكس',
  'Carrefour': 'كارفور',
  'Careem': 'كريم',
  'Uber': 'أوبر',
  'Starbucks': 'ستاربكس',
  'Costa': 'كوستا',
  'Talabat': 'طلبات',
  'Seoudi': 'سعودي ماركت',
  'Gourmet': 'جورميه',
  'Vodafone Cash': 'فودافون كاش',
  'Vodafone': 'فودافون',
  'Metro card': 'بطاقة المترو',
  'Dinner with friends': 'عشاء مع الأصدقاء',
  'Cinema': 'السينما',
  'Brunch': 'فطور متأخر',
  'Gym membership': 'اشتراك الجيم',
  'Rent': 'الإيجار',
  'Amazon': 'أمازون',
  'El Nour Pharmacy': 'صيدلية النور',
  'XYZ Trading': 'شركة النجم للتجارة',
  'Push day': 'تمارين الدفع',
  'Pull day': 'تمارين السحب',
  'Leg day': 'تمارين الأرجل',
  'Upper body': 'الجزء العلوي',
  'Five-a-side': 'كرة خماسية',
  'Easy run': 'جري خفيف',
};
// Names that stay Latin in Arabic, as Arabic marketing writes them.
const LATIN_OK = /^(Orpit|CIB|Apple|Health|Connect|Google|Claude|iPhone|Siri|[A-Z]{1,3})$/;

// The screens, and how to reach them in the running app.
const SCREENS = {
  today: `__orbit.go('home')`,
  money: `__orbit.setRange('Month'); __orbit.go('finances')`,
  txns: `__orbit.setRange('Week'); __orbit.go('ftxns')`,
  habits: `__orbit.setRange('Week'); __orbit.go('habits')`,
  sleep: `__orbit.setRange('Month'); __orbit.go('sleep')`, // mostly full: see STORE_NOW
  week: `__orbit.go('weekreview')`,
};

const IOS = [
  ['01-today', 'today', 'day'],
  ['02-money', 'money', 'safe'],
  ['03-habits', 'habits', 'habits'],
  ['04-sleep', 'sleep', 'healthIos'],
  ['05-week', 'week', 'week'],
];
const PLAY = [
  ['screenshot-1-today', 'today', 'day'],
  ['screenshot-2-spending', 'txns', 'logged'],
  ['screenshot-3-habits', 'habits', 'habits'],
  ['screenshot-4-money', 'money', 'safe'],
  ['screenshot-5-sleep', 'sleep', 'healthAndroid'],
  ['screenshot-6-week', 'week', 'week'],
];

// The phone the screens are taken on: iPhone 16 Pro Max / 17 Pro Max points,
// at 3x, which is the App Store's 6.9-inch size exactly. The page runs as a
// web page, with no safe area, so it is taken below the status bar (`bar`
// points), and frame() draws the status bar back above it.
const PHONE = { w: 440, h: 956, k: 3, bar: 59 };

// What an iPhone can't show, in either language: anything from bank messages.
const BANK_ONLY = /\bSMS\b|Bank said|payments? to check|wasn’t sure what|حسب البنك|للمراجعة|رسالة|رسائل/;

function buildDemo() {
  if (process.env.STORE_DIST) return path.resolve(ROOT, process.env.STORE_DIST);
  const out = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'orpit-demo-'));
  console.log('Building the demo…');
  const r = spawnSync(process.execPath, [path.join(WEB, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'warn'], {
    cwd: WEB,
    env: { ...process.env, VITE_TOUR: '1', VITE_DEMO: '1' },
    stdio: 'inherit',
  });
  if (r.status !== 0) throw new Error('demo build failed');
  return out;
}

/**
 * In the page: swaps the demo's entries for `map`'s, whole words only, on
 * what's on screen. Returns the visible text, and what's still Latin if `ok`
 * (the names allowed to stay Latin) is given.
 */
function swapEntries(map, ok) {
  const esc = (k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  const re = new RegExp(`(?<![A-Za-z])(${keys.map(esc).join('|')})(?![A-Za-z])`, 'g');
  const left = new Set();
  const seen = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    // Only what's on screen: not scripts, not what's scrolled out of the picture.
    const el = n.parentElement;
    if (!el || el.closest('script,style,noscript')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > innerHeight) continue;
    const v = n.nodeValue.replace(re, (k) => map[k]);
    if (v !== n.nodeValue) n.nodeValue = v;
    seen.push(v);
    if (ok && (v.match(/[A-Za-z][A-Za-z’'.-]*/g) || []).some((w) => !ok.test(w))) left.add(v.trim().slice(0, 60));
  }
  return { text: seen.join('\n'), left: [...left] };
}

/**
 * Photographs every screen the frames need, in one language, on one platform:
 * 'ios' is the demo with nothing from bank messages (web/src/demo.ts).
 */
async function capture(browser, dist, lang, names, platform) {
  const page = await browser.newPage({ width: PHONE.w, height: PHONE.h - PHONE.bar, scale: PHONE.k });
  await page.send('Emulation.setTimezoneOverride', { timezoneId: TZ });
  await page.serve('http://orpit.demo/', (url) => {
    const rel = decodeURIComponent(new URL(url).pathname);
    let file = path.join(dist, rel);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
    return { body: fs.readFileSync(file), type: TYPES[path.extname(file)] || 'application/octet-stream' };
  });
  await page.beforeLoad(`try {
    localStorage.setItem('orbit_lang', ${JSON.stringify(lang)});
    ${platform === 'ios' ? "localStorage.setItem('orbit_demo_nosms', '1')" : "localStorage.removeItem('orbit_demo_nosms')"};
  } catch (e) {}
  // The clock, pinned to STORE_NOW (it still runs, from there).
  (() => {
    const D = Date, T = ${NOW};
    const now = () => T + Math.floor(performance.now());
    function F(...a) { return new.target ? (a.length ? new D(...a) : new D(now())) : new D(now()).toString(); }
    F.prototype = D.prototype;
    F.now = now; F.parse = D.parse; F.UTC = D.UTC;
    window.Date = F;
  })();`);
  await page.goto('http://orpit.demo/');
  await page.eval(`new Promise((ok, no) => { const t0 = Date.now(); (function wait() {
    if (window.__orbit && document.querySelector('.orbit')) ok(); else if (Date.now() - t0 > 20000) no(new Error('the app did not start')); else setTimeout(wait, 100);
  })(); })`);
  // The demo says it's a demo for five seconds; a store picture shouldn't.
  await page.eval(`document.querySelectorAll('body > [role=status]').forEach((n) => n.remove())`);
  const shots = {};
  for (const name of names) {
    await page.eval(`(() => { ${SCREENS[name].replace(/__orbit/g, 'window.__orbit')}; })()`);
    // The screen's slide-in and its charts' first draw; the weekly review's
    // figures roll and rise in one after another, for longer.
    await page.wait(name === 'week' ? 3000 : 1400);
    // Back to the top of the screen, and no passing toast (a budget alert on load).
    await page.eval(`document.fonts.ready.then(() => {
      document.querySelectorAll('*').forEach((n) => { if (n.scrollTop) n.scrollTop = 0; });
      document.querySelectorAll('[data-lens=toast]').forEach((n) => { n.style.visibility = 'hidden'; });
    })`);
    await page.wait(300);
    if (page.errors.length) console.log(`  ${lang}/${name}: page said:`, page.errors.splice(0).join(' | ').slice(0, 300));
    const { text, left } = await page.eval(`(${swapEntries})(${JSON.stringify(lang === 'ar' ? DEMO_AR : DEMO_EN)}, ${lang === 'ar' ? LATIN_OK : 'null'})`);
    if (left.length) console.log(`  ${lang}/${name}: still Latin:`, left.join(' | '));
    if (platform === 'ios' && BANK_ONLY.test(text)) throw new Error(`ios ${lang}/${name} shows bank-message UI: ${text.match(BANK_ONLY)[0]}`);
    const png = await page.png();
    // The colour at the top of the screen, for the status bar's strip.
    const { data } = decode(png);
    shots[name] = { png, top: `rgb(${data[0]},${data[1]},${data[2]})` };
    console.log(`  captured ${platform} ${lang}/${name}`);
  }
  await page.close();
  return shots;
}

const fontFaces = () => `
  @font-face { font-family: 'Instrument Serif'; src: url(/f/instrument-serif-latin-400-normal.woff2) format('woff2'); }
  @font-face { font-family: 'Naskh'; src: url(/f/noto-naskh-arabic-arabic-wght-normal.woff2) format('woff2'); font-weight: 400 700; }
  @font-face { font-family: 'Geist'; src: url(/f/geist-latin-wght-normal.woff2) format('woff2'); font-weight: 100 900; }`;
const FONTS = {
  'instrument-serif-latin-400-normal.woff2': 'web/node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2',
  'noto-naskh-arabic-arabic-wght-normal.woff2': 'web/node_modules/@fontsource-variable/noto-naskh-arabic/files/noto-naskh-arabic-arabic-wght-normal.woff2',
  'geist-latin-wght-normal.woff2': 'web/node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
};

// The glows sit in a clipped layer: spilling past the left edge of a
// right-to-left page would shift the whole picture sideways.
const SKY = `radial-gradient(130% 60% at 50% 0%, #1c1d33 0%, #0e0e18 45%, #06060a 100%)`;
const wordmark = (h) =>
  read('brand/wordmark.svg').toString().replace(/width="[\d.]+" height="[\d.]+"/, `height="${h}"`);

// The status bar's glyphs, in points, light on the dark theme.
const INK = '#f0f0f3';
const GLYPHS = `
  <svg width="17" height="11" viewBox="0 0 17 11"><g fill="${INK}">
    <rect x="0" y="7" width="3" height="4" rx=".8"/><rect x="4.6" y="5" width="3" height="6" rx=".8"/>
    <rect x="9.2" y="2.6" width="3" height="8.4" rx=".8"/><rect x="13.8" y="0" width="3" height="11" rx=".8"/></g></svg>
  <svg width="16" height="11.5" viewBox="0 0 16 11.5"><g fill="none" stroke="${INK}" stroke-width="1.9" stroke-linecap="round">
    <path d="M1.2 4.3a10 10 0 0 1 13.6 0"/><path d="M3.6 6.9a6.5 6.5 0 0 1 8.8 0"/></g>
    <path d="M8 11.4 5.9 9.3a3.1 3.1 0 0 1 4.2 0Z" fill="${INK}"/></svg>
  <svg width="27.5" height="13" viewBox="0 0 27.5 13"><rect x=".5" y=".5" width="24" height="12" rx="3.8" fill="none" stroke="${INK}" stroke-opacity=".4"/>
    <rect x="2" y="2" width="21" height="9" rx="2.5" fill="${INK}"/><rect x="25.5" y="4.5" width="2" height="4" rx="1" fill="${INK}" fill-opacity=".4"/></svg>`;
// The clock reads the time the screens were taken at.
const CLOCK = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).format(NOW).replace(/\s?[AP]M$/, '');

/**
 * A store frame, `w` × `h`: the wordmark and the benefit, then the phone's
 * screen, large, running off the bottom edge. The phone sits at the same
 * height in every frame, and the caption a fixed gap above it, so a one-line
 * benefit and a two-line one read the same. `platform` picks the phone's
 * status bar: the iPhone's Dynamic Island, or Android's punch-hole camera.
 */
function frame({ w, h, lang, caption, shot, platform }) {
  const u = w / 1320; // everything is set on the 1320-wide frame and scaled
  const ar = lang === 'ar';
  const phoneW = Math.round(1080 * u);
  const pt = phoneW / PHONE.w; // one of the phone's points, in frame pixels
  const top = Math.round(700 * u);
  const bezel = Math.round(18 * u);
  const ios = platform === 'ios';
  // Where the clock and the icons sit, per platform (points from the top and
  // the side). Arabic mirrors the status bar, as the phones do.
  // The iPhone centres its clock in the screen's ear; Android starts it at the edge.
  const bar = ios ? { y: 30, side: 72, end: 30 } : { y: 22, side: 24, end: 22 };
  const centre = ios ? (ar ? 50 : -50) : 0;
  return `<!doctype html><html lang="${lang}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${fontFaces()}
  html, body { margin: 0; width: ${w}px; height: ${h}px; overflow: hidden; background: ${SKY}; color: ${INK}; }
  .glow { position: absolute; left: 50%; top: ${top + 300 * u}px; width: ${1500 * u}px; height: ${1200 * u}px; transform: translate(-50%, -50%);
          background: radial-gradient(closest-side, rgba(125,151,251,.30), rgba(125,151,251,.08) 55%, transparent); }
  .head { position: absolute; inset-inline: ${110 * u}px; bottom: ${h - top + 96 * u}px; }
  .head svg { display: block; color: ${INK}; }
  .cap { margin-top: ${44 * u}px; font-family: ${ar ? "'Naskh', serif" : "'Instrument Serif', serif"}; font-weight: 400;
         font-size: ${(ar ? 124 : 150) * u}px; line-height: ${ar ? 1.35 : 1.02}; letter-spacing: ${ar ? 0 : '-0.01em'}; text-wrap: balance; }
  .phone { position: absolute; left: 50%; top: ${top}px; width: ${phoneW}px; transform: translateX(-50%);
           padding: ${bezel}px; border-radius: ${Math.round(150 * u)}px; background: #17171d;
           box-shadow: 0 0 0 ${Math.max(1, Math.round(3 * u))}px rgba(255,255,255,.08) inset, 0 ${60 * u}px ${140 * u}px rgba(0,0,0,.6); }
  .screen { position: relative; overflow: hidden; border-radius: ${Math.round(132 * u)}px; padding-top: ${PHONE.bar * pt}px; background: ${shot.top}; }
  .screen img { display: block; width: 100%; }
  .clock { position: absolute; top: ${bar.y * pt}px; ${ar ? 'right' : 'left'}: ${bar.side * pt}px; transform: translate(${centre}%, -50%);
           font: 600 ${17 * pt}px/1 'Geist', sans-serif; letter-spacing: -0.01em; direction: ltr; }
  .icons { position: absolute; top: ${bar.y * pt}px; ${ar ? 'left' : 'right'}: ${bar.end * pt}px; transform: translateY(-50%);
           display: flex; align-items: center; gap: ${6 * pt}px; }
  .icons svg { display: block; width: auto; height: auto; zoom: ${pt}; }
  .camera { position: absolute; left: 50%; transform: translateX(-50%); background: #000;
            ${ios ? `top: ${11 * pt}px; width: ${126 * pt}px; height: ${37.33 * pt}px; border-radius: ${19 * pt}px;`
                  : `top: ${(bar.y - 6) * pt}px; width: ${12 * pt}px; height: ${12 * pt}px; border-radius: 50%;`} }
</style></head><body>
  <div style="position: fixed; inset: 0; overflow: hidden"><div class="glow"></div></div>
  <div class="head">${wordmark(Math.round(84 * u))}<div class="cap">${caption}</div></div>
  <div class="phone"><div class="screen">
    <img src="/shot.png">
    <div class="clock">${CLOCK}</div><div class="camera"></div><div class="icons">${GLYPHS}</div>
  </div></div>
</body></html>`;
}

/** Google Play's 1024 × 500 feature graphic: the lockup and one line, and Today, cropped. */
function feature({ lang, shot }) {
  const ar = lang === 'ar';
  const icon = read('brand/icon.svg').toString().replace(/width="1024" height="1024"/, 'width="120" height="120"');
  return `<!doctype html><html lang="${lang}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>${fontFaces()}
  html, body { margin: 0; width: 1024px; height: 500px; overflow: hidden; background: ${SKY}; color: #f0f0f3; }
  .glow { position: absolute; inset-inline-end: -120px; top: -80px; width: 760px; height: 760px;
          background: radial-gradient(closest-side, rgba(125,151,251,.32), rgba(125,151,251,.08) 55%, transparent); }
  .copy { position: absolute; ${ar ? 'right' : 'left'}: 80px; top: 0; bottom: 0; width: 440px; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; }
  .copy svg { display: block; }
  .copy svg.icon { border-radius: 27px; margin-bottom: 28px; box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 16px 40px rgba(0,0,0,.5); }
  .cap { margin-top: 16px; font-family: ${ar ? "'Naskh', serif" : "'Instrument Serif', serif"}; font-size: ${ar ? 40 : 46}px; line-height: ${ar ? 1.4 : 1.05}; color: rgba(240,240,243,.78); }
  .phone { position: absolute; ${ar ? 'left' : 'right'}: 84px; top: 56px; width: 330px; padding: 6px; border-radius: 50px; background: #17171d;
           box-shadow: 0 0 0 1px rgba(255,255,255,.08) inset, 0 30px 80px rgba(0,0,0,.6); }
  .phone img { display: block; width: 100%; border-radius: 44px; }
</style></head><body>
  <div style="position: fixed; inset: 0; overflow: hidden"><div class="glow"></div></div>
  <div class="copy">${icon.replace('<svg ', '<svg class="icon" ')}${wordmark(72)}<div class="cap">${CAPTIONS.day[lang]}</div></div>
  <div class="phone"><img src="/shot.png"></div>
</body></html>`;
}

async function compose(browser, html, shot, w, h, file) {
  const page = await browser.newPage({ width: w, height: h, scale: 1 });
  await page.serve('http://frame.local/', (url) => {
    const p = new URL(url).pathname;
    if (p === '/') return { body: html, type: 'text/html' };
    if (p === '/shot.png') return { body: shot, type: 'image/png' };
    if (p.startsWith('/f/')) return { body: read(FONTS[p.slice(3)]), type: 'font/woff2' };
    return null;
  });
  await page.goto('http://frame.local/');
  await page.eval('document.fonts.ready.then(() => true)');
  await page.wait(150);
  const img = decode(await page.png());
  if (img.width !== w || img.height !== h) throw new Error(`${file}: ${img.width}x${img.height}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Both stores take opaque PNGs; no alpha channel keeps the App Store happy.
  fs.writeFileSync(file, encode(img, 'rgb'));
  await page.close();
  console.log(`  ${path.relative(ROOT, file)}  ${w}x${h}`);
}

const dist = buildDemo();
const browser = await launch();
const screens = (set) => [...new Set(set.map(([, s]) => s))];
try {
  for (const lang of ['en', 'ar']) {
    // The App Store set from the iPhone's demo, the Play set and the feature
    // graphic from Android's.
    if (!ONLY || ONLY === 'ios') {
      const shots = await capture(browser, dist, lang, screens(IOS), 'ios');
      for (const [file, screen, cap] of IOS)
        await compose(browser, frame({ w: 1320, h: 2868, lang, caption: CAPTIONS[cap][lang], shot: shots[screen], platform: 'ios' }), shots[screen].png, 1320, 2868, path.join(STORE, 'ios', lang, `${file}.png`));
    }
    if (ONLY === 'ios') continue;
    const shots = await capture(browser, dist, lang, ONLY === 'feature' ? ['today'] : screens(PLAY), 'android');
    if (!ONLY || ONLY === 'play') {
      // Replace the old set: names that are gone shouldn't linger beside the new ones.
      const dir = path.join(STORE, lang);
      if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (/^screenshot-\d/.test(f)) fs.rmSync(path.join(dir, f));
      for (const [file, screen, cap] of PLAY)
        await compose(browser, frame({ w: 1080, h: 1920, lang, caption: CAPTIONS[cap][lang], shot: shots[screen], platform: 'android' }), shots[screen].png, 1080, 1920, path.join(dir, `${file}.png`));
    }
    if (!ONLY || ONLY === 'feature') await compose(browser, feature({ lang }), shots.today.png, 1024, 500, path.join(STORE, lang, 'feature-graphic.png'));
  }
} finally {
  await browser.close();
  if (!process.env.STORE_DIST) fs.rmSync(dist, { recursive: true, force: true });
}
