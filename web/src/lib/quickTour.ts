import { tk } from '../i18n';

// The quick tour's stops, in the app itself: the light goes along the bar at
// the bottom, and the page behind changes with it. One short line each.

export interface TourStop {
  /** What it points at: a tab, or the +. */
  at: 'plus' | 'home' | 'finances' | 'analytics' | 'you';
  /** The tab open behind it. */
  tab: 'home' | 'finances' | 'analytics' | 'you';
  line: string;
}

const STOPS: TourStop[] = [
  { at: 'plus', tab: 'home', line: tk('Add anything from here') },
  { at: 'home', tab: 'home', line: tk('Your day, on one page') },
  { at: 'finances', tab: 'finances', line: tk('Where your money goes') },
  { at: 'analytics', tab: 'analytics', line: tk('Watch it all add up') },
  { at: 'you', tab: 'you', line: tk('Journal and settings') },
];

/** The stops for someone: Money's tab goes with the Money tracker. */
export const tourStops = (money: boolean): TourStop[] => STOPS.filter((s) => s.at !== 'finances' || money);

/**
 * Whose tour has just been had, on this phone, until the app closes. Saving
 * that to the account can be slow or fail, and an answer from before it would
 * otherwise start the tour a second time.
 */
export const tourHad: { by: string | null } = { by: null };

/**
 * Whether someone still has it coming. The account says so, so it's seen once
 * and not once a phone; an answer without the flag is from a server that
 * can't keep it yet, and asking again at every launch would be worse than
 * not at all. The phone's own copy (no account) starts without the flag.
 */
export function tourDue(p: { email: string; introDone: boolean; tourPhone?: boolean }, guest: boolean): boolean {
  return p.introDone && tourHad.by !== p.email && (guest ? !p.tourPhone : p.tourPhone === false);
}
