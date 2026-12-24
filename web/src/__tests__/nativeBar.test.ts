import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The tab bar's own glass on iPhone (lib/nativeBar). It draws over the page, so
// what matters is that it sits exactly on the page's bar, that it's only used
// where the phone has it, and that it steps aside for whatever covers the bar.

const load = async (platform: string, available: () => Promise<{ ok: boolean }>) => {
  vi.resetModules();
  vi.stubGlobal('document', { documentElement: { dataset: {} } });
  vi.stubGlobal('window', { addEventListener: () => {} });
  const ask = vi.fn(available);
  vi.doMock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => platform !== 'web', getPlatform: () => platform },
    registerPlugin: () => ({ available: ask, hide: async () => {} }),
  }));
  return { ...(await import('../lib/nativeBar')), ask };
};

afterEach(() => {
  vi.doUnmock('@capacitor/core');
  vi.unstubAllGlobals();
});

describe('which phones draw the bar themselves', () => {
  it('an iPhone that has the glass', async () => {
    const m = await load('ios', async () => ({ ok: true }));
    expect(await m.nativeGlass()).toBe(true);
  });

  it('not an older iPhone, nor an app build without the plugin', async () => {
    expect(await (await load('ios', async () => ({ ok: false }))).nativeGlass()).toBe(false);
    expect(await (await load('ios', async () => Promise.reject(new Error('not implemented')))).nativeGlass()).toBe(false);
  });

  it('never Android or the web, which are not even asked', async () => {
    for (const p of ['android', 'web']) {
      const m = await load(p, async () => ({ ok: true }));
      expect(await m.nativeGlass()).toBe(false);
      expect(m.ask).not.toHaveBeenCalled();
    }
  });
});

describe('where it goes', () => {
  const row = { x: 16, y: 780, w: 370, h: 62 };

  it('takes the page’s box as it is when WebKit measures on screen', async () => {
    const { onScreen } = await load('ios', async () => ({ ok: true }));
    expect(onScreen(row, 402, 402)).toEqual(row);
  });

  it('scales it when WebKit measures inside the app’s zoom', async () => {
    const { onScreen } = await load('ios', async () => ({ ok: true }));
    // At 125% the app is laid out 320 wide and fills 400.
    expect(onScreen({ x: 16, y: 600, w: 288, h: 62 }, 320, 400)).toEqual({ x: 20, y: 750, w: 360, h: 77.5 });
  });
});

describe('what covers it', () => {
  const bar = { x: 16, y: 780, w: 370, h: 62 };

  it('a layer over the whole screen does; a message above the bar does not', async () => {
    const { reaches } = await load('ios', async () => ({ ok: true }));
    expect(reaches({ x: 0, y: 0, w: 402, h: 874 }, bar)).toBe(true);
    expect(reaches({ x: 60, y: 716, w: 280, h: 48 }, bar)).toBe(false);
  });
});

describe('the two sides agree', () => {
  const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

  it('on the plugin’s name and what it can be asked', () => {
    const swift = read('../../ios/App/App/OrpitViewController.swift');
    const ts = read('../lib/nativeBar.ts');
    expect(swift).toContain('registerPluginInstance(OrbitGlassPlugin())');
    const name = /jsName = "(\w+)"/.exec(swift)?.[1];
    expect(ts).toContain(`registerPlugin<OrbitGlassPlugin>('${name}')`);
    const native = [...swift.matchAll(/CAPPluginMethod\(name: "(\w+)"/g)].map((m) => m[1]).sort();
    const asked = [...new Set([...ts.matchAll(/OrbitGlass\.(\w+)\(/g)].map((m) => m[1]))].filter((x) => x !== 'addListener').sort();
    expect(asked).toEqual(native);
    const said = /notifyListeners\("(\w+)"/.exec(swift)?.[1];
    expect(ts).toContain(`OrbitGlass.addListener('${said}'`);
  });
});
