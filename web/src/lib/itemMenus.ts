import { api } from '../api';
import { useStore } from '../store';
import { t, tData } from '../i18n';
import { useEntryActions } from './entryActions';
import type { HoldItem } from './hold';
import { uncachePage } from './pages';
import { useTodoActions } from './todoActions';
import { entryOf, savedEntry, withEntry } from './journal';
import { isPinned } from './habitOrder';
import type { Habit, Night, PageMeta, Reflection, Todo, Txn, Workout } from '../types';

// What each kind of item offers when it's held (lib/hold.ts). One place, so
// the same thing has the same menu on every screen it's on.

const edit = (run: () => void): HoldItem => ({ label: t('Edit'), icon: 'edit', run });
const copy = (run: () => void): HoldItem => ({ label: t('Duplicate'), icon: 'copy', run });
const del = (run: () => void): HoldItem => ({ label: t('Delete'), icon: 'delete', danger: true, run });

/** Deleting a habit asks first: its history goes with it. Resolves to whether it went. */
export function useHabitActions() {
  const { mutateOpt, haptic, confirm, showToast } = useStore();
  const pending = (id: string) => {
    if (!id.startsWith('tmp_')) return false;
    showToast(t('Still saving. Try again in a moment.'));
    return true;
  };
  const remove = async (id: string): Promise<boolean> => {
    if (pending(id)) return false;
    if (!(await confirm({ title: t('Delete this habit?'), message: t('It and all its check-ins will be removed.') }))) return false;
    haptic();
    mutateOpt(
      (s) => ({ ...s, habits: s.habits.filter((hb) => hb.id !== id), checkins: s.checkins.filter((c) => c.habitId !== id) }),
      () => api.deleteHabit(id),
      t('Habit deleted')
    ).catch(() => {});
    return true;
  };
  const pause = (h: Habit, paused: boolean) => {
    if (pending(h.id)) return;
    haptic();
    const body = { name: h.name, color: h.color, target: h.target, days: h.days, why: h.why, cue: h.cue ?? null, reminderTime: h.reminderTime, paused, archived: false, slot: h.slot ?? null };
    mutateOpt((s) => ({ ...s, habits: s.habits.map((hb) => (hb.id === h.id ? { ...hb, paused } : hb)) }), () => api.editHabit(h.id, body), paused ? t('Habit paused') : t('Habit back on')).catch(() => {});
  };
  return { remove, pause };
}

export function useItemMenus() {
  const { state, go, open, mutateOpt, confirm, haptic } = useStore();
  const entry = useEntryActions();
  const todos = useTodoActions();
  const habits = useHabitActions();

  return {
    txn: (x: Txn, onEdit: () => void): HoldItem[] => [
      edit(onEdit),
      // A correction puts an account right as it was that day; twice would put it wrong.
      ...(x.adjust ? [] : [copy(() => entry.duplicate('txn', x))]),
      del(() => entry.remove('txn', x)),
    ],
    workout: (w: Workout): HoldItem[] => [edit(() => go('wlog', { edit: w.id })), copy(() => entry.duplicate('workout', w)), del(() => entry.remove('workout', w))],
    night: (n: Night): HoldItem[] => [edit(() => open('sleep', { night: n })), del(() => entry.remove('sleep', n))],
    todo: (x: Todo, onOpen: () => void): HoldItem[] => [
      x.doneTs == null ? { label: t('Mark as done'), icon: 'done', run: () => todos.toggle(x) } : { label: t('Mark as not done'), icon: 'undo', run: () => todos.toggle(x) },
      edit(onOpen),
      copy(() => void todos.add(x.listId, x.title, x.due, x.note)),
      del(() => todos.remove(x)),
    ],
    habit: (id: string): HoldItem[] => {
      const h = state?.habits.find((x) => x.id === id);
      if (!h) return [];
      const days: HoldItem = { label: t('See its days'), icon: 'days', run: () => open('habitcal', { habitId: h.id }) };
      const resume: HoldItem = { label: t('Turn back on'), icon: 'play', run: () => habits.pause(h, false) };
      // Daily Check-In and Steps are there for good. (Steps could be paused once.)
      if (isPinned(h)) return h.paused ? [days, resume] : [days];
      const form = { name: tData(h.name), color: h.color, target: h.target, days: h.days, why: h.why, cue: h.cue, reminderTime: h.reminderTime, slot: h.slot };
      return [
        edit(() => (h.auto === 'sleep' ? open('sleepPlan') : open('habit', { ...form, id: h.id, name: h.name, paused: h.paused }))),
        days,
        // Opens the form filled in, to be given a name of its own.
        ...(h.auto ? [] : [copy(() => open('habit', form))]),
        h.paused ? resume : { label: t('Pause'), icon: 'pause', run: () => habits.pause(h, true) },
        del(() => void habits.remove(h.id)),
      ];
    },
    /** A day has one page, so there's no second one to make. */
    page: (p: PageMeta): HoldItem[] => [
      edit(() => go('page', { day: p.day })),
      // From the page itself, which has it whole: a list only has how it starts.
      { label: t('Share with a friend'), icon: 'share', run: () => go('page', { day: p.day, share: true }) },
      del(async () => {
        if (!(await confirm({ title: t('Delete this page?'), message: t('Its words and drawings go for good.'), confirmLabel: t('Delete'), danger: true }))) return;
        haptic();
        uncachePage(p.day);
        mutateOpt((s) => ({ ...s, pages: (s.pages || []).filter((x) => x.day !== p.day) }), () => api.deletePage(p.day), t('Page deleted')).catch(() => {});
      }),
    ],
    /** A day of the journal: one each, like a page. */
    reflection: (r: Reflection): HoldItem[] => [
      edit(() => go('reflect', { day: r.day })),
      del(async () => {
        if (!(await confirm({ title: t('Delete this day’s journal?'), message: t('What you wrote goes for good.'), confirmLabel: t('Delete'), danger: true }))) return;
        haptic();
        const blank = entryOf(null);
        mutateOpt((s) => withEntry(s, r.day, blank), () => api.saveReflection(r.day, savedEntry(blank)), t('Journal deleted')).catch(() => {});
      }),
    ],
  };
}
