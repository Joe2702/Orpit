import { describe, it, expect } from 'vitest';
import { DIM, PARALLAX, SWIPE_FLICK, dimAt, gestureAxis, shouldCommitSwipe, touchActionOwns, underOffset } from '../lib/screenMotion';

describe('swiping back', () => {
  const W = 390;

  it('goes back past a third of the width', () => {
    expect(shouldCommitSwipe(W / 3 + 1, W, 0)).toBe(true);
    expect(shouldCommitSwipe(W / 3 - 1, W, 0)).toBe(false);
  });

  it('goes back on a flick, however short', () => {
    expect(shouldCommitSwipe(30, W, SWIPE_FLICK + 1)).toBe(true);
    expect(shouldCommitSwipe(30, W, SWIPE_FLICK - 1)).toBe(false);
  });

  it('stays when flicked back towards the edge, however far it went', () => {
    expect(shouldCommitSwipe(W * 0.8, W, -SWIPE_FLICK - 1)).toBe(false);
    // A slow drift back past a third still goes.
    expect(shouldCommitSwipe(W * 0.8, W, -100)).toBe(true);
  });

  it('never goes back from nothing, or on a screen with no width', () => {
    expect(shouldCommitSwipe(0, W, 2000)).toBe(false);
    expect(shouldCommitSwipe(200, 0, 2000)).toBe(false);
    expect(shouldCommitSwipe(NaN, W, 2000)).toBe(false);
  });
});

describe('the screen underneath', () => {
  const W = 400;

  it('starts 30% towards the leading edge, dimmed, and ends in place, clear', () => {
    expect(underOffset(0, W)).toBe(-PARALLAX * W);
    expect(dimAt(0, W)).toBe(DIM);
    expect(underOffset(W, W)).toBe(-0);
    expect(dimAt(W, W)).toBe(0);
  });

  it('moves along with the top screen', () => {
    expect(underOffset(W / 2, W)).toBeCloseTo(-PARALLAX * W * 0.5);
    expect(dimAt(W / 2, W)).toBeCloseTo(DIM / 2);
  });

  it('stays put when a spring carries the top screen past either end', () => {
    expect(underOffset(-50, W)).toBe(underOffset(0, W));
    expect(underOffset(W + 80, W)).toBe(underOffset(W, W));
    expect(dimAt(W + 80, W)).toBe(0);
    expect(dimAt(10, 0)).toBe(0);
  });
});

describe('which way a touch is going', () => {
  it("doesn't decide in the first few px", () => {
    expect(gestureAxis(6, 6)).toBeNull();
    expect(gestureAxis(0, 0)).toBeNull();
  });

  it('decides on the larger movement once past them', () => {
    expect(gestureAxis(12, 3)).toBe('x');
    expect(gestureAxis(-12, 3)).toBe('x');
    expect(gestureAxis(3, 12)).toBe('y');
    expect(gestureAxis(3, -12)).toBe('y');
  });

  it('calls a true diagonal a scroll', () => {
    expect(gestureAxis(10, 10)).toBe('y');
  });
});

describe('controls that keep a drag for themselves', () => {
  it('leaves every drag to touch-action: none', () => {
    expect(touchActionOwns('none')).toBe(true);
    expect(touchActionOwns('none', 'x')).toBe(true);
    expect(touchActionOwns('none', 'y')).toBe(true);
  });

  it('leaves sideways drags to a pan-y row, and up-and-down ones to pan-x', () => {
    expect(touchActionOwns('pan-y', 'x')).toBe(true);
    expect(touchActionOwns('pan-y', 'y')).toBe(false);
    expect(touchActionOwns('pan-x', 'y')).toBe(true);
    expect(touchActionOwns('pan-x', 'x')).toBe(false);
    // With no direction asked about, only none counts.
    expect(touchActionOwns('pan-y')).toBe(false);
  });

  it('takes the drag on anything else', () => {
    expect(touchActionOwns('auto', 'x')).toBe(false);
    expect(touchActionOwns('manipulation', 'y')).toBe(false);
  });
});
