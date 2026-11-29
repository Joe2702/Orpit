import { describe, it, expect } from 'vitest';
import { netWorthPoints, rangeFrom, stepFor, earliestDay } from '../lib/netWorth';
import { accountBalance } from '../lib/ledger';
import { derive, endOfToday } from '../lib/derive';
import { moneyShort } from '../lib/format';
import { addDays, startOfDay } from '../lib/period';
import type { AppState, Archive, Txn } from '../types';

// Net worth over any range. The walk back from today's total must land on
// exactly what adding every account up at that moment gives, including
// accounts whose balance a bank message fixed, and transfers.

const D = 86400000;
const now = new Date(2026, 10, 29, 15, 0).getTime();

const emptyArchive: Archive = {
  workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0,
  txnSum: 0, activeDays: 0, earliestTs: null, accSums: { a: 250 }, windowDays: 400,
};
const tx = (id: string, amount: number, accId: string, daysAgo: number, toAccId: string | null = null): Txn =>
  ({ id, name: 'x', cat: 'Food', amount, income: amount > 0, accId, toAccId, adjust: false, note: null, photo: false, ts: now - daysAgo * D }) as Txn;

function state(): AppState {
  const txns: Txn[] = [];
  // A year of spending, pay each month, a transfer, and a payment dated tomorrow.
  for (let i = 0; i < 360; i += 3) txns.push(tx('s' + i, -(40 + (i % 7) * 13), i % 2 ? 'a' : 'b', i + 0.3));
  for (let i = 5; i < 360; i += 30) txns.push(tx('p' + i, 9000, 'a', i));
  txns.push(tx('t', -2500, 'a', 12, 'c'));
  txns.push(tx('f', -700, 'a', -1));
  return {
    profile: { name: 'T', currency: 'EGP', createdAt: now - 500 * D },
    habits: [], checkins: [], wCats: [], workouts: [], nights: [], txns,
    accounts: [
      { id: 'a', name: 'Bank', type: 'Bank', color: 'blue', opening: 1000 },
      // A bank message said this one held 4,200 forty days ago.
      { id: 'b', name: 'Card', type: 'Bank', color: 'rose', opening: 0, smsBalance: 4200, smsBalanceTs: now - 40 * D },
      { id: 'c', name: 'Savings', type: 'Savings', color: 'teal', opening: 300 },
    ],
    fcats: [], budgets: [], goals: [], recurring: [], counters: [], countLogs: [], wTemplates: [],
    archive: emptyArchive,
  } as unknown as AppState;
}

const direct = (s: AppState, at: number) =>
  Math.round(s.accounts.reduce((sum, a) => sum + accountBalance(a, s.txns, s.archive?.accSums?.[a.id] || 0, at), 0) * 100) / 100;

describe('net worth over a range', () => {
  const s = state();

  it('matches adding up every account at each point, for every preset', () => {
    for (const r of ['7d', '1m', '3m', '6m', '1y'] as const) {
      const { points } = netWorthPoints(s, rangeFrom(r, now), now, now);
      for (const p of points) expect(p.value).toBeCloseTo(direct(s, p.ts), 2);
    }
  });

  it('ends on today’s total, the one the accounts show', () => {
    const { points } = netWorthPoints(s, rangeFrom('3m', now), now, now);
    expect(points[points.length - 1].ts).toBe(endOfToday(now));
    expect(points[points.length - 1].value).toBeCloseTo(derive(s, 'Month', 0, now).netWorth, 2);
  });

  it('is daily for a week or a month, weekly for six months and a year', () => {
    expect(netWorthPoints(s, rangeFrom('7d', now), now, now).points).toHaveLength(7);
    expect(netWorthPoints(s, rangeFrom('1m', now), now, now).step).toBe('day');
    expect(netWorthPoints(s, rangeFrom('6m', now), now, now).step).toBe('week');
    expect(netWorthPoints(s, rangeFrom('1y', now), now, now).step).toBe('week');
    expect(stepFor(500)).toBe('month');
  });

  it('takes two chosen days in either order, and ends a past range on its last day', () => {
    const from = addDays(startOfDay(now), -50);
    const to = addDays(startOfDay(now), -20);
    const a = netWorthPoints(s, from, to, now).points;
    const b = netWorthPoints(s, to, from, now).points;
    expect(a).toEqual(b);
    expect(a[a.length - 1].ts).toBe(addDays(to, 1));
    for (const p of a) expect(p.value).toBeCloseTo(direct(s, p.ts), 2);
  });

  it('never starts earlier than the payments the device holds', () => {
    const { points } = netWorthPoints(s, now - 900 * D, now, now);
    expect(points[0].ts).toBeGreaterThan(earliestDay(now));
  });
});

describe('short money on chart axes', () => {
  it('keeps the minus sign: net worth below zero is not the same as above it', () => {
    expect(moneyShort(-289000)).toMatch(/^−.*289k$/);
    expect(moneyShort(44000)).not.toMatch(/−/);
  });
});
