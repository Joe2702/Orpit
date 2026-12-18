import { useEffect, useReducer } from 'react';

/**
 * Accounts left out of net worth, chosen with one tap on the net worth
 * screen, to see the total with or without them (a loan, a shared account).
 * Kept on this phone; the accounts themselves and their balances don't change.
 */
const KEY = 'orbit_nw_excluded';
const EVENT = 'orbit-nw-excluded';
let cache: Set<string> | null = null;
let version = 0;

export function nwExcluded(): Set<string> {
  if (!cache) {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '[]');
      cache = new Set(Array.isArray(v) ? v.map(String) : []);
    } catch {
      cache = new Set();
    }
  }
  return cache;
}

export function setNwExcluded(id: string, excluded: boolean): void {
  const next = new Set(nwExcluded());
  if (excluded) next.add(id);
  else next.delete(id);
  cache = next;
  version++;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    /* private mode: it still holds until the app closes */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** Counted in net worth? */
export const inNetWorth = (id: string): boolean => !nwExcluded().has(id);

/** Re-renders when the choice changes; the number to put in a memo's deps. */
export function useNwExcludedVersion(): number {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => {
    const on = () => bump();
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return version;
}
