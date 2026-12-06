import type { PartnerState } from '../types';

// Features that are switched off in the app but kept whole underneath: their
// screens, data, server endpoints and tables stay, only the ways in are gone.
// Turning one back on is a one-word change here.
//
// Both were cut from v1 by the audit's north star:
//   strangerMatching: an accountability partner found by matching strangers
//     (by age and gender). It read like a dating feature in an app that holds
//     bank balances. An invite-only sharing feature may replace it later.
//   storyReports: the week, month and year story slides. They repeated the
//     week review with one bare number a slide. "Last 7 days" stays as the one
//     periodic summary.
export const FLAGS = {
  strangerMatching: false,
  storyReports: false,
} as const;

/** Where You remembers, per account, whether the partner row shows. Sign-out removes it. */
export const PARTNER_ROW_KEY = 'orbit_partner_row:';

/**
 * Whether You shows the Accountability partner row. With matching off, someone
 * already in it keeps the row so they can see their partner, cancel a search
 * that's still waiting, end the partnership, or report someone who just left.
 * Anyone else never sees it.
 */
export function partnerRowShown(on: boolean, p: Pick<PartnerState, 'partner' | 'queued' | 'recent'> | null | undefined): boolean {
  if (on) return true;
  return !!p && (!!p.partner || !!p.queued || !!p.recent);
}
