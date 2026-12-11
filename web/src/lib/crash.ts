import { getToken } from '../api';
import { scrub } from './scrub';

// Minimal built-in crash reporting. Any unhandled error or promise rejection is
// posted to our own server so it lands in the owner's inbox, instead of
// vanishing silently on a tester's phone. No third-party SDK, no tracking —
// only the scrubbed error text, the build id and the platform string, and
// nothing at all once the person turns "Send crash reports" off (Privacy).

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
const seen = new Set<string>();
let sent = 0;

// On unless turned off, kept on this phone only: the server has no say in it,
// and it holds while signed out, when crashes still happen.
const OFF_KEY = 'orbit_crash_reports_off';
// Also held in memory, so "off" holds for this session even where storage fails.
let offThisSession = false;

export function crashReportsOn(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) !== '1';
  } catch {
    return true;
  }
}

export function setCrashReports(on: boolean): void {
  try {
    if (on) localStorage.removeItem(OFF_KEY);
    else localStorage.setItem(OFF_KEY, '1');
  } catch {
    /* without storage the choice lasts until the app closes */
  }
  offThisSession = !on;
}

// The scrubber lives on its own so the website can share it (lib/scrub.ts).
export { scrub };

function report(message: string, stack: string) {
  if (!message || offThisSession || !crashReportsOn()) return;
  // Don't spam: same error once per session, and cap the total per session.
  const key = message + stack.slice(0, 120);
  if (seen.has(key) || sent >= 10) return;
  seen.add(key);
  sent++;
  // Signed in, the report is linked to the account so we can follow up; the
  // Privacy screen and PRIVACY.md say so.
  const token = getToken();
  try {
    fetch(`${API_BASE}/api/client-error`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        // Capped before scrubbing as well as after: the scrubber's patterns slow
        // down sharply on very long runs (a data: URL in a message), and the
        // server keeps only 500 and 2000 characters anyway.
        message: scrub(message.slice(0, 2000)).slice(0, 500),
        stack: scrub(stack.slice(0, 4000)).slice(0, 2000),
        build: typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : '',
        platform: navigator.userAgent.slice(0, 120),
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* never let reporting break the app */
  }
}

export function installCrashReporter() {
  window.addEventListener('error', (e) => {
    report(e.message || String(e.error || 'Unknown error'), e.error?.stack || '');
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    report(r?.message || String(r || 'Unhandled promise rejection'), r?.stack || '');
  });
}

/** Report a caught error explicitly (e.g. from an error boundary). */
export function reportError(err: unknown) {
  const e = err as { message?: string; stack?: string };
  report(e?.message || String(err), e?.stack || '');
}
