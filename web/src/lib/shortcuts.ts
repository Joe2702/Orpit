// Home-screen shortcuts: long-press the app icon to jump straight into logging.
//
// Android fires an explicit VIEW intent at MainActivity carrying an orbit://
// URL (see android/app/src/main/res/xml/shortcuts.xml). Capacitor surfaces it
// two different ways depending on whether the app was already running, and
// both have to be handled:
//   - cold start  → App.getLaunchUrl()
//   - already open → the appUrlOpen event
//
// On iPhone the links wait in Orpit's own plugin instead (lib/phone.ts).
//
// A cold start also races the session restore, so the action is held until the
// app is actually ready rather than fired at a screen that doesn't exist yet.

import { readInvite } from './friends';
import { onLink } from './phone';
import { isIOS } from './platform';

export type ShortcutAction = 'workout' | 'sleep' | 'expense' | 'todo' | 'note';

/** Screens an analytics widget can send you to when tapped. */
export type ShortcutScreen = 'habits' | 'workouts' | 'sleep' | 'finances' | 'wlive';

/** Where a deep link wants to go: log something, or open a screen. */
export type ShortcutTarget =
  | { kind: 'log'; action: ShortcutAction }
  | { kind: 'screen'; screen: ShortcutScreen }
  // Start training: a Control Center button, the app's icon or Siri.
  | { kind: 'start' }
  // Something found in the phone's own search (lib/phone.ts).
  | { kind: 'item'; what: 'habit' | 'todo' | 'note' | 'txn'; id: string }
  // Going to bed, or getting up (lib/bedtime.ts): a Shortcut, a tag by the bed, a widget.
  | { kind: 'sleep'; what: 'bed' | 'awake' }
  // A step notification: today's steps.
  | { kind: 'steps' }
  // A friend's invite link (orpitapp.com/add/CODE, opened in the app).
  | { kind: 'invite'; code: string }
  // Back from Google's sign-in for Fitbit (server/src/fitbit.ts).
  | { kind: 'fitbit'; ok: boolean };

/** `orbit://log/workout` → 'workout'. Anything unrecognised is ignored. */
export function parseShortcut(url: string | null | undefined): ShortcutAction | null {
  if (!url) return null;
  const m = /^orbit:\/\/log\/(workout|sleep|expense|todo|note)\b/i.exec(url.trim());
  return m ? (m[1].toLowerCase() as ShortcutAction) : null;
}

/**
 * `orbit://open/finances` → 'finances'. Bare `orbit://open` has no screen: it
 * means "just open the app", which is what a summary widget wants.
 */
export function parseScreen(url: string | null | undefined): ShortcutScreen | null {
  if (!url) return null;
  // The workout on the Lock Screen: the one going on.
  if (/^orbit:\/\/open\/live\b/i.test(url.trim())) return 'wlive';
  const m = /^orbit:\/\/open\/(habits|workouts|sleep|finances)\b/i.exec(url.trim());
  return m ? (m[1].toLowerCase() as ShortcutScreen) : null;
}

/** Both link shapes, in the order they are tried. */
export function parseTarget(url: string | null | undefined): ShortcutTarget | null {
  if (url && /^orbit:\/\/open\/steps\b/i.test(url.trim())) return { kind: 'steps' };
  if (url && /^orbit:\/\/start\/workout\b/i.test(url.trim())) return { kind: 'start' };
  const night = url ? /^orbit:\/\/sleep\/(bed|awake)\b/i.exec(url.trim()) : null;
  if (night) return { kind: 'sleep', what: night[1].toLowerCase() as 'bed' | 'awake' };
  const item = url ? /^orbit:\/\/item\/(habit|todo|note|txn)\/([^/?#]+)/i.exec(url.trim()) : null;
  if (item) {
    try {
      return { kind: 'item', what: item[1].toLowerCase() as 'habit', id: decodeURIComponent(item[2]) };
    } catch {
      return null;
    }
  }
  const code = url && /^orbit:\/\/add\//i.test(url.trim()) ? readInvite(url) : null;
  if (code) return { kind: 'invite', code };
  const fb = url ? /^orbit:\/\/fitbit\/(connected|failed)\b/i.exec(url.trim()) : null;
  if (fb) return { kind: 'fitbit', ok: fb[1].toLowerCase() === 'connected' };
  const action = parseShortcut(url);
  if (action) return { kind: 'log', action };
  const screen = parseScreen(url);
  return screen ? { kind: 'screen', screen } : null;
}

const LAUNCH_KEY = 'orpit_launch_used';

/** Whether this run of the app has read its launch link before; marks it read. */
export function launchUsed(): boolean {
  try {
    if (sessionStorage.getItem(LAUNCH_KEY)) return true;
    sessionStorage.setItem(LAUNCH_KEY, '1');
  } catch {
    /* no storage: at worst the link is followed again after a reload */
  }
  return false;
}

/**
 * Watch for shortcut launches. `onAction` may be called immediately (cold
 * start) or much later (app resumed via a shortcut). Returns a cleanup fn.
 */
export function listenForShortcuts(onAction: (t: ShortcutTarget) => void): () => void {
  let cancelled = false;
  let remove: (() => void) | undefined;
  if (isIOS()) {
    return onLink((url) => {
      const t = parseTarget(url);
      if (t) onAction(t);
    });
  }

  import('@capacitor/app')
    .then(async ({ App }) => {
      if (cancelled) return;
      // Already-running case.
      const handle = await App.addListener('appUrlOpen', ({ url }) => {
        const t = parseTarget(url);
        if (t) onAction(t);
      });
      remove = () => handle.remove();
      // Cold-start case. Once only: the page reloads when the language
      // changes, and the phone still answers with the same link then.
      const launch = await App.getLaunchUrl();
      if (launchUsed()) return;
      const t = parseTarget(launch?.url);
      if (t && !cancelled) onAction(t);
    })
    .catch(() => {
      /* not running natively — there are no home-screen shortcuts on the web */
    });

  return () => {
    cancelled = true;
    remove?.();
  };
}
