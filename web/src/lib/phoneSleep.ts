import { useEffect, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { api, API_BASE, getToken } from '../api';
import { dayKey } from './format';
import { healthPrefs } from './health';
import type { Ask } from './nights';
import { ASK_BASE } from './notify';
import type { AppState } from '../types';

// The Android side of nights that log themselves (SleepWatch.kt). With Orpit
// closed, the phone looks in Health Connect for the night a watch saved, and,
// when they turn it on here, works out by itself when they were asleep, from
// its movement and light: for anyone without a watch. Either way last night
// goes on the widgets, into the account, and into the morning message.
//
// iPhones have nothing like the second one, and do the first themselves
// (SleepWatch.swift).

interface OrbitSleepPlugin {
  available(): Promise<{ available: boolean }>;
  allow(): Promise<{ granted: boolean }>;
  configure(o: { health: boolean; phone: boolean; apiBase: string; token: string | null; asks: { id: number; day: string }[] }): Promise<void>;
  nights(): Promise<{ nights: { extId: string; ts: number }[] }>;
  taken(o: { nights: { extId: string; ts: number }[] }): Promise<void>;
}
const Native = registerPlugin<OrbitSleepPlugin>('OrbitSleep');
const native = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const KEY = 'orbit_phone_sleep';
const EVENT = 'orbit-phone-sleep';

/** Whether this phone is set to notice sleep. */
export function phoneSleepOn(): boolean {
  try {
    return native() && localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Whether it could: an Android phone with Google Play services. */
export async function phoneSleepAvailable(): Promise<boolean> {
  if (!native()) return false;
  try {
    return (await Native.available()).available;
  } catch {
    return false;
  }
}

/** Turn it on, which asks Android first, or off. False when Android said no. */
export async function setPhoneSleep(on: boolean): Promise<boolean> {
  if (on) {
    try {
      if (!(await Native.allow()).granted) return false;
    } catch {
      return false;
    }
  }
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(EVENT));
  return true;
}

/** Whether it's on and whether it could be, kept current on screen. */
export function usePhoneSleep(): { on: boolean; available: boolean } {
  const [on, setOn] = useState(phoneSleepOn);
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let gone = false;
    void phoneSleepAvailable().then((a) => !gone && setAvailable(a));
    const read = () => setOn(phoneSleepOn());
    window.addEventListener(EVENT, read);
    return () => {
      gone = true;
      window.removeEventListener(EVENT, read);
    };
  }, []);
  return { on, available: available || on };
}

let lastConfig = '';
/**
 * Tell the phone what to look for while Orpit is closed. `asks` are the
 * morning questions already written, so one is dropped when its night comes
 * in. Called whenever any of it might have changed; only a change goes
 * through.
 */
export function configureSleepWatch(s: AppState | null, asks: Pick<Ask, 'ts'>[]): void {
  if (!native()) return;
  const cfg = {
    health: !!s && healthPrefs().on,
    phone: !!s && phoneSleepOn(),
    apiBase: API_BASE,
    token: s ? getToken() : null,
    asks: asks.map((a, i) => ({ id: ASK_BASE + i, day: dayKey(a.ts) })),
  };
  const key = JSON.stringify(cfg);
  if (key === lastConfig) return;
  lastConfig = key;
  Native.configure(cfg).catch(() => {
    lastConfig = '';
  });
}

/**
 * Save the nights this phone noticed. It sends each to the account itself, so
 * this is for one that didn't get there, and for a phone used without an
 * account; the server and the guest's own store keep each once.
 */
export async function takePhoneNights(): Promise<{ state: AppState; nights: number } | null> {
  if (!native()) return null;
  try {
    const { nights } = await Native.nights();
    if (!nights.length) return null;
    const { imported, ...rest } = await api.healthImport({ nights, workouts: [] });
    await Native.taken({ nights: nights.map(({ extId, ts }) => ({ extId, ts })) });
    return { state: rest as AppState, nights: imported?.nights ?? 0 };
  } catch {
    return null; // the next open tries again
  }
}
