import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false }, registerPlugin: () => ({}) }));

import { TEXT_CHOICES, TEXT_DEFAULT, applyScale, choiceIndex, effectiveScale, percent, phoneScale, splitScale } from '../lib/textScale';

describe('effectiveScale', () => {
  it('is the phone times the in-app choice', () => {
    expect(effectiveScale(1, 1)).toBe(1);
    expect(effectiveScale(1.3, 1)).toBeCloseTo(1.3);
    expect(effectiveScale(1.15, 1.2)).toBeCloseTo(1.38);
  });

  it('stays within 0.85–1.6', () => {
    expect(effectiveScale(0.8, 0.9)).toBe(0.85);
    expect(effectiveScale(2, 1.2)).toBe(1.6);
  });

  it('treats nonsense as 100%', () => {
    expect(effectiveScale(NaN, 1)).toBe(1);
    expect(effectiveScale(1, 0)).toBe(1);
  });
});

describe('splitScale', () => {
  it('leaves a phone at 100% alone', () => {
    expect(splitScale(1, 390)).toEqual({ zoom: 1, root: 1 });
  });

  it('zooms only as far as leaves a 320px layout, then grows the text', () => {
    const s = splitScale(1.6, 360);
    expect(s.zoom).toBeCloseTo(360 / 320);
    expect(s.root).toBeCloseTo(1.6 / (360 / 320));
    expect(s.zoom * s.root).toBeCloseTo(1.6);
  });

  it('zooms all the way on a wide screen', () => {
    expect(splitScale(1.2, 430)).toEqual({ zoom: 1.2, root: 1 });
  });

  it('never zooms on a 320px phone', () => {
    expect(splitScale(1.3, 320)).toEqual({ zoom: 1, root: 1.3 });
  });

  it('shrinks with zoom, which only widens the layout', () => {
    expect(splitScale(0.9, 320)).toEqual({ zoom: 0.9, root: 1 });
  });
});

describe('the in-app picker', () => {
  it('starts someone new on the first and smallest step', () => {
    // The server's default for a new account: server/test/textSize.test.ts.
    expect(TEXT_DEFAULT).toBe(0.9);
    expect(TEXT_DEFAULT).toBe(TEXT_CHOICES[0]);
    expect(TEXT_DEFAULT).toBe(Math.min(...TEXT_CHOICES));
  });

  it('shows saved values as their nearest step, old ones included', () => {
    expect(choiceIndex(1)).toBe(1);
    expect(choiceIndex(0.9)).toBe(0);
    expect(choiceIndex(1.2)).toBe(TEXT_CHOICES.length - 1);
    expect(choiceIndex(1.4)).toBe(TEXT_CHOICES.length - 1);
    expect(choiceIndex(undefined)).toBe(1);
  });

  it('says the phone size as a percentage', () => {
    expect(percent(1.3)).toBe('130%');
    expect(percent(0.85)).toBe('85%');
  });
});

describe('applyScale', () => {
  const el = () => {
    const props: Record<string, string> = {};
    return { style: { fontSize: 'x', setProperty: (k: string, v: string) => (props[k] = v) }, props } as unknown as HTMLElement & { props: Record<string, string> };
  };

  it('puts zoom on the app root and the rest on <html> as a percentage', () => {
    const root = el();
    const html = el();
    applyScale(root, html, { zoom: 1.125, root: 1.4222222 });
    expect((root as unknown as { props: Record<string, string> }).props.zoom).toBe('1.125');
    expect(html.style.fontSize).toBe('142.22%');
  });

  it('clears both at 100%, so the browser setting rules', () => {
    const root = el();
    const html = el();
    applyScale(root, html, { zoom: 1, root: 1 });
    expect((root as unknown as { props: Record<string, string> }).props.zoom).toBe('');
    expect(html.style.fontSize).toBe('');
  });
});

describe('phoneScale', () => {
  it('is 1 in a browser', async () => {
    expect(await phoneScale()).toBe(1);
  });
});

// On a phone: the OrbitText plugin answers (Android's font scale, or iOS's
// Dynamic Type size as a factor), or (an app build without it) rejects, and
// the app carries on at 100%.
describe('phoneScale on a phone', () => {
  const store: Record<string, string> = {};
  const native = async (fontScale: () => Promise<{ fontScale: number }>) => {
    vi.resetModules();
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true }, registerPlugin: () => ({ fontScale }) }));
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => (store[k] = v) });
    return import('../lib/textScale');
  };
  afterEach(() => {
    vi.doUnmock('@capacitor/core');
    vi.unstubAllGlobals();
    for (const k of Object.keys(store)) delete store[k];
  });

  it("reads the phone's font scale", async () => {
    const m = await native(() => Promise.resolve({ fontScale: 1.3 }));
    expect(await m.phoneScale()).toBe(1.3);
  });

  it("reads an iPhone's Dynamic Type size the same way", async () => {
    // Extra Extra Large: body text at 23 pt instead of 17.
    const m = await native(() => Promise.resolve({ fontScale: 23 / 17 }));
    expect(await m.phoneScale()).toBeCloseTo(1.353, 3);
  });

  it('is 1 when the plugin is missing', async () => {
    const m = await native(() => Promise.reject(new Error('not implemented')));
    expect(await m.phoneScale()).toBe(1);
  });

  it('is 1 when the answer is nonsense', async () => {
    const m = await native(() => Promise.resolve({ fontScale: NaN }));
    expect(await m.phoneScale()).toBe(1);
  });

  it('remembers the last answer for the next launch', async () => {
    const m = await native(() => Promise.resolve({ fontScale: 1.15 }));
    expect(m.lastPhoneScale()).toBe(1);
    await m.phoneScale();
    expect(m.lastPhoneScale()).toBe(1.15);
  });

  it("remembers the account's choice, and is 1 for whoever was here before it was kept", async () => {
    const m = await native(() => Promise.resolve({ fontScale: 1 }));
    expect(m.lastChoice()).toBe(1);
    m.rememberChoice(0.9);
    expect(m.lastChoice()).toBe(0.9);
  });
});
