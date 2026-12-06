import { describe, it, expect } from 'vitest';
import { FLAGS, partnerRowShown } from '../lib/flags';

// Stranger matching and the story reports are switched off, not deleted:
// their screens, data and endpoints stay, only the ways in go.

describe('feature flags', () => {
  it('ship with stranger matching and story reports off', () => {
    expect(FLAGS.strangerMatching).toBe(false);
    expect(FLAGS.storyReports).toBe(false);
  });
});

describe('the Accountability partner row in You', () => {
  const none = { partner: null, queued: false, recent: null };
  const partner = { pshipId: 'p', name: 'Sam', avatar: null, since: 0, cards: [], myLevels: {}, chat: { mine: false, theirs: false, open: false }, notes: [], unread: 0 };

  it('is hidden from someone with no partner and no search, while matching is off', () => {
    expect(partnerRowShown(false, none)).toBe(false);
    expect(partnerRowShown(false, null)).toBe(false);
  });

  it('stays for someone already in it, so they can see, cancel, end or report', () => {
    expect(partnerRowShown(false, { ...none, partner })).toBe(true);
    expect(partnerRowShown(false, { ...none, queued: true })).toBe(true);
    expect(partnerRowShown(false, { ...none, recent: { name: 'Sam' } })).toBe(true);
  });

  it('shows to everyone once matching is back on', () => {
    expect(partnerRowShown(true, none)).toBe(true);
    expect(partnerRowShown(true, null)).toBe(true);
  });
});
