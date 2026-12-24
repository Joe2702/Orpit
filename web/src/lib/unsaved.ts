import { createContext, useContext, useEffect, useRef } from 'react';
import { t } from '../i18n';

// A sheet or a dialog goes away with a touch: a tap outside, a pull down, Back.
// That must never take what someone typed with it. So the form in it says when
// it holds something unsaved, and whatever draws it (App.tsx on the phone,
// site/src/ui/kit.tsx on the website) then asks before it closes, the way
// Apple's own apps do. Saving and deleting close it without a question.

/** What was typed, as one string. Spaces alone aren't anything. */
export const asTyped = (values: readonly unknown[]): string => JSON.stringify(values.map((v) => (typeof v === 'string' ? v.trim() : v ?? null)));

/** Told by the form in a sheet whether it holds anything unsaved. */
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

/** What it asks. */
export const discardQuestion = () => ({
  title: t('Close without saving?'),
  message: t('What you entered here will be lost.'),
  discard: t('Discard'),
  keep: t('Keep editing'),
});
