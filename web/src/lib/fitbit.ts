import { Capacitor } from '@capacitor/core';
import { api, ApiError } from '../api';
import type { AppState } from '../types';
import { t, tn } from '../i18n';

// Fitbit, by way of Google (server/src/fitbit.ts). Fitbit keeps sleep and
// workouts out of Apple Health, so Orpit reads them from Google instead: the
// person signs in with Google once, in the phone's browser (Google refuses
// sign-in inside an app's web view), Google hands them to the server, which
// keeps the sign-in and sends them back to orbit://fitbit/connected. From then
// on the server reads Fitbit whenever Orpit asks it to sync.

const TRIED = 'orbit_fitbit_tried';
// Set while the person is off signing in, so coming back to Orpit by any
// route (the link back, the app switcher) brings Fitbit in.
const PENDING = 'orbit_fitbit_pending';
/** How often opening Orpit asks for what's new. */
const EVERY = 30 * 60_000;

/** Off to Google's sign-in: the phone's browser in the app, a new tab on the website. */
export async function connectFitbit(): Promise<void> {
  localStorage.setItem(PENDING, String(Date.now()));
  if (Capacitor.isNativePlatform()) {
    const { url } = await api.fitbitConnect('app');
    // The web view hands a page outside the app to the phone's browser.
    window.location.href = url;
    return;
  }
  // Opened before the wait, so the browser counts it as the tap's.
  const tab = window.open('', '_blank');
  try {
    const { url } = await api.fitbitConnect('web');
    if (tab) tab.location.href = url;
    else window.location.href = url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}

/** Just back from Google's sign-in (in the last twenty minutes). */
export const fitbitPending = (now = Date.now()): boolean => now - Number(localStorage.getItem(PENDING) || 0) < 20 * 60_000;

/** Back from signing in, or linked, working, and not asked in the last half hour. */
export function fitbitDue(s: AppState | null, now = Date.now()): boolean {
  if (fitbitPending(now)) return true;
  const f = s?.fitbit;
  if (!f?.ready || !f.linked || f.reconnect) return false;
  const tried = Number(localStorage.getItem(TRIED) || 0);
  return now - Math.max(f.lastSync ?? 0, tried) > EVERY;
}

/**
 * Bring in what's new. A sign-in that was waiting is settled by the answer:
 * linked (it synced) or not linked at all (404: they never finished).
 */
export async function syncFitbit() {
  localStorage.setItem(TRIED, String(Date.now()));
  try {
    const r = await api.fitbitSync();
    localStorage.removeItem(PENDING);
    return r;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) localStorage.removeItem(PENDING);
    throw e;
  }
}

/** What a sync brought in, as a toast, or null when it brought nothing. */
export function importedNote(imp: { nights: number; workouts: number } | undefined): string | null {
  if (!imp || (!imp.nights && !imp.workouts)) return null;
  return t('Imported {what}', {
    what: [imp.nights ? tn(imp.nights, 'one night', '{n} nights') : '', imp.workouts ? tn(imp.workouts, 'one workout', '{n} workouts') : ''].filter(Boolean).join(' · '),
  });
}
