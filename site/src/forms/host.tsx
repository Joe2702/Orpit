import React, { createContext, lazy, Suspense, useCallback, useContext, useState } from 'react';
import type { Account, Budget, Counter, FCat, Goal, Habit, Night, Recurring, Todo, TodoList, Txn, WCat, Workout } from '@core/types';
import type { HabitDraft } from './forms';
import { AccountForm, BillForm, BudgetForm, CounterForm, CountLogForm, FcatForm, GoalForm, HabitForm, ListForm, ReflectForm, TaskForm, TimesForm, TxnForm, WCatForm } from './forms';
import { NightForm, NightView, SleepPlanForm } from './sleep';
import { loadFresh } from '@core/lib/freshVersion';

const WorkoutForm = lazy(loadFresh(() => import('./WorkoutForm').then((m) => ({ default: m.WorkoutForm }))));

// Any page, shortcut or the command menu can open any form: open('txn'),
// open('habit', habit). One is open at a time.

type Open =
  | { kind: 'txn'; txn?: Txn; preset?: { cat?: string; accId?: string | null; kind?: 'expense' | 'income' | 'refund' | 'transfer' } }
  | { kind: 'workout'; workout?: Workout }
  | { kind: 'night'; night?: Night }
  | { kind: 'nightView'; id: string }
  | { kind: 'sleepPlan' }
  | { kind: 'wcat'; cat?: WCat }
  | { kind: 'habit'; habit?: Habit; draft?: HabitDraft }
  // From the habit form, Times of day goes back to it, with what was typed.
  | { kind: 'times'; back?: Open }
  | { kind: 'counter'; counter?: Counter }
  | { kind: 'countlog'; counter: Counter }
  | { kind: 'task'; task?: Todo; listId?: string }
  | { kind: 'reflect'; day?: string }
  | { kind: 'list'; list?: TodoList }
  | { kind: 'account'; account?: Account }
  | { kind: 'budget'; budget?: Budget }
  | { kind: 'goal'; goal?: Goal }
  | { kind: 'bill'; bill?: Recurring }
  | { kind: 'fcat'; cat?: FCat };

const Ctx = createContext<(o: Open) => void>(() => {});
export const useOpen = () => useContext(Ctx);

export function FormHost({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const o = open;
  return (
    <Ctx.Provider value={setOpen}>
      {children}
      {o?.kind === 'txn' && <TxnForm key={o.txn?.id || 'new'} txn={o.txn} preset={o.preset} onClose={close} />}
      {o?.kind === 'workout' && (
        <Suspense fallback={null}>
          <WorkoutForm key={o.workout?.id || 'new'} workout={o.workout} onClose={close} />
        </Suspense>
      )}
      {o?.kind === 'night' && <NightForm key={o.night?.id || 'new'} night={o.night} onClose={close} />}
      {o?.kind === 'nightView' && <NightView id={o.id} onClose={close} onEdit={(night) => setOpen({ kind: 'night', night })} />}
      {o?.kind === 'sleepPlan' && <SleepPlanForm onClose={close} />}
      {o?.kind === 'wcat' && <WCatForm cat={o.cat} onClose={close} />}
      {/* The Sleep habit is its goal: there's nothing else to set. */}
      {o?.kind === 'habit' && o.habit?.auto === 'sleep' && <SleepPlanForm onClose={close} />}
      {o?.kind === 'habit' && o.habit?.auto !== 'sleep' && <HabitForm key={o.draft ? 'draft' : 'habit'} habit={o.habit} draft={o.draft} onClose={close} onTimes={(draft) => setOpen({ kind: 'times', back: { kind: 'habit', habit: o.habit, draft } })} />}
      {o?.kind === 'times' && <TimesForm onClose={() => setOpen(o.back || null)} />}
      {o?.kind === 'counter' && <CounterForm counter={o.counter} onClose={close} />}
      {o?.kind === 'countlog' && <CountLogForm counter={o.counter} onClose={close} />}
      {o?.kind === 'task' && <TaskForm task={o.task} listId={o.listId} onClose={close} onNewList={() => setOpen({ kind: 'list' })} />}
      {o?.kind === 'reflect' && <ReflectForm key={o.day || 'today'} day={o.day} onClose={close} />}
      {o?.kind === 'list' && <ListForm list={o.list} onClose={close} />}
      {o?.kind === 'account' && <AccountForm account={o.account} onClose={close} />}
      {o?.kind === 'budget' && <BudgetForm budget={o.budget} onClose={close} />}
      {o?.kind === 'goal' && <GoalForm goal={o.goal} onClose={close} />}
      {o?.kind === 'bill' && <BillForm bill={o.bill} onClose={close} />}
      {o?.kind === 'fcat' && <FcatForm cat={o.cat} onClose={close} />}
    </Ctx.Provider>
  );
}
