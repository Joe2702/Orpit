import { describe, it, expect } from 'vitest';
import { minutes } from '../lib/format';

// Durations read one way everywhere: "2h 57m", "3h", "157h", never "157 h".

describe('minutes', () => {
  it('writes durations without a space before the h', () => {
    expect(minutes(45)).toBe('45 min');
    expect(minutes(125)).toBe('2h 05m');
    expect(minutes(180)).toBe('3h');
    expect(minutes(157 * 60)).toBe('157h');
  });
});
