import type { AppState } from '../types';

// ---- What the phone's Focus hides just now (lib/phone.ts, iPhone only) ----

let focus: ReadonlySet<string> = new Set();
const watching = new Set<() => void>();
export const focusNow = (): ReadonlySet<string> => focus;
export function setFocus(hidden: string[]): void {
  if (hidden.length === focus.size && hidden.every((x) => focus.has(x))) return;
  focus = new Set(hidden);
  watching.forEach((fn) => fn());
}
export function onFocus(fn: () => void): () => void {
  watching.add(fn);
  return () => void watching.delete(fn);
}

/** Which trackers the user chose to see, less what a Focus hides. `null` (the default) means everything. */
export function enabled(s: AppState, key: string): boolean {
  const m = s.profile.modules;
  return !focus.has(key) && (!m || m.includes(key));
}
