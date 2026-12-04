import { describe, it, expect } from 'vitest';
import { budgetHealth, derive } from '../lib/derive';
import { monthToDate, spendBetween } from '../lib/money';
import { money, setCurrency } from '../lib/format';
import type { AppState, Archive, Txn } from '../types';

// Money numbers people can check: month comparisons over the same days, a
// budget status that agrees with its own forecast, one "spent this month"
// everywhere, and one precision rule.

const dec4 = new Date(2026, 11, 4, 15).getTime(); // 4 December 2026
const archive: Archive = { workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0, txnSum: 0, activeDays: 0, earliestTs: null, accSums: {}, windowDays: 400 };
const txn = (id: string, amount: number, ts: number, extra: Partial<Txn> = {}): Txn =>
  ({ id, name: 'Thing', cat: 'Food', amount, income: amount > 0, accId: 'a', toAccId: null, adjust: false, note: null, photo: false, ts, ...extra }) as Txn;
const state = (txns: Txn[], budgets = [{ id: 'b', cat: 'Food', limit: 3000, rollover: false }]): AppState =>
  ({
    profile: { createdAt: 0 },
    habits: [], checkins: [], wCats: [], workouts: [], nights: [], txns,
    accounts: [{ id: 'a', name: 'Bank', type: 'Bank', color: 'blue', opening: 5000 }, { id: 's', name: 'Savings', type: 'Savings', color: 'green', opening: 0 }],
    fcats: [], budgets, goals: [], recurring: [],
    counters: [], countLogs: [], wTemplates: [], archive,
  }) as unknown as AppState;
const at = (m: number, d: number, h = 12) => new Date(2026, m, d, h).getTime();

describe('month to date', () => {
  it('on 4 December compares 1–4 December with 1–4 November', () => {
    const w = monthToDate(dec4);
    expect(w.start).toBe(at(11, 1, 0));
    expect(w.end).toBe(at(11, 5, 0));
    expect(w.prevStart).toBe(at(10, 1, 0));
    expect(w.prevEnd).toBe(at(10, 5, 0));
    expect(w.day).toBe(4);
  });

  it('on 31 March compares with all of February, not into March', () => {
    const w = monthToDate(new Date(2026, 2, 31, 9).getTime());
    expect(w.prevStart).toBe(new Date(2026, 1, 1).getTime());
    expect(w.prevEnd).toBe(new Date(2026, 2, 1).getTime());
  });

  it('on 1 January looks back to 1 December of the year before', () => {
    const w = monthToDate(new Date(2027, 0, 1, 9).getTime());
    expect(w.prevStart).toBe(new Date(2026, 11, 1).getTime());
    expect(w.prevEnd).toBe(new Date(2026, 11, 2).getTime());
  });

  it('derive compares the same days, not four days with a whole month', () => {
    const txns = [
      txn('n1', -1000, at(10, 2)), // 2 Nov: counts
      txn('n2', -500, at(10, 4, 23)), // late on 4 Nov: counts
      txn('n3', -9500, at(10, 5)), // 5 Nov: after "this point" last month
      txn('n4', -20000, at(10, 28)),
      txn('d1', -800, at(11, 1)),
      txn('d2', -400, at(11, 3)),
      txn('d3', -3000, at(11, 20)), // a bill logged ahead: not "so far"
    ];
    const d = derive(state(txns), 'Month', 0, dec4);
    expect(d.spentPrevMonth).toBe(31000);
    expect(d.spentPrevMonthToDate).toBe(1500);
    expect(d.spentThisMonthToDate).toBe(1200);
    expect(d.spentThisMonth).toBe(4200);
    expect(d.monthDay).toBe(4);
  });
});

describe('one "spent this month"', () => {
  it('leaves out transfers and corrections, whatever list it is given', () => {
    const txns = [
      txn('1', -100, at(11, 2)),
      txn('2', -400, at(11, 2), { toAccId: 's' }),
      txn('3', -50, at(11, 2), { adjust: true }),
      txn('4', 30, at(11, 3), { income: false }), // a refund takes spending back
    ];
    expect(spendBetween(txns, at(11, 1, 0), at(11, 5, 0))).toEqual({ total: 70, byCat: { Food: 70 } });
  });

  it('budgets and the rest add up to the same total Insights shows', () => {
    const txns = [txn('1', -900, at(11, 2)), txn('2', -9500, at(11, 1), { cat: 'Housing' })];
    const d = derive(state(txns), 'Month', 0, dec4);
    expect(d.spentThisMonth).toBe(10400);
    expect(d.budgetSpent).toBe(900);
    expect(d.spentThisMonth - d.budgetSpent).toBe(9500);
  });
});

describe('budget status follows the forecast', () => {
  it('never says "On track" when the projection is over', () => {
    expect(budgetHealth(17, true).status).toBe('Trending over');
    expect(budgetHealth(17, true).color).toBe('var(--warning)');
    expect(budgetHealth(85, true).status).toBe('Trending over');
    expect(budgetHealth(17, false).status).toBe('On track');
    expect(budgetHealth(85, false).status).toBe('Close to limit');
    expect(budgetHealth(120, false).status).toBe('Over budget');
  });

  it('a budget 17% used on the 4th, on pace for more than its limit, is trending over', () => {
    const d = derive(state([txn('1', -414, at(11, 2))], [{ id: 'b', cat: 'Food', limit: 2500, rollover: false }]), 'Month', 0, dec4);
    const b = d.budgets[0];
    expect(b.pct).toBe(17);
    expect(b.projected).toBeGreaterThan(2500);
    expect(b.willExceed).toBe(true);
    expect(b.status).toBe('Trending over');
  });
});

describe('one money precision', () => {
  it('shows whole units from 1 up, and the minor unit only below 1', () => {
    setCurrency('EGP');
    expect(money(12163.52)).toBe('E£12,164');
    expect(money(31543)).toBe('E£31,543');
    expect(money(-45.5)).toBe('E£46');
    expect(money(0.5)).toBe('E£0.50');
    expect(money(0)).toBe('E£0');
    setCurrency('KWD');
    expect(money(0.25)).toMatch(/0\.250$/);
    setCurrency('EGP');
  });
});
