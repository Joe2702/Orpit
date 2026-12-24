import { describe, it, expect } from 'vitest';
import { bubble, hole, spring } from '../TabLens';

// The tab bar's bubble where the phone doesn't have Apple's own (TabLens).

describe('the pill and its bubble', () => {
  it('at rest is the pill: its own width, inside the bar, nothing magnified', () => {
    expect(bubble(80, 65, 0, 0)).toEqual({ left: 80, top: 5, width: 65, height: 52, zoom: 1 });
    // Speed alone doesn't stretch a pill.
    expect(bubble(80, 65, 0, 2000).width).toBe(65);
  });

  it('out, it’s taller than the bar, wider, and still in the middle of its tab', () => {
    const b = bubble(80, 65, 1, 0);
    expect(b.top).toBeLessThan(0);
    expect(b.top + b.height).toBeGreaterThan(62);
    expect(b.left + b.width / 2).toBeCloseTo(80 + 65 / 2);
    expect(b.zoom).toBeGreaterThan(1.1);
  });

  it('is drawn out by its speed, either way, up to a point', () => {
    const still = bubble(80, 65, 1, 0);
    for (const v of [1500, -1500]) {
      expect(bubble(80, 65, 1, v).width).toBeGreaterThan(still.width);
      expect(bubble(80, 65, 1, v).height).toBeLessThan(still.height);
    }
    expect(bubble(80, 65, 1, 90000)).toEqual(bubble(80, 65, 1, 900));
  });

  it('gets to its tab and stays there', () => {
    let [x, v] = [0, 0];
    for (let i = 0; i < 120; i++) [x, v] = spring(x, v, 200, 330, 31, 1 / 120);
    expect(x).toBeCloseTo(200, 0);
    expect(Math.abs(v)).toBeLessThan(5);
  });

  it('doesn’t fly off when the phone drops frames', () => {
    // 32 ms is the longest step taken, in two halves.
    let [x, v] = [0, 0];
    for (let i = 0; i < 80; i++) [x, v] = spring(x, v, 200, 900, 54, 0.016);
    expect(x).toBeCloseTo(200, 0);
  });

  it('cuts a pill-shaped hole, never a broken path', () => {
    expect(hole(bubble(80, 65, 0, 0))).toBe('path(evenodd, "M-400 -400H4000V400H-400Z M106.00 5.00H119.00A26.00 26.00 0 0 1 119.00 57.00H106.00A26.00 26.00 0 0 1 106.00 5.00Z")');
    expect(hole(bubble(-6, 40, 1.1, 5000))).not.toMatch(/NaN|e[-+]/);
  });
});
