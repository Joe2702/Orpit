// The files in "Export data": the server's full JSON (/api/export) and one
// spreadsheet per area, in one dated zip. The tables are shared with the
// website's spreadsheet downloads (site/src/lib/exports.ts), so a row reads
// the same wherever it was saved from.

import type { FitnessPrefs, Night, Txn, WorkoutSet } from '../types';
import { csvDate, toCsv, type Cell } from './csv';
import { zipStore, type ZipEntry } from './zip';
import { currentCurrency, dayKey, fmtClock } from './format';
import { feelName, feelOf, isNap } from './nights';
import { distName, fitnessOf, fromKg, fromMetres, unitName } from './training';
import { t, tData } from '../i18n';

/** The parts of /api/export (server/src/backup.ts) the spreadsheets read. */
export type FullExport = {
  profile?: { fitness?: FitnessPrefs | null } | null;
  txns?: Txn[];
  accounts?: { id: string; name: string }[];
  workouts?: { name: string; catId: string | null; dur: number; dist: string | null; kcal: number | null; intensity: string | null; note: string | null; sets?: WorkoutSet[] | null; ts: number }[];
  wCats?: { id: string; name: string }[];
  nights?: Omit<Night, 'id'>[];
  habits?: { id: string; name: string }[];
  checkins?: { habitId: string; day: string }[];
  todoLists?: { id: string; name: string }[];
  todos?: { listId: string; title: string; note: string | null; due: string | null; doneAt: string | null }[];
  counters?: { id: string; name: string; unit: string }[];
  countLogs?: { counterId: string; amount: number; ts: number }[];
};

export type Table = { header: string[]; rows: Cell[][] };

export function txnKind(x: Pick<Txn, 'toAccId' | 'adjust' | 'amount' | 'income'>): string {
  if (x.toAccId) return t('Transfer');
  if (x.adjust) return t('Balance correction');
  if (x.amount > 0) return x.income ? t('Income') : t('Refund');
  return t('Expense');
}

/** Rows for a set of transactions, as the table on the website shows them. */
export function txnRows(txns: Txn[], accounts: { id: string; name: string }[]): Table {
  const acc = new Map(accounts.map((a) => [a.id, a.name]));
  return {
    header: [t('Date'), t('Description'), t('Category'), t('Account'), t('Amount'), t('Currency'), t('Type'), t('Note')],
    rows: [...txns]
      .sort((a, b) => b.ts - a.ts)
      .map((x) => [
        csvDate(x.ts),
        x.name,
        tData(x.cat),
        x.toAccId ? `${acc.get(x.accId || '') || ''} → ${acc.get(x.toAccId) || ''}` : acc.get(x.accId || '') || '',
        x.amount,
        currentCurrency(),
        txnKind(x),
        x.note || '',
      ]),
  };
}

export function workoutRows(all: FullExport, wCats: { id: string; name: string }[]): Table {
  const cats = new Map((all.wCats || wCats).map((c) => [c.id, c.name]));
  return {
    header: [t('Date'), t('Workout'), t('Category'), t('Minutes'), t('Distance'), t('Calories'), t('Intensity'), t('Note')],
    rows: [...(all.workouts || [])]
      .sort((a, b) => b.ts - a.ts)
      .map((w) => [csvDate(w.ts), w.name, tData(cats.get(w.catId || '') || ''), w.dur, w.dist || '', w.kcal ?? '', w.intensity ? t(w.intensity) : '', w.note || '']),
  };
}

/** Every set of every workout, a row each, in the person's own units. */
export function setRows(all: FullExport): Table {
  const f = fitnessOf(all.profile);
  const kinds = { w: t('Warm-up'), d: t('Drop set'), f: t('To failure') };
  return {
    header: [t('Date'), t('Workout'), t('Exercise name'), t('Set'), t('Kind of set'), t('Weight, {unit}', { unit: unitName(f.unit) }), t('Reps'), t('Distance, {unit}', { unit: distName(f.dist) }), t('Seconds'), t('Effort'), t('Note')],
    rows: [...(all.workouts || [])]
      .sort((a, b) => b.ts - a.ts)
      .flatMap((w) => {
        let at = '';
        let n = 0;
        return (w.sets || []).map((s) => {
          const block = `${s.b ?? ''}|${s.ex}`;
          n = block === at ? n + 1 : 1;
          at = block;
          return [csvDate(w.ts), w.name, s.ex, n, s.k ? kinds[s.k] : '', s.weight ? fromKg(s.weight, f.unit) : '', s.reps || '', s.m ? fromMetres(s.m, f.dist) : '', s.s ?? '', s.rpe ?? '', s.note || ''] as Cell[];
        });
      }),
  };
}

export function sleepRows(all: FullExport): Table {
  return {
    header: [t('Night of'), t('Kind'), t('Hours'), t('How it felt'), t('Bedtime'), t('Woke up'), t('Deep sleep, minutes'), t('REM sleep, minutes'), t('Core sleep, minutes'), t('Awake, minutes'), t('Source'), t('Note')],
    rows: [...(all.nights || [])]
      .sort((a, b) => b.ts - a.ts)
      .map((n) => {
        const feel = feelOf(n);
        return [
          dayKey(n.ts), isNap(n) ? t('Nap') : t('Night'), n.hours, feel ? feelName(feel) : '', n.bedH == null ? '' : fmtClock(n.bedH), n.wakeH == null ? '' : fmtClock(n.wakeH),
          n.stages?.deep ?? '', n.stages?.rem ?? '', n.stages?.light ?? '', n.stages ? n.stages.awake : '', n.source || '', n.note || '',
        ];
      }),
  };
}

/** Each check-in with its habit's name, newest day first. */
export function habitRows(all: FullExport, habits: { id: string; name: string }[]): Table {
  const names = new Map((all.habits || habits).map((h) => [h.id, h.name]));
  return {
    header: [t('Day'), t('Habit done')],
    rows: [...(all.checkins || [])]
      .filter((c) => names.has(c.habitId))
      .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
      .map((c) => [c.day, tData(names.get(c.habitId)!)]),
  };
}

/** Every task, list by list, open and done. */
export function todoRows(all: FullExport): Table {
  const lists = new Map((all.todoLists || []).map((l) => [l.id, l.name]));
  return {
    header: [t('List'), t('Task'), t('Due'), t('Done'), t('Note')],
    rows: (all.todos || []).map((x) => {
      const done = x.doneAt ? Date.parse(x.doneAt) : NaN;
      return [tData(lists.get(x.listId) || ''), x.title, x.due || '', isFinite(done) ? csvDate(done) : '', x.note || ''];
    }),
  };
}

/** Every counter log, newest first. */
export function counterRows(all: FullExport): Table {
  const counters = new Map((all.counters || []).map((c) => [c.id, c]));
  return {
    header: [t('Date'), t('Counter'), t('Amount'), t('Unit')],
    rows: [...(all.countLogs || [])]
      .filter((l) => counters.has(l.counterId))
      .sort((a, b) => b.ts - a.ts)
      .map((l) => {
        const c = counters.get(l.counterId)!;
        return [csvDate(l.ts), tData(c.name), l.amount, c.unit || ''];
      }),
  };
}

/** The JSON's name inside the zip, which Import data looks for. */
export const EXPORT_JSON = 'orpit-data.json';

/** "Orpit export 2026-12-04.zip", on the phone's own calendar. */
export const exportName = (now: number = Date.now()) => `Orpit export ${dayKey(now)}.zip`;

/**
 * The zip: the server's JSON as it came (the file Import data reads back),
 * then one spreadsheet per area, then the receipts (lib/backupFile.ts). File
 * names stay English and plain so they sort and open the same on every system.
 */
export function buildExportZip(all: FullExport & Record<string, unknown>, fallback: { wCats: { id: string; name: string }[]; habits: { id: string; name: string }[] }, now: number = Date.now(), receipts: ZipEntry[] = []): Uint8Array {
  const csv = (x: Table) => toCsv(x.header, x.rows);
  return zipStore(
    [
      { name: EXPORT_JSON, data: JSON.stringify(all, null, 2) },
      { name: 'habits.csv', data: csv(habitRows(all, fallback.habits)) },
      { name: 'workouts.csv', data: csv(workoutRows(all, fallback.wCats)) },
      { name: 'workout-sets.csv', data: csv(setRows(all)) },
      { name: 'sleep.csv', data: csv(sleepRows(all)) },
      { name: 'money-transactions.csv', data: csv(txnRows(all.txns || [], all.accounts || [])) },
      { name: 'todos.csv', data: csv(todoRows(all)) },
      { name: 'counters.csv', data: csv(counterRows(all)) },
      ...receipts,
    ],
    new Date(now)
  );
}

/** "48 KB", "1.2 MB": the size said in the confirmation. */
export function fileSize(bytes: number): string {
  if (bytes < 1024 * 1024) return t('{n} KB', { n: Math.max(1, Math.round(bytes / 1024)) });
  return t('{n} MB', { n: Math.round((bytes / (1024 * 1024)) * 10) / 10 });
}
