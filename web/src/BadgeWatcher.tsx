import { useEffect } from 'react';
import { useStore } from './store';
import { BADGES_ANNOUNCED_KEY as KEY, badgeAnnounce, celebrationLine, computeBadges } from './lib/badges';

// What this phone has already announced, per account. The key's presence is
// also the baseline: until it's set, badges already earned are marked seen
// without a toast (lib/badges.ts, badgeAnnounce). Sign-out removes it.

// Badges waiting for their toast, gathered across entries so a second badge
// doesn't replace the first. Kept outside the component: the lock screen or
// replaying the intro unmounts it, and the badges are already marked seen.
let waiting: { account: string; ids: string[] } | null = null;

function readLocal(account: string): { ids: string[]; baselined: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY + account) || 'null');
    if (Array.isArray(v)) return { ids: v.filter((x): x is string => typeof x === 'string'), baselined: true };
  } catch {
    /* private mode or a bad value: start again, quietly */
  }
  return { ids: [], baselined: false };
}

/**
 * Renders nothing. When an entry earns a badge, the badge reveals itself:
 * one toast and one buzz, however many came at once, and it's marked seen on
 * the account so it's never announced twice. Achievements then shows it in
 * colour, with nothing left to unwrap.
 */
export function BadgeWatcher() {
  const { state, toast, claimBadge, showToast, haptic } = useStore();

  useEffect(() => {
    if (!state) return;
    const account = state.profile.email;
    const local = readLocal(account);
    const a = badgeAnnounce(computeBadges(state), state.profile.claimedBadges ?? [], local.ids, local.baselined);
    if (!local.baselined || a.announced.length !== local.ids.length) {
      try {
        localStorage.setItem(KEY + account, JSON.stringify(a.announced));
      } catch {
        /* private mode */
      }
    }
    if (a.claim.length) claimBadge(a.claim);
    if (a.fresh.length) waiting = { account, ids: [...(waiting?.account === account ? waiting.ids : []), ...a.fresh] };
  }, [state, claimBadge]);

  // The celebration waits its turn: the entry that earned the badge often has
  // its own message ("Expense added…"), which it shouldn't wipe out.
  useEffect(() => {
    if (!waiting || !state || toast) return;
    const id = setTimeout(() => {
      const w = waiting;
      waiting = null;
      if (!w || w.account !== state.profile.email) return;
      const line = celebrationLine(computeBadges(state), w.ids);
      if (!line) return;
      haptic([10, 60, 20]);
      showToast(line, undefined, 'trophy');
    }, 600);
    return () => clearTimeout(id);
  }, [state, toast, haptic, showToast]);

  return null;
}
