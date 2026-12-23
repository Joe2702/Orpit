import { describe, expect, it, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

const h = vi.hoisted(() => ({ calls: [] as [string, unknown][], platform: 'android' }));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => h.platform !== 'web', getPlatform: () => h.platform },
  SystemBars: { setStyle: (o: unknown) => (h.calls.push(['style', o]), Promise.resolve()) },
  SystemBarsStyle: { Dark: 'DARK', Light: 'LIGHT' },
  registerPlugin: () => ({ setColor: (o: unknown) => (h.calls.push(['color', o]), Promise.resolve()) }),
}));
import { COVER, coverOf, dimmed, paintBars } from '../lib/systemBars';
import { launchUsed } from '../lib/shortcuts';

const at = (o: Partial<Parameters<typeof coverOf>[0]>) => coverOf({ locked: false, intro: false, report: false, authed: true, screen: 'home', ...o });

beforeEach(() => {
  h.calls.length = 0;
  h.platform = 'android';
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  vi.stubGlobal('document', { querySelector: () => ({}) });
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => ' #f3f3f5' }));
});

describe('the strips behind the phone bars', () => {
  it('follow the theme on ordinary screens', () => {
    expect(at({})).toBeNull();
    paintBars(false, null);
    expect(h.calls).toEqual([
      ['style', { style: 'LIGHT' }],
      ['color', { color: '#f3f3f5', keep: true }],
    ]);
  });
  it('take the dark of whatever covers the app, the lock first', () => {
    expect(at({ locked: true, report: true })).toBe('cover');
    expect(at({ intro: true })).toBe('intro');
    expect(at({ authed: false, screen: 'welcome' })).toBe('welcome');
    // Signed out, a lock that is still on covers nothing.
    expect(at({ authed: false, locked: true, screen: 'signin' })).toBeNull();
    paintBars(true, 'welcome');
    expect(h.calls[1]).toEqual(['color', { color: COVER.welcome, keep: true }]);
  });
  it('dim with the page under a sheet or a question, and are not kept that way', () => {
    // --panel-dim over #f3f3f5, once and twice.
    expect(dimmed('#f3f3f5', 0)).toBe('#f3f3f5');
    expect(dimmed('#f3f3f5', 1)).toBe('#c2c2c4');
    expect(dimmed('#f3f3f5', 2)).toBe('#9c9c9d');
    paintBars(false, null, 1);
    expect(h.calls[1]).toEqual(['color', { color: '#c2c2c4', keep: false }]);
    const src = (f: string) => readFileSync(`src/${f}`, 'utf8');
    // One dim everywhere: behind the sheet, and behind every question.
    expect(src('theme.css').match(/--panel-dim:.*/g)).toEqual(['--panel-dim: rgba(0, 0, 0, 0.2);']);
    expect(src('skins.css')).not.toContain('--panel-dim');
    expect(src('App.tsx').split("background: 'var(--panel-dim)'")).toHaveLength(2);
    expect(src('QuestionBox.tsx')).toContain("background: 'var(--panel-dim)'");
    expect(src('PasswordDialog.tsx')).toContain('<GlassBox');
  });
  it('are only painted on Android', () => {
    h.platform = 'ios';
    paintBars(true, null);
    expect(h.calls.map((c) => c[0])).toEqual(['style']);
    h.platform = 'web';
    paintBars(true, null);
    expect(h.calls).toHaveLength(1);
  });
  it('match the colours those screens really use', () => {
    const src = (f: string) => readFileSync(`src/${f}`, 'utf8');
    expect(src('screens/Welcome.tsx')).toContain(`background: '${COVER.welcome}'`);
    expect(src('screens/Intro.tsx')).toContain(`background: '${COVER.intro}'`);
    expect(src('LockScreen.tsx')).toContain(`background: '${COVER.cover}'`);
    expect(src('StoryShell.tsx')).toContain(`background: '${COVER.cover}'`);
  });
});

describe('the link that opened the app', () => {
  it('is followed once, not again after the page reloads', () => {
    expect(launchUsed()).toBe(false);
    expect(launchUsed()).toBe(true);
  });
});
