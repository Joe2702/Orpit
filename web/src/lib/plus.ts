import type { AppState } from '../types';
import { enabled } from './modules';
import { GYM_PAGES } from './nav';

// What the + in the tab bar does, by where you are (audit IA-06). On Money it
// opens the money composer straight away, on a tracker's own screen that
// tracker's log, and on To-do a new task (in the open list), so + is the one
// way to add there. Everywhere else it opens the chooser: on Today with
// habits and to-dos first, the things a day is made of.

export type PlusSheet = 'chooser' | 'expense' | 'todo' | 'todolistEdit' | 'sleep' | 'habit' | 'countpick';
/** Workouts adds on full pages, not sheets. */
export type PlusScreen = 'wlog' | 'wroutineEdit' | 'wexerciseEdit' | 'wbodyLog';

export type PlusAction = { sheet: PlusSheet; screen?: undefined; data: unknown } | { sheet?: undefined; screen: PlusScreen; data: unknown };

/** Money and the screens pushed from it. */
const MONEY_SCREENS = ['finances', 'ftxns', 'faddtx', 'faccounts', 'fcats', 'fbudgets', 'fgoals', 'frecurring', 'finsights', 'freview'];

/** A tracker's own screen, its module and the sheet that logs it. */
const TRACKER: Record<string, { mod: string; sheet: PlusSheet }> = {
  sleep: { mod: 'sleep', sheet: 'sleep' },
  habits: { mod: 'habits', sheet: 'habit' },
  counters: { mod: 'counters', sheet: 'countpick' },
};

/** What + adds on each of Workouts' own pages; on the rest of them, a workout. */
const GYM_ADDS: Record<string, PlusScreen> = { wroutines: 'wroutineEdit', wplans: 'wroutineEdit', wplan: 'wroutineEdit', wexercises: 'wexerciseEdit', wbody: 'wbodyLog' };

/** The chooser's rows that come first on Today, by module. */
export const TODAY_FIRST = ['habits', 'todos'];

/**
 * What + opens on `screen`, which sits under the tab `tab`. `screenData`
 * is the screen's own (a list's id on a to-do list). A tracker that's been
 * switched off in What you track is never opened directly: + falls back to
 * the chooser, which only offers what's on.
 */
export function plusAction(s: AppState, screen: string, tab: string, screenData?: unknown): PlusAction {
  if (MONEY_SCREENS.includes(screen) && enabled(s, 'finances')) return { sheet: 'expense', data: null };
  if ((screen === 'todos' || screen === 'todolist') && enabled(s, 'todos')) {
    // A task needs a list to go in: with none yet, + makes the first one.
    if (!s.todoLists.length) return { sheet: 'todolistEdit', data: null };
    const id = screen === 'todolist' ? (screenData as { id?: string } | null)?.id : undefined;
    return { sheet: 'todo', data: id ? { listId: id } : null };
  }
  if ((screen === 'workouts' || GYM_PAGES.includes(screen)) && enabled(s, 'workouts')) return { screen: GYM_ADDS[screen] ?? 'wlog', data: null };
  const own = TRACKER[screen];
  if (own && enabled(s, own.mod)) return { sheet: own.sheet, data: null };
  return { sheet: 'chooser', data: tab === 'home' ? { first: TODAY_FIRST } : null };
}

/** The chooser's rows in order: those named in `first` lead, the rest keep their place. */
export function chooserOrder<T extends { mod: string }>(items: T[], first: string[] = []): T[] {
  const lead = first.flatMap((m) => items.filter((it) => it.mod === m));
  return [...lead, ...items.filter((it) => !first.includes(it.mod))];
}
