// Spreadsheet downloads from the website. Each one asks the server for the full
// history (the app itself only holds the recent window). If that fails nothing
// is saved: a file that quietly stops a year back looks complete, and the
// person would never know what's missing.

import { api } from '../api';
import type { AppState } from '@core/types';
import { downloadCsv, toCsv } from './csv';
import { dayKey } from '@core/lib/format';
import { habitRows, setRows, sleepRows, txnRows, workoutRows, type FullExport as Full, type Table } from '@core/lib/exportFiles';
import { t } from '../i18n';

// The tables are the phone app's (its export zip has the same spreadsheets).
export { txnKind, txnRows } from '@core/lib/exportFiles';

export type ExportKind = 'txns' | 'workouts' | 'sets' | 'sleep' | 'habits';

async function everything(): Promise<Full> {
  const all = (await api.exportAll()) as Full;
  if (!all || !Array.isArray(all.txns)) throw new Error('Incomplete export');
  return all;
}

type Say = (text: string, opts?: { bad?: boolean; action?: { label: string; run: () => void } }) => void;

/**
 * Download a spreadsheet and say how many rows it has, or say that nothing was
 * saved and offer to try again.
 */
export async function saveCsv(kind: ExportKind, state: AppState, toast: Say, said = (n: number) => t('{n} rows saved', { n })): Promise<void> {
  try {
    toast(said(await exportCsv(kind, state)));
  } catch {
    toast(t('Couldn’t get your whole history, so nothing was saved. Check your connection and try again.'), {
      bad: true,
      action: { label: t('Try again'), run: () => void saveCsv(kind, state, toast, said) },
    });
  }
}

const stamp = () => dayKey();

export async function exportCsv(kind: ExportKind, state: AppState): Promise<number> {
  const all = await everything();
  const [name, table]: [string, Table] =
    kind === 'txns'
      ? ['transactions', txnRows(all.txns || [], all.accounts || state.accounts)]
      : kind === 'workouts'
        ? ['workouts', workoutRows(all, state.wCats)]
        : kind === 'sets'
        ? ['workout-sets', setRows(all)]
        : kind === 'sleep'
          ? ['sleep', sleepRows(all)]
          : ['habits', habitRows(all, state.habits)];
  downloadCsv(`orpit-${name}-${stamp()}.csv`, toCsv(table.header, table.rows));
  return table.rows.length;
}
