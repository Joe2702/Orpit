import { describe, it, expect } from 'vitest';
import { BADGES, badgeAnnounce, badgeReveal, celebrationLine, revealLine, type Badge } from '../lib/badges';

// A badge reveals itself when it's earned: every new one is marked seen at
// once, with one celebration, and nothing is left to unwrap by hand.

const badge = (id: string, goal: number, value: number): Badge => ({
  id,
  name: `Badge ${id}`,
  desc: `Do ${goal}`,
  icon: 'star',
  color: 'indigo',
  metric: 'entries',
  goal,
  value,
  unlocked: value >= goal,
  pct: Math.min(100, Math.round((value / goal) * 100)),
});

describe('revealing badges', () => {
  const all = [badge('a', 1, 12), badge('b', 10, 12), badge('c', 100, 12)];

  it('finds the earned badges not yet seen, and nothing locked', () => {
    const r = badgeReveal(all, ['a']);
    expect(r.fresh.map((b) => b.id)).toEqual(['b']);
    expect(r.celebrate?.id).toBe('b');
  });

  it('celebrates once however many arrive together: the hardest one', () => {
    const r = badgeReveal(all, []);
    expect(r.fresh.map((b) => b.id)).toEqual(['a', 'b']);
    expect(r.celebrate?.id).toBe('b');
    expect(revealLine(r)).toBe('Badge earned: Badge b, and one more');
    expect(revealLine(badgeReveal([...all, badge('d', 5, 12)], []))).toBe('Badge earned: Badge b, and 2 more');
  });

  it('says one badge by name, and nothing when there’s nothing new', () => {
    expect(revealLine(badgeReveal(all, ['a']))).toBe('Badge earned: Badge b');
    expect(revealLine(badgeReveal(all, ['a', 'b']))).toBeNull();
  });

  it('names every badge for what was done, and says how to earn it', () => {
    const ids = new Set(BADGES.map((b) => b.id));
    expect(ids.size).toBe(BADGES.length);
    expect(BADGES.find((b) => b.id === 's4')?.name).toBe('100 nights logged');
    for (const b of BADGES) expect(b.desc).toBeTruthy();
  });
});

describe('announcing badges', () => {
  const all = [badge('a', 1, 12), badge('b', 10, 12), badge('c', 100, 12)];

  it('says nothing on a phone’s first run, and marks what’s already earned seen', () => {
    const r = badgeAnnounce(all, [], [], false);
    expect(r.fresh).toEqual([]);
    expect(r.claim).toEqual(['a', 'b']);
    expect(r.announced).toEqual(['a', 'b']);
  });

  it('celebrates a badge earned after that, once', () => {
    const first = badgeAnnounce(all, ['a'], ['a'], true);
    expect(first.fresh).toEqual(['b']);
    expect(celebrationLine(all, first.fresh)).toBe('Badge earned: Badge b');
    expect(first.claim).toEqual(['b']);
    // The claim landed on the account: nothing more to say.
    expect(badgeAnnounce(all, ['a', 'b'], first.announced, true)).toEqual({ fresh: [], claim: [], announced: ['a', 'b'] });
  });

  it('doesn’t celebrate again when an older answer brings back a list without the claim', () => {
    const first = badgeAnnounce(all, ['a'], ['a'], true);
    // A save sent before the claim answers with the account as it was.
    const stale = badgeAnnounce(all, ['a'], first.announced, true);
    expect(stale.fresh).toEqual([]);
    // ...and the claim is saved again, quietly.
    expect(stale.claim).toEqual(['b']);
  });

  it('says nothing about a badge another phone already celebrated', () => {
    // On the account, not on this phone: nothing to toast, nothing to claim.
    const r = badgeAnnounce(all, ['a', 'b'], ['a'], true);
    expect(r.fresh).toEqual([]);
    expect(r.claim).toEqual([]);
  });

  it('claims again only what is earned now', () => {
    // A list left on the phone by an older account with the same email.
    const r = badgeAnnounce([badge('w1', 1, 1), badge('w5', 150, 1)], [], ['w5'], true);
    expect(r.claim).not.toContain('w5');
    expect(r.fresh).toEqual(['w1']);
  });

  it('celebrates badges from two entries in one line, for the hardest', () => {
    const first = badgeAnnounce(all.slice(0, 1), [], [], true);
    const second = badgeAnnounce(all, first.claim, first.announced, true);
    expect([...first.fresh, ...second.fresh]).toEqual(['a', 'b']);
    expect(celebrationLine(all, [...first.fresh, ...second.fresh])).toBe('Badge earned: Badge b, and one more');
    expect(celebrationLine(all, [])).toBeNull();
  });
});
