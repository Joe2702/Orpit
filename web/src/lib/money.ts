import type { Txn } from '../types';

// What counts as spending and what as income.
//
// Not just the sign. Money back for a purchase (a refund, a reversed charge)
// is positive but isn't earnings: counted as income it inflates the month's
// income and leaves the purchase it cancels in the spending, so both totals
// are wrong by the same amount. It is spending in reverse.

export const isRefund = (t: Pick<Txn, 'amount' | 'income' | 'adjust' | 'toAccId'>): boolean =>
  t.amount > 0 && !t.income && !t.adjust && !t.toAccId;

/** Counts toward spending, as -amount: payments out, and refunds taking it back. */
export const isSpend = (t: Pick<Txn, 'amount' | 'income' | 'adjust' | 'toAccId'>): boolean => t.amount < 0 || isRefund(t);

export const isIncome = (t: Pick<Txn, 'amount' | 'income'>): boolean => t.amount > 0 && !!t.income;

/**
 * Spending from `start` up to (not including) `end`, in total and by category.
 * One sum for every screen, so Insights, Budgets and the widget can't give two
 * different "spent this month" figures. Transfers and balance corrections are
 * left out here too, whatever list is passed in.
 */
export function spendBetween(
  txns: Pick<Txn, 'amount' | 'income' | 'adjust' | 'toAccId' | 'ts' | 'cat'>[],
  start: number,
  end: number
): { total: number; byCat: Record<string, number> } {
  const byCat: Record<string, number> = {};
  let total = 0;
  for (const t of txns) {
    if (t.toAccId || t.adjust || !isSpend(t) || t.ts < start || t.ts >= end) continue;
    total -= t.amount;
    byCat[t.cat] = (byCat[t.cat] || 0) - t.amount;
  }
  return { total, byCat };
}

/**
 * This month so far and the same days of last month: on 4 December, 1–4
 * December against 1–4 November. Comparing four days with a whole month made
 * every early month look like a windfall. Last month ends early when it is
 * shorter: on 31 March all of February is the comparison.
 */
export function monthToDate(now: number): { start: number; end: number; prevStart: number; prevEnd: number; day: number } {
  const d = new Date(now);
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const prevDays = new Date(y, m, 0).getDate();
  return {
    start: new Date(y, m, 1).getTime(),
    end: new Date(y, m, day + 1).getTime(),
    prevStart: new Date(y, m - 1, 1).getTime(),
    prevEnd: new Date(y, m - 1, Math.min(day, prevDays) + 1).getTime(),
    day,
  };
}

/** Before this day of the month a percentage change is mostly noise. */
export const MONTH_PCT_FROM_DAY = 7;
