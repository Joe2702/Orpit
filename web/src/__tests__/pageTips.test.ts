import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIPS, tipsDue } from '../lib/pageTips';
import { hadKey, stillThere, tipsAfter, tipsHad, tipsLeft, whenStill } from '../lib/tipRules';
import { tourHad } from '../lib/quickTour';
import { handleGuest, freshGuestState } from '../lib/guest';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8');

// The file each page is drawn in.
const FILES: Record<string, string> = {
  home: 'Home', finances: 'Finances', workouts: 'workouts/Home', sleep: 'Sleep', habits: 'Habits',
  todos: 'Todos', analytics: 'Analytics', notes: 'Notes', reflections: 'Reflections', you: 'You', friends: 'friends/Friends',
};
const pages = Object.entries(TIPS);

describe('each page’s tips', () => {
  it('cover every main page', () => {
    expect(Object.keys(TIPS).sort()).toEqual(Object.keys(FILES).sort());
  });

  it('are two to four short lines a page', () => {
    for (const [page, tips] of pages) {
      expect(tips.length, page).toBeGreaterThanOrEqual(2);
      expect(tips.length, page).toBeLessThanOrEqual(4);
      for (const x of tips) expect(x.line.split(' ').length, x.line).toBeLessThanOrEqual(8);
    }
  });

  it('point at things their page still has', () => {
    const shared = read('ui.tsx');
    for (const [page, tips] of pages) {
      const own = read(`screens/${FILES[page]}.tsx`);
      for (const { at } of tips) {
        const mark = new RegExp(`tip=("${at}"|\\{[^}]*'${at}')`);
        expect(mark.test(own) || mark.test(shared), `${page}: ${at}`).toBe(true);
      }
    }
  });
});

describe('when a page’s tips are due', () => {
  const p = { email: 'a@b.c', tipsOn: true, tipsSeen: ['sleep'] };
  afterEach(() => {
    tipsHad.clear();
    tourHad.by = null;
  });

  it('once each, and never with the switch off', () => {
    expect(tipsDue(p, 'finances', false)).toBe(true);
    expect(tipsDue(p, 'sleep', false)).toBe(false);
    expect(tipsDue({ ...p, tipsOn: false }, 'finances', false)).toBe(false);
  });

  it('only on pages that have some', () => {
    expect(tipsDue(p, 'settings', false)).toBe(false);
  });

  it('Today’s wait for the next launch after the bar tour; other pages don’t', () => {
    tourHad.by = p.email;
    expect(tipsDue(p, 'home', false)).toBe(false);
    expect(tipsDue(p, 'finances', false)).toBe(true);
  });

  it('not again on an answer from before they were saved', () => {
    tipsHad.add(hadKey(p.email, 'finances'));
    expect(tipsLeft(p, 'finances', false)).toBe(false);
    expect(tipsLeft({ ...p, email: 'd@e.f' }, 'finances', false)).toBe(true);
  });

  it('wait for a server that can remember them, but not on the phone’s own copy', () => {
    expect(tipsLeft({ email: 'a@b.c' }, 'finances', false)).toBe(false);
    expect(tipsLeft({ email: 'a@b.c' }, 'finances', true)).toBe(true);
  });
});

describe('what’s there to point at', () => {
  const page = (...shown: string[]) =>
    ({ querySelectorAll: (q: string) => shown.filter((s) => q === `[data-tip="${s}"]`).map(() => ({ getClientRects: () => [1] })) }) as unknown as ParentNode;
  const tips = [{ at: 'x', line: 'x' }, { at: 'y', line: 'y' }, { at: 'z', line: 'z' }];

  it('passes over what the page hasn’t got', () => {
    expect(stillThere(tips, page('x', 'z')).map((s) => s.at)).toEqual(['x', 'z']);
  });
  it('leaves a page with only one thing on it alone', () => {
    expect(stillThere(tips, page('x'))).toEqual([]);
    expect(stillThere(tips, null)).toEqual([]);
  });
});

describe('remembering them', () => {
  it('pages add up, and turning tips on starts them afresh', () => {
    expect(tipsAfter({ tipsSeen: ['home'] }, { tipsSeen: ['home', 'sleep'] })).toEqual({ tipsSeen: ['home', 'sleep'] });
    expect(tipsAfter({ tipsSeen: ['home'] }, { tipsOn: false })).toEqual({ tipsOn: false });
    expect(tipsAfter({ tipsSeen: ['home'] }, { tipsOn: true })).toEqual({ tipsOn: true, tipsSeen: [] });
  });
  it('works without an account too', () => {
    const db = freshGuestState();
    handleGuest(db, 'PATCH', '/me', { tipsSeen: ['finances'] });
    handleGuest(db, 'PATCH', '/me', { tipsSeen: ['sleep'] });
    expect(db.profile.tipsSeen).toEqual(['finances', 'sleep']);
    handleGuest(db, 'PATCH', '/me', { tipsOn: false });
    expect(tipsDue(db.profile, 'habits', true)).toBe(false);
  });
});

describe('starting only once the page is left alone', () => {
  const doc = { hidden: false, activeElement: null as unknown };
  let on: Record<string, (() => void)[]>;
  beforeEach(() => {
    on = {};
    vi.useFakeTimers();
    vi.stubGlobal('document', Object.assign(doc, { hidden: false, activeElement: null }));
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      addEventListener: (k: string, f: () => void) => (on[k] ??= []).push(f),
      removeEventListener: (k: string, f: () => void) => (on[k] = (on[k] ?? []).filter((x) => x !== f)),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const fire = (k: string) => [...(on[k] ?? [])].forEach((f) => f());

  it('starts after a moment, once', () => {
    const start = vi.fn(() => true);
    whenStill(start);
    vi.advanceTimersByTime(650);
    expect(start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(5000);
    expect(start).toHaveBeenCalledTimes(1);
    expect(on.scroll).toEqual([]);
  });

  it('waits out a scroll and a touch', () => {
    const start = vi.fn(() => true);
    whenStill(start);
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(400);
      fire(i % 2 ? 'scroll' : 'pointerdown');
    }
    expect(start).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('never starts while someone types', () => {
    const start = vi.fn(() => true);
    doc.activeElement = { tagName: 'INPUT' };
    whenStill(start);
    vi.advanceTimersByTime(3000);
    expect(start).not.toHaveBeenCalled();
    doc.activeElement = null;
    vi.advanceTimersByTime(600);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('gives up on a page that never has them, and stops when it’s left', () => {
    const never = vi.fn(() => false);
    whenStill(never);
    vi.advanceTimersByTime(60_000);
    expect(never).toHaveBeenCalledTimes(12);
    const start = vi.fn(() => true);
    whenStill(start)();
    vi.advanceTimersByTime(5000);
    expect(start).not.toHaveBeenCalled();
  });
});
