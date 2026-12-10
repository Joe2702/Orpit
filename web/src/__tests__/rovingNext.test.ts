import { describe, it, expect } from 'vitest';
import { rovingNext } from '../lib/a11y';

// The arrow keys in a segmented control (Segmented, ui.tsx).
describe('rovingNext', () => {
  it('moves right to the next option in English', () => {
    expect(rovingNext('ArrowRight', 1, 4, false)).toBe(2);
    expect(rovingNext('ArrowLeft', 1, 4, false)).toBe(0);
  });

  it('mirrors left and right in Arabic', () => {
    expect(rovingNext('ArrowRight', 1, 4, true)).toBe(0);
    expect(rovingNext('ArrowLeft', 1, 4, true)).toBe(2);
  });

  it("doesn't mirror up and down", () => {
    expect(rovingNext('ArrowDown', 1, 4, true)).toBe(2);
    expect(rovingNext('ArrowUp', 1, 4, true)).toBe(0);
  });

  it('jumps to the ends', () => {
    expect(rovingNext('Home', 2, 4, false)).toBe(0);
    expect(rovingNext('End', 0, 4, true)).toBe(3);
  });

  it('wraps around', () => {
    expect(rovingNext('ArrowRight', 3, 4, false)).toBe(0);
    expect(rovingNext('ArrowLeft', 0, 4, false)).toBe(3);
  });

  it('starts from the first option when none is chosen', () => {
    expect(rovingNext('ArrowRight', -1, 4, false)).toBe(1);
  });

  it('ignores other keys', () => {
    expect(rovingNext('Enter', 1, 4, false)).toBeNull();
    expect(rovingNext('ArrowRight', 0, 0, false)).toBeNull();
  });
});
