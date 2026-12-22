import { describe, it, expect, beforeEach } from 'vitest';

// A localStorage with keys and a length, as the page cache walks them.
const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
};

const { reflectionDay, reflectionDue, skippedDays, skipMessage } = await import('../lib/reflection');
const { buildRecap, defaultRecapMonth, stepPercentile } = await import('../lib/recap');
const { recapSlides } = await import('../screens/RecapStory');
const P = await import('../lib/pages');
const { freshGuestState, handleGuest } = await import('../lib/guest');
const { toBackup, hasEntries } = await import('../lib/guestImport');
const { enqueue, queuedOps, clearQueue, isQueueable } = await import('../lib/offline');
import type { AppState, Page } from '../types';

// "Get better tomorrow", Notes and the monthly recap: the rules under the
// screens, the guest store's stand-in for the server, and the offline queue.

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();
const base = (over: Partial<AppState> = {}): AppState => ({ ...freshGuestState(at(2026, 10, 20)), ...over });
const refl = (day: string, summary: string | null = 'ok', body: string | null = null) => ({ day, summary, body, ts: 0 });

beforeEach(() => {
  mem.clear();
  clearQueue();
});

describe('when Today asks for a reflection', () => {
  it('is the evening for today, and the small hours for yesterday', () => {
    expect(reflectionDay(at(2026, 11, 18, 17))).toBeNull();
    expect(reflectionDay(at(2026, 11, 18, 18))).toBe('2026-12-18');
    expect(reflectionDay(at(2026, 11, 18, 23))).toBe('2026-12-18');
    expect(reflectionDay(at(2026, 11, 19, 2))).toBe('2026-12-18');
    // Across a month's end.
    expect(reflectionDay(at(2026, 11, 1, 1))).toBe('2026-11-30');
  });
  it('stops asking once that day is written', () => {
    const s = base({ reflections: [refl('2026-12-18')] });
    expect(reflectionDue(s, at(2026, 11, 18, 21))).toBeNull();
    expect(reflectionDue(base(), at(2026, 11, 18, 21))).toBe('2026-12-18');
  });
  it('never asks someone new about a day before they had Orpit', () => {
    const s = freshGuestState(at(2026, 11, 19, 1));
    expect(reflectionDue(s, at(2026, 11, 19, 2))).toBeNull();
    expect(reflectionDue(s, at(2026, 11, 19, 21))).toBe('2026-12-19');
  });
});

describe('days skipped', () => {
  it('counts from when the account began, up to yesterday, and today once written', () => {
    // Account from 20 November; it's 10 December.
    const s = base({ reflections: [refl('2026-11-20'), refl('2026-11-25'), refl('2026-12-02'), refl('2026-12-10')] });
    expect(skippedDays(s, 2026, 10, at(2026, 11, 10))).toEqual({ days: 11, written: 2, skipped: 9, rate: 9 / 11 });
    // December: days 1 to 9, and today because it's written.
    expect(skippedDays(s, 2026, 11, at(2026, 11, 10))).toMatchObject({ days: 10, written: 2, skipped: 8 });
    // Today not written yet doesn't count against it.
    const noToday = base({ reflections: [refl('2026-12-02')] });
    expect(skippedDays(noToday, 2026, 11, at(2026, 11, 10))).toMatchObject({ days: 9, written: 1, skipped: 8 });
    // A month before the account, or still to come: nothing to count.
    expect(skippedDays(s, 2026, 9, at(2026, 11, 10)).days).toBe(0);
    expect(skippedDays(s, 2027, 0, at(2026, 11, 10)).days).toBe(0);
  });
  it('says something kinder the fewer were skipped', () => {
    expect(skipMessage({ days: 0, written: 0, skipped: 0, rate: 0 })).toBeNull();
    expect(skipMessage({ days: 30, written: 30, skipped: 0, rate: 0 })).toMatch(/Not one day/);
    expect(skipMessage({ days: 30, written: 27, skipped: 3, rate: 0.1 })).toBe('Nearly every evening written. Keep it going.');
    expect(skipMessage({ days: 30, written: 18, skipped: 12, rate: 0.4 })).toMatch(/after dinner/);
    expect(skipMessage({ days: 30, written: 2, skipped: 28, rate: 28 / 30 })).toMatch(/One line a night/);
    expect(skipMessage({ days: 30, written: 0, skipped: 30, rate: 1 })).toMatch(/Every day skipped/);
  });
});

describe('where a step count stands', () => {
  it('puts the study’s typical day in the middle and 10,000 near the top', () => {
    // Median of the log-normal: 4,961 × e^(−σ²/2).
    expect(stepPercentile(4378)).toBe(50);
    expect(stepPercentile(7500)).toBe(86);
    expect(stepPercentile(10000)).toBe(95);
    expect(stepPercentile(2000)).toBeLessThan(10);
  });
  it('stays between 1 and 99', () => {
    expect(stepPercentile(0)).toBe(1);
    expect(stepPercentile(80000)).toBe(99);
  });
});

describe('the monthly recap', () => {
  const s = base({
    steps: [
      { day: '2026-11-21', count: 8000, source: null },
      { day: '2026-11-22', count: 4000, source: null },
      { day: '2026-12-01', count: 99999, source: null },
    ],
    txns: [
      { id: 'a', name: 'Lunch', cat: 'Food', amount: -300, income: false, accId: '11', toAccId: null, adjust: false, note: null, photo: false, ts: at(2026, 10, 21) },
      { id: 'b', name: 'Taxi', cat: 'Transport', amount: -120, income: false, accId: '11', toAccId: null, adjust: false, note: null, photo: false, ts: at(2026, 10, 22) },
      { id: 'c', name: 'Dinner', cat: 'Food', amount: -200, income: false, accId: '11', toAccId: null, adjust: false, note: null, photo: false, ts: at(2026, 10, 23) },
      { id: 'd', name: 'Salary', cat: 'Salary', amount: 9000, income: true, accId: '11', toAccId: null, adjust: false, note: null, photo: false, ts: at(2026, 10, 25) },
      { id: 'e', name: 'To savings', cat: 'Transfer', amount: -1000, income: false, accId: '11', toAccId: '99', adjust: false, note: null, photo: false, ts: at(2026, 10, 26) },
    ],
    checkins: [
      { habitId: '3', day: '2026-11-20' },
      { habitId: '3', day: '2026-11-21' },
      { habitId: '3', day: '2026-11-22' },
      { habitId: '6', day: '2026-11-21' },
    ],
    pages: [
      { day: '2026-11-21', typeface: 'serif', size: 'md', ink: 'ink', paper: 'white', chars: 40, words: 8, preview: 'A short one', marks: 0, ts: 0 },
      { day: '2026-11-24', typeface: 'hand', size: 'md', ink: 'ink', paper: 'white', chars: 300, words: 60, preview: 'The long one', marks: 2, ts: 0 },
      { day: '2026-12-02', typeface: 'serif', size: 'md', ink: 'ink', paper: 'white', chars: 9000, words: 1500, preview: 'Next month', marks: 0, ts: 0 },
    ],
    reflections: [refl('2026-11-20'), refl('2026-11-29')],
  });
  const r = buildRecap(s, 2026, 10, at(2026, 11, 5));

  it('adds up the month’s steps and places their average', () => {
    expect(r.steps).toEqual({ total: 12000, days: 2, avg: 6000, percentile: stepPercentile(6000) });
  });
  it('counts spending as Money does: no income, no transfers', () => {
    expect(r.money).toEqual({ spent: 620, topCat: 'Food', topAmount: 500 });
  });
  it('gives each habit the share of its planned days done', () => {
    // From 20 to 30 November: 11 days.
    const water = r.habits.find((h) => h.name === 'Drink water')!;
    expect([water.done, water.planned, water.pct]).toEqual([3, 11, 27]);
    expect(r.habits[0].pct).toBeGreaterThanOrEqual(r.habits[r.habits.length - 1].pct);
  });
  it('finds the longest note of that month only', () => {
    expect(r.note).toEqual({ day: '2026-11-24', words: 60, preview: 'The long one…' });
  });
  it('counts the reflections skipped, with a word on it', () => {
    expect(r.reflections).toMatchObject({ days: 11, written: 2, skipped: 9 });
    expect(r.reflections.message).toMatch(/Most days skipped/);
  });
  it('leaves out what there’s nothing behind', () => {
    const empty = buildRecap(base(), 2026, 10, at(2026, 11, 5));
    expect([empty.steps, empty.money, empty.note]).toEqual([null, null, null]);
  });
  it('tells it a slide at a time, the picture last, skipping what there’s nothing behind', () => {
    expect(recapSlides(r)).toEqual(['intro', 'steps', 'crowd', 'money', 'top', 'habits', 'note', 'reflect', 'card']);
    expect(recapSlides({ ...r, steps: null, money: null, habits: [], note: null })).toEqual(['intro', 'reflect', 'card']);
  });
  it('opens on last month for the first days of a new one', () => {
    expect(defaultRecapMonth(at(2026, 11, 2))).toEqual({ year: 2026, month: 10 });
    expect(defaultRecapMonth(at(2027, 0, 1))).toEqual({ year: 2026, month: 11 });
    expect(defaultRecapMonth(at(2026, 11, 18))).toEqual({ year: 2026, month: 11 });
  });
});

describe('pages', () => {
  it('adds a sheet of paper near the end, and only there', () => {
    expect(P.morePaper(800, 500, 800, 9000)).toBe(800);
    expect(P.morePaper(800, 100, 800, 9000)).toBe(1520);
    // No further than a page can be drawn on, and never shorter.
    expect(P.morePaper(8900, 0, 800, 9000)).toBe(9000);
    expect(P.morePaper(9500, 0, 800, 9000)).toBe(9500);
  });
  it('keeps strokes on the page, in whole units, within the limits', () => {
    const out = P.cleanStrokes([
      { t: 'hl', c: 'rose', w: 30, p: [1.4, 2.6, 2000, -5] },
      { t: 'pen', c: 'nope', w: 0, p: [5, 5] },
      { t: 'pen', p: [] },
      null,
    ]);
    expect(out).toEqual([
      { t: 'hl', c: 'rose', w: 30, p: [1, 3, 1000, 0] },
      { t: 'pen', c: 'ink', w: 1, p: [5, 5] },
    ]);
    const many = Array.from({ length: 2000 }, () => ({ t: 'pen', p: [1, 1, 2, 2] }));
    expect(P.cleanStrokes(many)).toHaveLength(P.MAX_STROKES);
  });
  it('drops points on a straight run and keeps the corners', () => {
    const line = [0, 0, 10, 0, 20, 0, 30, 0, 40, 0, 40, 10, 40, 20, 40, 30];
    expect(P.simplify(line)).toEqual([0, 0, 40, 0, 40, 30]);
    expect(P.simplify([5, 5])).toEqual([5, 5]);
  });
  it('knows a stroke the eraser touches', () => {
    const s = { t: 'pen' as const, c: 'ink', w: 4, p: [0, 0, 100, 0] };
    expect(P.strokeNear(s, 50, 10, 10)).toBe(true);
    expect(P.strokeNear(s, 50, 30, 10)).toBe(false);
  });
  it('files pages by year, then month, newest first', () => {
    const meta = (day: string) => P.pageMeta(P.cleanPage(day, { body: day }));
    const tree = P.pageTree([meta('2025-03-02'), meta('2026-12-01'), meta('2026-12-15'), meta('2026-01-09')]);
    expect(tree.map((y) => [y.year, y.months.map((m) => [m.month, m.pages.map((p) => p.day)])])).toEqual([
      [2026, [[11, ['2026-12-15', '2026-12-01']], [0, ['2026-01-09']]]],
      [2025, [[2, ['2025-03-02']]]],
    ]);
  });
  it('counts words and keeps a page’s outline for the list', () => {
    const p = P.cleanPage('2026-12-18', { body: '  Hello there,\nworld  \n\n', typeface: 'comic', ink: 'teal', strokes: [{ t: 'pen', c: 'ink', w: 4, p: [1, 1] }] }, 5);
    expect(P.pageMeta(p)).toEqual({ day: '2026-12-18', typeface: 'serif', size: 'md', ink: 'teal', paper: 'white', chars: 20, words: 3, preview: 'Hello there,\nworld', marks: 1, ts: 5 });
    expect(P.isBlank(P.cleanPage('x', { body: ' \n ' }))).toBe(true);
  });
  it('keeps the newest few pages on the phone, and none after signing out', () => {
    for (let i = 1; i <= 35; i++) P.cachePage({ ...P.cleanPage(`2026-01-${String(i).padStart(2, '0')}`, { body: 'x' }), ts: i });
    expect(P.cachedPage('2026-01-35')?.ts).toBe(35);
    expect(P.cachedPage('2026-01-01')).toBeNull();
    P.forgetPages();
    expect(P.cachedPage('2026-01-35')).toBeNull();
  });
  it('paints paper and ink in the seven colours, light whatever the theme', () => {
    expect(P.paperHex('white')).toBe('#ffffff');
    expect(P.paperHex('amber')).toMatch(/^#f[0-9a-f]{5}$/);
    expect(P.inkHex('unknown')).toBe(P.inkHex('ink'));
  });
});

describe('the guest store', () => {
  const NOW = at(2026, 11, 18, 21);
  it('keeps a reflection a day, and takes it back when emptied', () => {
    const db = freshGuestState(NOW);
    handleGuest(db, 'PUT', '/reflections/2026-12-18', { summary: 'Good\nday', body: 'Sleep by 11.' }, NOW);
    handleGuest(db, 'PUT', '/reflections/2026-12-17', { summary: 'Fine' }, NOW);
    expect(db.reflections!.map((r) => [r.day, r.summary, r.body])).toEqual([
      ['2026-12-18', 'Good day', 'Sleep by 11.'],
      ['2026-12-17', 'Fine', null],
    ]);
    handleGuest(db, 'PUT', '/reflections/2026-12-17', { summary: ' ', body: '' }, NOW);
    expect(db.reflections!.map((r) => r.day)).toEqual(['2026-12-18']);
    expect(() => handleGuest(db, 'PUT', '/reflections/soon', {}, NOW)).toThrow();
  });
  it('keeps pages whole beside the state, and hands the app their outlines', () => {
    const db = freshGuestState(NOW);
    const out = handleGuest(db, 'PUT', '/pages/2026-12-18', { body: 'Hi', typeface: 'hand', strokes: [{ t: 'pen', c: 'ink', w: 4, p: [1, 2, 3, 4] }] }, NOW) as AppState;
    expect(out.pages).toEqual([expect.objectContaining({ day: '2026-12-18', typeface: 'hand', words: 1, marks: 1 })]);
    expect((out as { pageDocs?: unknown }).pageDocs).toBeUndefined();
    const page = handleGuest(db, 'GET', '/pages/2026-12-18', {}, NOW) as Page;
    expect(page.strokes).toEqual([{ t: 'pen', c: 'ink', w: 4, p: [1, 2, 3, 4] }]);
    expect(handleGuest(db, 'GET', '/pages/2026-12-01', {}, NOW)).toBeNull();
    // On to the account: the export carries the pages in full, and the reflections.
    handleGuest(db, 'PUT', '/reflections/2026-12-18', { summary: 'x' }, NOW);
    const file = toBackup(db, NOW);
    expect(file.pages[0]).toMatchObject({ day: '2026-12-18', body: 'Hi', typeface: 'hand' });
    expect(file.reflections).toHaveLength(1);
    expect(hasEntries(db)).toBe(true);
    // A page wiped clean isn't kept.
    handleGuest(db, 'PUT', '/pages/2026-12-18', { body: '', strokes: [] }, NOW);
    expect(db.pages).toEqual([]);
  });
});

describe('saving offline', () => {
  it('queues a day’s reflection and page, keeping only the newest save of each', () => {
    expect(isQueueable('/reflections/2026-12-18', 'PUT')).toBe(true);
    expect(isQueueable('/pages/2026-12-18', 'PUT')).toBe(true);
    expect(isQueueable('/pages/2026-12-18', 'GET')).toBe(false);
    const at = Date.now();
    enqueue({ id: '1', path: '/pages/2026-12-18', method: 'PUT', body: '{"body":"a"}', at: at + 1 });
    enqueue({ id: '2', path: '/workouts', method: 'POST', at: at + 2 });
    enqueue({ id: '3', path: '/pages/2026-12-18', method: 'PUT', body: '{"body":"ab"}', at: at + 3 });
    enqueue({ id: '4', path: '/pages/2026-12-17', method: 'PUT', body: '{"body":"c"}', at: at + 4 });
    expect(queuedOps().map((o) => o.id)).toEqual(['2', '3', '4']);
  });
});
