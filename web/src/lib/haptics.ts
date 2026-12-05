import { Capacitor } from '@capacitor/core';

/**
 * Touch feedback, in one place.
 *
 * Callers still describe a buzz the way navigator.vibrate does (a length in ms,
 * or an on/off pattern), so nothing at the call sites changes. In the phone app
 * that is turned into the native haptic engine's own feedback: on an iPhone,
 * navigator.vibrate does nothing at all, and on Android it is a plain motor
 * buzz rather than a crisp tick.
 *
 * - a short tap (up to 12 ms): a light impact, for taps, ticks and toggles
 * - a longer one: a medium impact
 * - a pattern ending in a long pulse (the "day complete" [14, 70, 28]): success
 * - any other pattern ([8, 40, 8]): a medium impact
 * - 'selection': the faint tick of a picker wheel, for each step while a
 *   finger scrubs across a chart
 *
 * In a browser it falls back to navigator.vibrate where that exists.
 */
export type Pattern = number | number[] | 'selection';

export type Feel = 'light' | 'medium' | 'success' | 'selection';

export function feelOf(pattern: Pattern): Feel {
  if (pattern === 'selection') return 'selection';
  if (Array.isArray(pattern)) {
    const last = pattern[pattern.length - 1] ?? 0;
    return pattern.length > 1 && last >= 20 ? 'success' : 'medium';
  }
  return pattern <= 12 ? 'light' : 'medium';
}

// Loaded on first use and kept, the way the other plugins are, so a browser
// never downloads it.
type HapticsModule = typeof import('@capacitor/haptics');
let mod: Promise<HapticsModule | null> | null = null;
const load = () => (mod ??= import('@capacitor/haptics').catch(() => null));
let armed: Promise<void> | null = null;

/** A scrub has ended: release the selection generator its ticks armed. */
export function selectionEnd(): void {
  if (!armed) return;
  armed = null;
  void load()
    .then((m) => m?.Haptics.selectionEnd())
    .catch(() => {});
}

export function buzz(pattern: Pattern = 12): void {
  try {
    if (Capacitor.isNativePlatform()) {
      const feel = feelOf(pattern);
      void load()
        .then((m) => {
          if (!m) return;
          if (feel === 'success') return m.Haptics.notification({ type: m.NotificationType.Success });
          // Both platforms ignore selectionChanged until selectionStart has
          // armed the generator. It is armed on a scrub's first tick and kept
          // until selectionEnd, so each later tick is one bridge call.
          if (feel === 'selection') return (armed ??= m.Haptics.selectionStart()).then(() => m.Haptics.selectionChanged());
          return m.Haptics.impact({ style: feel === 'medium' ? m.ImpactStyle.Medium : m.ImpactStyle.Light });
        })
        .catch(() => {});
      return;
    }
    // A browser has no selection tick; the shortest buzz stands in for it.
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern === 'selection' ? 4 : pattern);
  } catch {
    /* feedback is a nicety, never an error */
  }
}
