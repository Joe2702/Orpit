import { describe, expect, it } from 'vitest';
import { feelOf } from '../lib/haptics';

// The app describes feedback as navigator.vibrate patterns; in the phone app
// lib/haptics turns them into the native engine's feedback types.
describe('haptic patterns', () => {
  it('turns short taps into a light impact', () => {
    expect(feelOf(6)).toBe('light');
    expect(feelOf(12)).toBe('light');
  });

  it('turns longer buzzes into a medium impact', () => {
    expect(feelOf(14)).toBe('medium');
    expect(feelOf(18)).toBe('medium');
  });

  it('turns the day-complete pattern into a success notification', () => {
    expect(feelOf([14, 70, 28])).toBe('success');
  });

  it('turns other patterns into a medium impact', () => {
    expect(feelOf([8, 40, 8])).toBe('medium');
  });

  it('keeps a chart scrub to the selection tick', () => {
    expect(feelOf('selection')).toBe('selection');
  });
});
