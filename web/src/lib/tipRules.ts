import type { Profile } from '../types';

// What the tips on each page go by, on the phone (lib/pageTips) and on the
// website (site/src/layout/tips.ts): had once for each account, never started
// under someone's hand, and not at all for a page with too little on it.

export interface Tip {
  /** The element with this `data-tip`; the first one showing, where a page has several. */
  at: string;
  line: string;
}
export type TipsProfile = Pick<Profile, 'email' | 'tipsOn' | 'tipsSeen'>;

/** One thing on its own isn't worth stopping someone for: an empty page says what to do itself. */
const ENOUGH = 2;

/**
 * Whose tips have been had here since the app opened, "email page". Like the
 * bar tour's own (lib/quickTour): saving it can be slow or fail.
 */
export const tipsHad = new Set<string>();
export const hadKey = (email: string, page: string) => `${email} ${page}`;

/**
 * Whether a page's tips are on and not had yet. A server that can't keep them
 * sends no list, and then there are none: they'd come back at every launch.
 */
export function tipsLeft(p: TipsProfile, page: string, guest: boolean): boolean {
  if (p.tipsOn === false || tipsHad.has(hadKey(p.email, page))) return false;
  return p.tipsSeen ? !p.tipsSeen.includes(page) : guest;
}

export const tipEl = (within: ParentNode, at: string) => {
  for (const el of within.querySelectorAll<HTMLElement>(`[data-tip="${at}"]`)) if (el.getClientRects().length) return el;
  return null;
};

/** The tips whose things are there to point at, or none if there's too little. */
export function stillThere<T extends Tip>(tips: T[], within: ParentNode | null): T[] {
  const there = within ? tips.filter((x) => tipEl(within, x.at)) : [];
  return there.length >= ENOUGH ? there : [];
}

/** What a profile's tips are after a change of settings, as the server does it: pages add up, and turning tips on starts them afresh. */
export function tipsAfter(p: Pick<TipsProfile, 'tipsOn' | 'tipsSeen'>, patch: { tipsOn?: unknown; tipsSeen?: unknown }): Pick<TipsProfile, 'tipsOn' | 'tipsSeen'> {
  const out: Pick<TipsProfile, 'tipsOn' | 'tipsSeen'> = {};
  const more = Array.isArray(patch.tipsSeen) ? patch.tipsSeen.filter((x): x is string => typeof x === 'string') : [];
  if (more.length) out.tipsSeen = [...new Set([...(p.tipsSeen ?? []), ...more])];
  if (typeof patch.tipsOn === 'boolean') {
    out.tipsOn = patch.tipsOn;
    if (patch.tipsOn) out.tipsSeen = [];
  }
  return out;
}

/**
 * Runs `start` once the page has been left alone for a moment: not under a
 * finger, not still scrolling, not while someone types. `start` says whether
 * it could; a page still fetching gets a few more tries.
 */
export function whenStill(start: () => boolean, wait = 700): () => void {
  let id = 0;
  let tries = 12;
  const again = (ms: number) => {
    window.clearTimeout(id);
    id = window.setTimeout(run, ms);
  };
  const run = () => {
    const on = document.activeElement as HTMLElement | null;
    const typing = !!on && (/^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName) || on.isContentEditable);
    if (document.hidden || typing || !start()) {
      if (--tries > 0) again(500);
      else stop();
    } else stop();
  };
  const moved = () => again(wait);
  const kinds = ['pointerdown', 'touchmove', 'scroll', 'keydown'] as const;
  const stop = () => {
    window.clearTimeout(id);
    for (const k of kinds) window.removeEventListener(k, moved, true);
  };
  for (const k of kinds) window.addEventListener(k, moved, { capture: true, passive: true });
  again(wait);
  return stop;
}
