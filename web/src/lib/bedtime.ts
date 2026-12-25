import { useEffect, useState } from 'react';
import { hourOfDay, isNap, spanOf } from './nights';

// "Good night" and "I'm awake": one tap going to bed, one getting up, and the
// night logs itself. The time they went to bed is kept on this phone until
// they get up; the buttons are on the Sleep page, and Siri, the Lock Screen
// and a Focus set the same mark (lib/widgetQueue.ts).

const KEY = 'orbit_sleeping';
const EVENT = 'orbit-sleeping';
const HOUR = 3_600_000;
/** Past this they forgot to say they were up: it isn't a night any more. */
export const LONGEST = 16 * HOUR;
/** Shorter than this and they never slept. */
export const SHORTEST = 15 * 60_000;

/** When they said good night, while that still stands. */
export function sleepingSince(now: number = Date.now()): number | null {
  try {
    const ts = Number(localStorage.getItem(KEY));
    return ts > 0 && ts <= now + 60_000 && now - ts < LONGEST ? ts : null;
  } catch {
    return null;
  }
}

export function setSleeping(ts: number | null): void {
  try {
    if (ts == null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(ts));
  } catch {
    /* not kept: they can still log it by hand */
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENT));
}

/** The same, kept current on screen. */
export function useSleepingSince(): number | null {
  const [since, setSince] = useState(() => sleepingSince());
  useEffect(() => {
    const read = () => setSince(sleepingSince());
    window.addEventListener(EVENT, read);
    document.addEventListener('visibilitychange', read);
    return () => {
      window.removeEventListener(EVENT, read);
      document.removeEventListener('visibilitychange', read);
    };
  }, []);
  return since;
}

export interface Slept {
  bedH: number;
  wakeH: number;
  hours: number;
  nap: boolean;
  ts: number;
}

/** The night between good night and getting up; null when it's too short to be one, or too long. */
export function sleptBetween(since: number, up: number): Slept | null {
  if (up - since < SHORTEST || up - since > LONGEST) return null;
  const minute = (ts: number) => Math.round(hourOfDay(ts) * 60) / 60;
  const bedH = minute(since);
  const wakeH = minute(up);
  const hours = Math.round(spanOf(bedH, wakeH)! * 100) / 100;
  return hours > 0 ? { bedH, wakeH, hours, nap: isNap({ hours, bedH }), ts: up } : null;
}

/** Whether to offer "Good night": from three hours before bedtime until five in the morning. */
export function bedtimeNear(bed: number | null, now: number = Date.now()): boolean {
  const from = ((((bed ?? 23) - 3) % 24) + 24) % 24;
  const h = hourOfDay(now);
  return (((h - from) % 24) + 24) % 24 < Math.max(4, (((5 - from) % 24) + 24) % 24);
}
