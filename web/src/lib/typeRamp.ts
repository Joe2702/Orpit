// The type ramp (theme.css, --t-*) as numbers, for the few places that have
// to reason about sizes in script: the figures that step down to fit their
// column. Sizes are px at the default 16px root; the CSS is in rem.

export const RAMP = {
  hero2: 72,
  hero: 56,
  large: 40,
  title1: 28,
  title2: 22,
  title3: 20,
  headline: 17,
  body: 17,
  callout: 16,
  sub: 15,
  foot: 13,
  cap: 12,
  cap2: 11,
} as const;

export type RampStep = keyof typeof RAMP;

/** The CSS for a step: `font-size: var(--t-title2)`. */
export const rampVar = (s: RampStep) => `var(--t-${s})`;

/**
 * The steps a headline figure may take, largest first. A long figure drops a
 * step or two to fit its column rather than shrinking continuously, so every
 * number on screen is still one of the ramp's sizes.
 */
export const STAT_STEPS: Record<'lg' | 'md' | 'sm', RampStep[]> = {
  lg: ['title1', 'title2', 'title3'],
  md: ['title2', 'title3', 'headline'],
  sm: ['headline', 'sub', 'foot'],
};

/**
 * Which step fits. `textWidth` is the figure's width measured at step
 * `current`; text width scales with font size, so the width at any other step
 * is that times the ratio of the sizes. Returns the first (largest) step
 * that fits `boxWidth`, or `steps.length` when even the smallest doesn't.
 */
export function fitStep(steps: RampStep[], current: number, textWidth: number, boxWidth: number): number {
  if (!(textWidth > 0) || !(boxWidth > 0)) return 0;
  const at = RAMP[steps[Math.min(Math.max(current, 0), steps.length - 1)]];
  for (let i = 0; i < steps.length; i++) {
    if ((textWidth * RAMP[steps[i]]) / at <= boxWidth + 0.5) return i;
  }
  return steps.length;
}

/**
 * The step a row of figures shares: the smallest any of them needs (the
 * highest index), so three numbers side by side are always one size.
 * `steps.length` (none fits) stays as is: that figure shrinks on its own.
 */
export function sharedStep(own: number[]): number {
  return own.length ? Math.max(...own) : 0;
}
