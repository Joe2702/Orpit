import { describe, it, expect } from 'vitest';
import { habitSubtitle } from '../lib/format';

// A habit row's one line of detail (audit VIS-12): the reminder time moved
// out of the middle of the row to the end of this line.

describe('habitSubtitle', () => {
  it('ends with the reminder time', () => {
    expect(habitSubtitle({ cue: 'In bed', days: '1111111', reminderTime: '22:00' })).toBe('In bed · 22:00');
  });

  it('leads with the section and falls back to the days', () => {
    expect(habitSubtitle({ days: '0111110', reminderTime: '07:30' }, 'Morning')).toBe('Morning · Mon – Fri · 07:30');
    expect(habitSubtitle({ days: '1111111' })).toBe('Every day');
  });

  it('shows no time for a paused habit, which sends no reminder', () => {
    expect(habitSubtitle({ cue: 'In bed', days: '1111111', reminderTime: '22:00', paused: true })).toBe('In bed');
  });
});
