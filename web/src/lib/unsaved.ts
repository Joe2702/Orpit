import { createContext, useCallback, useContext, useEffect, useRef } from 'react';
import { t } from '../i18n';

// A sheet or a dialog goes away with a touch: a tap outside, a pull down, Back.
// That must never take what someone typed with it. So the form in it says when
// it holds something unsaved, and whatever draws it (App.tsx on the phone,
// site/src/ui/kit.tsx on the website) then asks before it closes, the way
// Apple's own apps do. Saving and deleting close it without a question.
//
// A form on a page of its own (a transaction, an exercise, measurements) says
// the same, and every way off the page asks (pageGuard, in the store).

/** What was typed, as one string. Spaces alone aren't anything. */
export const asTyped = (values: readonly unknown[]): string => JSON.stringify(values.map((v) => (typeof v === 'string' ? v.trim() : v ?? null)));

/** Told by the form in a sheet, or on a page, whether it holds anything unsaved. */
export const UnsavedContext = createContext<(unsaved: boolean) => void>(() => {});

/**
 * Whether a form differs from how it opened. Every sheet and dialog with
 * something to type in calls it with what would be lost (a colour picked on
 * the way to typing a name can count or not; a message always does).
 *
 * `before`: it opened with changes in it already, brought back from another
 * sheet it went to and returned from.
 */
export function useUnsaved(values: readonly unknown[], before = false): boolean {
  const now = asTyped(values);
  const opened = useRef(now);
  const unsaved = before || now !== opened.current;
  const tell = useContext(UnsavedContext);
  useEffect(() => {
    tell(unsaved);
  }, [tell, unsaved]);
  useEffect(() => () => tell(false), [tell]);
  return unsaved;
}

/** For a page's form to call as it saves or deletes, right before it leaves: nothing's left to ask about. */
export function useSaved(): () => void {
  const tell = useContext(UnsavedContext);
  return useCallback(() => tell(false), [tell]);
}

/**
 * The way off a page. `leave` goes at once, or, while the page holds something
 * unsaved, once `ask` came back with a yes. `after` is for what follows a move
 * in the same breath (a widget goes to a list, then opens a task on it): it
 * waits with it, and is dropped with it.
 */
export function pageGuard(ask: () => Promise<boolean>, stopAsking: () => void) {
  let holds = false;
  let waiting: (() => void)[] | null = null;
  return {
    tell(unsaved: boolean) {
      holds = unsaved;
      // The page went by itself (signed out elsewhere): nothing left to ask.
      if (!unsaved && waiting) stopAsking();
    },
    leave(move: () => void) {
      if (!holds) return move();
      // Asking already, and now it's somewhere else (another widget): there, then.
      if (waiting) {
        waiting = [move];
        return;
      }
      waiting = [move];
      void ask().then((yes) => {
        const moves = waiting ?? [];
        waiting = null;
        if (!yes) return;
        holds = false;
        for (const m of moves) m();
      });
    },
    after(move: () => void) {
      if (waiting) waiting.push(move);
      else move();
    },
  };
}

/** What it asks. */
export const discardQuestion = () => ({
  title: t('Close without saving?'),
  message: t('What you entered here will be lost.'),
  discard: t('Discard'),
  keep: t('Keep editing'),
});
