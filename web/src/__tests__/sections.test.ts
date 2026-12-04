import { describe, it, expect } from 'vitest';
import { DEFAULT_SECTIONS, blankSection, groupByTime, isLocked, nextChange, sectionState, sectionWindow, sectionsOf, sectionsToSave, sectionsValid, newSectionId, tickBlocked } from '../lib/sections';
import type { DaySection } from '../types';

// Times of day for habits: each section runs until the next one starts, and
// with the lock on, a habit can't be ticked once its section is over.

const day = (h: number, m = 0) => new Date(2026, 11, 3, h, m).getTime();
const KEY = '2026-12-03';
const mine: DaySection[] = [
  { id: 'evening', name: 'Evening', start: '17:00' },
  { id: 'wake', name: 'Wake up', start: '05:00' },
  { id: 'morning', name: 'Morning', start: '08:00' },
  { id: 'afternoon', name: 'Afternoon', start: '12:00' },
];
const locked = { sections: mine, sectionLock: true };

describe('sections', () => {
  it('are Orpit’s four until the person sets their own, always earliest first', () => {
    expect(sectionsOf(null).map((s) => s.id)).toEqual(DEFAULT_SECTIONS.map((s) => s.id));
    expect(sectionsOf({ sections: mine }).map((s) => s.start)).toEqual(['05:00', '08:00', '12:00', '17:00']);
  });

  it('run until the next one starts, and the last until midnight', () => {
    const s = sectionsOf({ sections: mine });
    expect(sectionWindow(s, 'wake', day(10))).toEqual({ start: day(5), end: day(8) });
    expect(sectionWindow(s, 'evening', day(10))!.end).toBe(new Date(2026, 11, 4).getTime());
    expect(sectionState(s, 'wake', day(7, 59))).toBe('now');
    expect(sectionState(s, 'wake', day(8))).toBe('past');
    expect(sectionState(s, 'evening', day(9))).toBe('later');
  });
});

describe('the lock', () => {
  const wake = { slot: 'wake' };

  it('stops a Wake up habit being ticked once Morning has started', () => {
    expect(isLocked(locked, wake, KEY, day(7, 30))).toBe(false);
    expect(isLocked(locked, wake, KEY, day(8, 1))).toBe(true);
    expect(isLocked(locked, wake, KEY, day(8))).toBe(true);
  });

  it('allows ticking early, before the section has started', () => {
    expect(isLocked(locked, { slot: 'evening' }, KEY, day(6))).toBe(false);
  });

  it('applies to an earlier day whose section is long over', () => {
    expect(isLocked(locked, { slot: 'evening' }, '2026-12-02', day(1))).toBe(true);
  });

  it('never applies with the switch off, to All day habits, to removed sections or to Steps', () => {
    expect(isLocked({ sections: mine, sectionLock: false }, wake, KEY, day(23))).toBe(false);
    expect(isLocked(locked, { slot: null }, KEY, day(23))).toBe(false);
    expect(isLocked(locked, { slot: 'gone' }, KEY, day(23))).toBe(false);
    expect(isLocked(locked, { slot: 'wake', auto: 'steps' }, KEY, day(23))).toBe(false);
  });
});

describe('grouping today’s habits', () => {
  const habits = [
    { id: 'a', slot: null },
    { id: 'b', slot: 'evening' },
    { id: 'c', slot: 'wake' },
    { id: 'd', slot: 'gone' },
    { id: 'e', slot: 'wake' },
  ];

  it('follows the day, keeps only sections with habits, and puts All day last', () => {
    const g = groupByTime(habits, locked, day(9));
    expect(g.map((x) => x.section?.id ?? 'all')).toEqual(['wake', 'evening', 'all']);
    expect(g[0].items.map((x) => x.id)).toEqual(['c', 'e']);
    expect(g[0].state).toBe('past');
    expect(g[1].state).toBe('later');
    expect(g[2].items.map((x) => x.id)).toEqual(['a', 'd']);
  });

  it('is one plain group when no habit has a time of day', () => {
    const g = groupByTime([{ slot: null }, { slot: undefined }], null, day(9));
    expect(g).toHaveLength(1);
    expect(g[0].section).toBeNull();
  });

  it('gives an added section an id no other has', () => {
    expect(newSectionId([{ id: 's2', name: 'x', start: '01:00' }, { id: 's3', name: 'y', start: '02:00' }])).toBe('s4');
  });
});

describe('editing the times', () => {
  it('refuses a list with a blank name or two times at once', () => {
    expect(sectionsValid(mine)).toBe(true);
    expect(sectionsValid([...mine, { id: 'x', name: 'Again', start: '05:00' }])).toBe(false);
    expect(sectionsValid([{ id: 'x', name: '  ', start: '05:00' }])).toBe(false);
    expect(sectionsValid([])).toBe(false);
  });

  it('adds a new time after the latest, on a free hour', () => {
    expect(blankSection(mine).start).toBe('19:00');
    expect(blankSection([{ id: 'a', name: 'A', start: '23:00' }]).start).toBe('22:00');
  });

  it('stores nothing while it is still Orpit’s four, so their names follow the language', () => {
    const shown = (n: string) => n.toUpperCase();
    expect(sectionsToSave(DEFAULT_SECTIONS.map((s) => ({ ...s, name: shown(s.name) })).reverse(), shown)).toBeNull();
    expect(sectionsToSave(mine, (n) => n)).toBeNull();
    expect(sectionsToSave(mine, shown)!.map((s) => s.start)).toEqual(['05:00', '08:00', '12:00', '17:00']);
    expect(sectionsToSave([{ id: 'wake', name: ' Rise ', start: '05:00' }], (n) => n)).toEqual([{ id: 'wake', name: 'Rise', start: '05:00' }]);
  });
});

describe('the clock and the guard', () => {
  it('wakes Home when the next time starts, or at midnight after the last', () => {
    const s = sectionsOf({ sections: mine });
    expect(nextChange(s, day(9))).toBe(day(12));
    expect(nextChange(s, day(18))).toBe(new Date(2026, 11, 4).getTime());
  });

  it('blocks a late tick but never an untick', () => {
    const st = { profile: locked, habits: [{ id: 'h', slot: 'wake' }], checkins: [] as { habitId: string; day: string }[] } as never;
    expect(tickBlocked(st, 'h', KEY, day(9))).toBe(true);
    const done = { profile: locked, habits: [{ id: 'h', slot: 'wake' }], checkins: [{ habitId: 'h', day: KEY }] } as never;
    expect(tickBlocked(done, 'h', KEY, day(9))).toBe(false);
  });
});
