import { describe, it, expect } from 'vitest';
import { FLAGS } from '../lib/flags';

// The story reports are switched off, not deleted: their screens, data and
// endpoints stay, only the ways in go.

describe('feature flags', () => {
  it('ship with story reports off', () => {
    expect(FLAGS.storyReports).toBe(false);
  });
});
