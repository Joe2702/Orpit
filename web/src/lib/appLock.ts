import { Capacitor, registerPlugin } from '@capacitor/core';
import { t } from '../i18n';

// App lock: asks for the phone's own fingerprint, face or screen-lock PIN when
// Orpit opens, and again when it comes back after a while away. A setting of
// this phone, not of the account: a second phone has its own lock.

interface UnlockResult {
  ok: boolean;
  /** The phone has no PIN, pattern, password or passcode, so there was nothing to ask for. */
  noScreenLock?: boolean;
  message?: string;
}

interface OrbitLockPlugin {
  available(): Promise<{ available: boolean }>;
  unlock(o?: { reason?: string; title?: string }): Promise<UnlockResult>;
}

const OrbitLock = registerPlugin<OrbitLockPlugin>('OrbitLock');
const KEY = 'orbit_lock';

/** Away this long and it locks again. Long enough not to ask after a glance at another app. */
export const RELOCK_AFTER = 60_000;

export const lockSupported = (): boolean => Capacitor.isNativePlatform();

export function lockEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setLockEnabled(on: boolean): void {
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* without storage there's nothing to remember it in */
  }
}

/** Whether the phone has a screen lock to ask for. Older builds without the plugin: no. */
export async function lockAvailable(): Promise<boolean> {
  if (!lockSupported()) return false;
  try {
    return (await OrbitLock.available()).available;
  } catch {
    return false;
  }
}

async function ask(reason?: string): Promise<UnlockResult> {
  try {
    return await OrbitLock.unlock({ reason: reason ?? t('Your money and habits are behind this.'), title: t('Unlock Orpit') });
  } catch {
    return { ok: false };
  }
}

/** Whether the person passed the phone's own unlock. */
export async function unlock(reason?: string): Promise<boolean> {
  return (await ask(reason)).ok;
}

/**
 * Whether a locked Orpit may open: the person passed, or the phone's own screen
 * lock is gone. With that removed there is nothing left to pass, and Unlock did
 * nothing at all: people were shut out of their own data until they set a new
 * one. Removing it takes the old PIN, so whoever did could already get in here.
 * The setting stays on, and Orpit asks again once the phone has a lock.
 *
 * Only the phone saying so opens it. A cancel, a failure or an error doesn't.
 */
export async function unlockToOpen(): Promise<boolean> {
  const r = await ask();
  return r.ok || r.noScreenLock === true;
}
