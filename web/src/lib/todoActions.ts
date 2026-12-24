import { api } from '../api';
import { useStore } from '../store';
import type { Todo } from '../types';
import { t } from '../i18n';
import { OfflineQueuedError } from './offline';

/**
 * Ticking a task off and deleting one, the same everywhere a task appears:
 * the list itself and Home. Both show at once and save behind.
 */
export function useTodoActions() {
  const { state, mutate, mutateOpt, haptic, showToast } = useStore();

  // A task added with no signal has no real id until it syncs; acting on it
  // before then would be sent to an id the server never had.
  const pending = (x: Todo) => {
    if (!x.id.startsWith('tmp-')) return false;
    showToast(t('Still saving that task. Try again in a moment.'));
    return true;
  };

  const toggle = (x: Todo) => {
    if (pending(x)) return;
    const done = x.doneTs == null;
    const left = state!.todos.filter((y) => y.listId === x.listId && y.doneTs == null && y.id !== x.id).length;
    // The last one in a list gets the longer buzz: that's the moment worth marking.
    haptic(done ? (left === 0 ? [14, 70, 28] : 14) : 8);
    const list = state!.todoLists.find((l) => l.id === x.listId);
    mutateOpt(
      (s) => ({ ...s, todos: s.todos.map((y) => (y.id === x.id ? { ...y, doneTs: done ? Date.now() : null } : y)) }),
      () => api.setTodoDone(x.id, done),
      done && left === 0 && list ? t('Everything on {list} is done', { list: list.name }) : undefined
    ).catch(() => {});
  };

  const remove = (x: Todo) => {
    if (pending(x)) return;
    haptic();
    mutateOpt((s) => ({ ...s, todos: s.todos.filter((y) => y.id !== x.id) }), () => api.deleteTodo(x.id))
      .then(() =>
        showToast(t('Task deleted'), () =>
          mutate(() => api.addTodo({ listId: x.listId, title: x.title, note: x.note, due: x.due }), t('Restored')).catch(() => {})
        )
      )
      .catch(() => {});
  };

  /**
   * Add a task now; it shows straight away and saves behind. Resolves to
   * whether it's kept (saved, or waiting to sync), so a box it was typed in
   * can give the words back when it isn't.
   */
  const add = (listId: string, title: string, due: string | null = null, note: string | null = null): Promise<boolean> => {
    const tmp: Todo = { id: `tmp-${Date.now().toString(36)}`, listId, title, note, due, doneTs: null, sort: 1e9, ts: Date.now() };
    haptic(10);
    return mutateOpt((s) => ({ ...s, todos: [...s.todos, tmp] }), () => api.addTodo({ listId, title, due, note }))
      .then(() => true)
      .catch((e) => e instanceof OfflineQueuedError);
  };

  return { toggle, remove, add, pending };
}
