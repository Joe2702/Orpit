import { describe, it, expect, vi, beforeEach } from 'vitest';

// Apple Pay payments passed on by the iPhone's Shortcuts app: the amount read
// as the phone writes it, into the right account, and never counted twice with
// the bank's own text about the same payment.

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
});
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}), Capacitor: { getPlatform: () => 'ios' } }));

import { forgetPay, notePay, payHeardAt, payRow, readAmount, type Payment } from '../lib/applePay';
import { buildRows, isPay } from '../lib/ledger';
import { parseSms } from '../lib/smsParse';
import { parseActions, planAction } from '../lib/widgetQueue';
import type { AppState } from '../types';

const AT = Date.parse('2026-12-24T13:00:00');
const MIN = 60_000;
const state = (over: Partial<AppState> = {}): AppState =>
  ({
    profile: { name: 'Sara', currency: 'EGP' },
    txns: [],
    fcats: ['Groceries', 'Coffee', 'Other'].map((name, i) => ({ id: `c${i}`, name, kind: 'expense' })),
    accounts: [
      { id: 'cash', name: 'Cash', type: 'Cash' },
      { id: 'cib', name: 'CIB', type: 'Bank account', smsLinks: [{ sender: 'CIB', card: '1234' }] },
    ],
    ...over,
  }) as unknown as AppState;
const pay = (over: Partial<Payment> = {}): Payment => ({ id: 'A-1', amount: 450, currency: 'EGP', merchant: 'Carrefour', card: 'CIB Visa Platinum', ts: AT, ...over });

beforeEach(() => mem.clear());

describe('The amount, as the phone writes it', () => {
  it.each([
    ['EGP 120.00', 120, 'EGP'],
    ['EGP 1,234.50', 1234.5, 'EGP'],
    ['US$9.99', 9.99, 'USD'],
    ['\u200f١٢٠٫٠٠ ج.م.\u200f', 120, 'EGP'],
    ['\u200f١٬٢٣٤٫٥٠ ج.م.\u200f', 1234.5, 'EGP'],
    ['\u200f٩٫٩٩ US$', 9.99, 'USD'],
    ['9,99 €', 9.99, 'EUR'],
    ['1.234,50 €', 1234.5, 'EUR'],
    ['1 234,50 €', 1234.5, 'EUR'],
    ['£5', 5, 'GBP'],
    ['KWD 1.500', 1.5, 'KWD'],
    ['EGP 1,500', 1500, 'EGP'],
    ['¥1,200', 1200, 'JPY'],
    ['450', 450, null],
  ])('%s', (text, amount, currency) => expect(readAmount(text)).toEqual({ amount, currency }));
  it('has nothing to say about a pass', () => expect(readAmount('Metro pass')).toBeNull());
});

describe('Off the queue', () => {
  const queued = (over: object) => parseActions([{ id: 'A-1', at: AT, kind: 'pay', amount: 'EGP 450.00', merchant: ' Carrefour ', card: 'CIB Visa Platinum', ...over }]);
  it('becomes a payment', () => {
    const [a] = queued({});
    expect(planAction(state(), a)).toEqual({ do: 'pay', payment: pay() });
  });
  it('skips a pass, and a payment that is already in, but still takes them off', () => {
    const [none] = queued({ amount: 'EGP 0.00' });
    expect(planAction(state(), none)).toEqual({ do: 'skip' });
    const [odd] = queued({ amount: 'Free' });
    expect(planAction(state(), odd)).toEqual({ do: 'skip' });
    const [again] = queued({});
    expect(planAction(state({ txns: [{ id: 't', ts: AT, amount: -450, income: false }] as AppState['txns'] }), again)).toEqual({ do: 'skip' });
  });
});

describe('Into Money', () => {
  it('goes into the bank’s account when the card says which bank', () => {
    const { row } = payRow(state(), pay(), {});
    expect(row).toMatchObject({ name: 'Carrefour', cat: 'Groceries', amount: 450, income: false, link: { sender: 'CIB', card: null } });
    expect(isPay(row!.key)).toBe(true);
  });
  it('goes on the bank’s one credit card when it’s that card', () => {
    const s = state();
    s.accounts.push({ id: 'cc', name: 'CIB card', type: 'Credit card', smsLinks: [{ sender: 'CIB', card: '9876' }] } as AppState['accounts'][number]);
    expect(payRow(s, pay({ card: 'CIB Credit Visa' }), {}).row!.link).toMatchObject({ sender: 'CIB', card: '9876', type: 'Credit card' });
    expect(payRow(s, pay(), {}).row!.link).toMatchObject({ sender: 'CIB', card: null });
  });
  it('is an ordinary entry with anyone else’s card, in the account the last one ended up in', () => {
    const p = pay({ card: 'Revolut', merchant: 'Costa' });
    expect(payRow(state(), p, {})).toMatchObject({ row: null, entry: { name: 'Costa', cat: 'Coffee', amount: 450, accId: 'cash' } });
    notePay(p);
    const moved = state({ txns: [{ id: 't', ts: AT, amount: -450, accId: 'cib' }] as AppState['txns'] });
    expect(payRow(moved, { ...p, ts: AT + MIN }, {}).entry.accId).toBe('cib');
  });
  it('is turned into the home currency', () => {
    const { row } = payRow(state(), pay({ amount: 10, currency: 'USD' }), { USD: { rate: 50, estimated: false } });
    expect(row!.amount).toBe(500);
    expect(row!.note).toContain('USD 10');
  });
  it('remembers when it last heard, until signing out', () => {
    expect(payHeardAt()).toBe(0);
    notePay(pay());
    expect(payHeardAt()).toBe(AT);
    forgetPay();
    expect(payHeardAt()).toBe(0);
  });
});

describe('The bank’s text about the same payment', () => {
  const text = (ts: number, amount = '450.00', card = '1234') => {
    const p = parseSms({ id: 'm', sender: 'CIB', body: `Your debit card ending with ${card} was charged EGP ${amount} at CARREFOUR`, ts }, 'EGP');
    if (!p) throw new Error('not read');
    return { p, sender: 'CIB' };
  };
  const inLedger = (key: string, accId: string, ts = AT) => state({ txns: [{ id: 't1', sms: true, smsKey: key, accId, ts, amount: -450, income: false }] as unknown as AppState['txns'] });

  it('is the same one, whichever came first', () => {
    const [row] = buildRows([text(AT + MIN)], { home: 'EGP', state: inLedger('pay-A-1', 'cib'), fx: {} });
    expect(row.dupOf).toBe('t1');
    expect(payRow(inLedger('hash', 'cib', AT + MIN), pay(), {}).row!.dupOf).toBe('t1');
  });
  it('is the same one when the text put it in another of the bank’s accounts', () => {
    const s = inLedger('hash', 'cc', AT + MIN);
    s.accounts.push({ id: 'cc', name: 'CIB card', type: 'Credit card', smsLinks: [{ sender: 'CIB', card: '9876' }] } as AppState['accounts'][number]);
    expect(payRow(s, pay(), {}).row!.dupOf).toBe('t1');
  });
  it('is another one ten minutes apart, for another amount, or from another bank', () => {
    expect(payRow(inLedger('hash', 'cib', AT + 10 * MIN), pay(), {}).row!.dupOf).toBeUndefined();
    expect(payRow(inLedger('hash', 'cib'), pay({ amount: 451 }), {}).row!.dupOf).toBeUndefined();
    expect(payRow(inLedger('hash', 'cib'), pay({ card: 'QNB Visa' }), {}).row!.dupOf).toBeUndefined();
  });
  it('leaves two texts about two of a bank’s accounts as two', () => {
    const s = inLedger('hash', 'cc');
    s.accounts.push({ id: 'cc', name: 'CIB card', type: 'Credit card', smsLinks: [{ sender: 'CIB', card: '9876' }] } as AppState['accounts'][number]);
    expect(buildRows([text(AT + MIN)], { home: 'EGP', state: s, fx: {} })[0].dupOf).toBeUndefined();
  });
});
