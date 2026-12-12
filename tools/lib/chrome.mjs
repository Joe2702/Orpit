// A small driver for headless Chrome over the DevTools protocol, for the
// brand and store scripts (tools/brand, tools/store). No Playwright: it talks
// to Chrome on a pipe (--remote-debugging-pipe), so it needs no port, and it
// answers the page's requests itself (Fetch domain), so it needs no server.
//
// CHROME=/path/to/chrome overrides the browser. Otherwise it uses Playwright's
// chrome-headless-shell if one is in the cache, then a system Chrome.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const cache = path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  if (fs.existsSync(cache)) {
    const shells = fs.readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell-')).sort().reverse();
    for (const d of shells) {
      for (const sub of fs.readdirSync(path.join(cache, d))) {
        const bin = path.join(cache, d, sub, 'chrome-headless-shell');
        if (fs.existsSync(bin)) return bin;
      }
    }
  }
  for (const p of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']) if (fs.existsSync(p)) return p;
  throw new Error('No Chrome found. Set CHROME=/path/to/chrome.');
}

export const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.webp': 'image/webp',
};

export async function launch() {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'orpit-chrome-'));
  const proc = spawn(
    findChrome(),
    ['--headless', '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${dir}`,
     '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none', '--mute-audio', 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] }
  );
  let stderr = '';
  proc.stderr.on('data', (d) => (stderr = (stderr + d).slice(-4000)));
  const toChrome = proc.stdio[3];
  const fromChrome = proc.stdio[4];
  let next = 1;
  const waiting = new Map();
  const listeners = new Set();
  let buf = Buffer.alloc(0);
  fromChrome.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    let at;
    while ((at = buf.indexOf(0)) >= 0) {
      const msg = JSON.parse(buf.subarray(0, at).toString('utf8'));
      buf = buf.subarray(at + 1);
      if (msg.id && waiting.has(msg.id)) {
        const { resolve, reject, method } = waiting.get(msg.id);
        waiting.delete(msg.id);
        msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result);
      } else for (const l of listeners) l(msg);
    }
  });
  const exited = new Promise((r) => proc.on('exit', r));
  proc.on('exit', () => {
    for (const { reject, method } of waiting.values()) reject(new Error(`Chrome exited during ${method}\n${stderr}`));
    waiting.clear();
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = next++;
      waiting.set(id, { resolve, reject, method });
      toChrome.write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + '\0');
    });

  async function newPage({ width = 390, height = 844, scale = 1, transparent = false } = {}) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const on = (method, fn) => {
      const l = (msg) => msg.sessionId === sessionId && msg.method === method && fn(msg.params);
      listeners.add(l);
      return () => listeners.delete(l);
    };
    const once = (method) => new Promise((r) => { const off = on(method, (p) => { off(); r(p); }); });
    await s('Page.enable');
    await s('Runtime.enable');
    const errors = [];
    on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text));
    on('Runtime.consoleAPICalled', (p) => p.type === 'error' && errors.push(p.args.map((a) => a.value ?? a.description).join(' ')));

    const page = {
      errors,
      send: s,
      async size(w, h, k = scale) {
        width = w; height = h; scale = k;
        await s('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: k, mobile: true });
      },
      /** Answer every request for `origin` from `handler(url)` → { body, type } | null (404). */
      async serve(origin, handler) {
        await s('Fetch.enable', { patterns: [{ urlPattern: `${origin}*` }] });
        on('Fetch.requestPaused', async ({ requestId, request }) => {
          const hit = await handler(request.url, request);
          if (!hit) return s('Fetch.fulfillRequest', { requestId, responseCode: 404, body: '' }).catch(() => {});
          const body = Buffer.isBuffer(hit.body) ? hit.body : Buffer.from(hit.body);
          s('Fetch.fulfillRequest', {
            requestId, responseCode: 200, body: body.toString('base64'),
            responseHeaders: [{ name: 'Content-Type', value: hit.type || 'application/octet-stream' }, { name: 'Cache-Control', value: 'no-store' }],
          }).catch(() => {});
        });
      },
      async beforeLoad(source) {
        await s('Page.addScriptToEvaluateOnNewDocument', { source });
      },
      async goto(url) {
        const loaded = once('Page.loadEventFired');
        await s('Page.navigate', { url });
        await loaded;
      },
      async eval(expression) {
        const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      },
      wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      /** PNG of the viewport (or `clip` in CSS px), at the page's scale. */
      async png(clip) {
        const { data } = await s('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}), captureBeyondViewport: !!clip });
        return Buffer.from(data, 'base64');
      },
      close: () => send('Target.closeTarget', { targetId }),
    };
    await page.size(width, height, scale);
    if (transparent) await s('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    return page;
  }

  return {
    newPage,
    async close() {
      send('Browser.close').catch(() => {});
      await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
      if (proc.exitCode == null) proc.kill('SIGKILL');
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
