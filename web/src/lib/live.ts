import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

// Things that change without anything happening on this device (a friend's
// week, a new reply): asked for when a page opens and when the app comes back
// to the front, and shown as they last were meanwhile, so going back to a page
// doesn't blank it. Kept in memory only, never in the phone's offline copy,
// and gone at sign-out.

const kept = new Map<string, unknown>();
const hearing = new Set<() => void>();
const tell = () => hearing.forEach((f) => f());
const listen = (f: () => void) => {
  hearing.add(f);
  return () => void hearing.delete(f);
};

export function putLive<T>(key: string, value: T): void {
  kept.set(key, value);
  tell();
}
export const getLive = <T>(key: string): T | undefined => kept.get(key) as T | undefined;
/** At sign-out, and when the account changes. */
export function forgetPeople(): void {
  kept.clear();
  tell();
}

const asking = new Set<() => Promise<void>>();
/** Everything on screen asked for again: the page was pulled down. */
export const askAgain = (): Promise<unknown> => Promise.all([...asking].map((f) => f()));

export interface Live<T> {
  data: T | undefined;
  error: string | null;
  reload: () => Promise<void>;
  set: (v: T) => void;
}

/** `key` names what's asked for; null asks for nothing. `every` asks again that often (ms) while it's on screen. */
export function useLive<T>(key: string | null, load: () => Promise<T>, every = 0): Live<T> {
  const data = useSyncExternalStore(listen, () => (key ? (kept.get(key) as T | undefined) : undefined));
  const [error, setError] = useState<string | null>(null);
  const run = useRef(load);
  run.current = load;
  const turn = useRef(0);

  const reload = useCallback(async () => {
    if (!key) return;
    const mine = ++turn.current;
    try {
      const v = await run.current();
      // Only the latest answer counts: an older one may be from before a change.
      if (mine !== turn.current) return;
      setError(null);
      putLive(key, v);
    } catch (e) {
      if (mine === turn.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [key]);
  const set = useCallback(
    (v: T) => {
      turn.current++;
      if (key) putLive(key, v);
    },
    [key]
  );

  useEffect(() => {
    setError(null);
    void reload();
    const again = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', again);
    asking.add(reload);
    const id = every ? setInterval(again, every) : undefined;
    return () => {
      turn.current++;
      document.removeEventListener('visibilitychange', again);
      asking.delete(reload);
      clearInterval(id);
    };
  }, [reload, every]);

  return { data, error, reload, set };
}
