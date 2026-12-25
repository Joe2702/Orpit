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
  it('goes, with a card that doesn’t say whose it is, into the account the last one ended up in', () => {
    const p = pay({ card: 'Revolut', merchant: 'Costa' });
    expect(payRow(state(), p, {})).toMatchObject({
      row: { name: 'Costa', cat: 'Coffee', amount: 450, link: null, accId: 'cash' },
      entry: { name: 'Costa', cat: 'Coffee', amount: 450, accId: 'cash' },
    });
    notePay(p);
    const moved = state({ txns: [{ id: 't', ts: AT, amount: -450, accId: 'cib' }] as AppState['txns'] });
    expect(payRow(moved, { ...p, ts: AT + MIN }, {}).entry.accId).toBe('cib');
  });
  it('knows a bank by its full name, and its credit card however the bank signs', () => {
    expect(payRow(state(), pay({ card: 'National Bank of Egypt Visa' }), {}).row.link).toMatchObject({ sender: 'NBE' });
    const s = state();
    s.accounts.push({ id: 'cc', name: 'AlexBank card', type: 'Credit card', smsLinks: [{ sender: 'AlexBank', card: '4321' }] } as AppState['accounts'][number]);
    expect(payRow(s, pay({ card: 'ALEXBANK Credit' }), {}).row.link).toMatchObject({ sender: 'AlexBank', card: '4321' });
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
  const inLedger = (key: string, accId: string, ts = AT, over: object = {}) =>
    state({ txns: [{ id: 't1', name: 'Carrefour', cat: 'Groceries', sms: true, auto: true, smsKey: key, accId, ts, amount: -450, income: false, ...over }] as unknown as AppState['txns'] });
  const read = (s: AppState, t: ReturnType<typeof text>, fx = {}) => buildRows([t], { home: 'EGP', state: s, fx })[0];
  /** Counted once: this one is left out, or takes the other's place. */
  const once = (r: { dupOf?: string | null; alsoKeys?: string[] }, key: string) => r.dupOf === 't1' || !!r.alsoKeys?.includes(key);

  it('is the same one, whichever came first', () => {
    // The bank's takes the Apple Pay one's place, under the shop's name.
    const row = read(inLedger('pay-A-1', 'cib', AT, { name: 'Seoudi', cat: 'Groceries' }), text(AT + MIN));
    expect(row).toMatchObject({ alsoKeys: ['pay-A-1'], name: 'Seoudi', cat: 'Groceries', amount: 450, link: { sender: 'CIB', card: '1234' } });
    expect(row.dupOf).toBeUndefined();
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
    s.txns[0].name = 'Costa';
    expect(buildRows([text(AT + MIN)], { home: 'EGP', state: s, fx: {} })[0].dupOf).toBeUndefined();
  });

  it('is the same one when the card doesn’t say which bank it’s from, whichever came first', () => {
    const p = pay({ card: 'Visa Platinum' });
    const { row } = payRow(state(), p, {});
    expect(once(read(inLedger(row.key, 'cash'), text(AT + MIN)), row.key)).toBe(true);
    expect(payRow(inLedger('hash', 'cib', AT + MIN), p, {}).row.dupOf).toBe('t1');
  });
  it('is the same one when it’s the text that doesn’t say which bank', () => {
    const t = { ...text(AT + MIN), sender: 'Payments' };
    expect(once(read(inLedger('pay-A-1', 'cib'), t), 'pay-A-1')).toBe(true);
  });
  it('is the same one when it comes late, once there’s signal again', () => {
    expect(once(read(inLedger('pay-A-1', 'cib'), text(AT + 40 * MIN)), 'pay-A-1')).toBe(true);
    expect(once(read(inLedger('pay-x-A-1', 'cash'), text(AT + 40 * MIN)), 'pay-x-A-1')).toBe(true);
    expect(once(read(inLedger('pay-A-1', 'cib'), text(AT + 180 * MIN)), 'pay-A-1')).toBe(false);
    // With only an amount to go by, and no bank named, a late one isn't enough.
    expect(once(read(inLedger('pay-x-A-1', 'cash', AT, { name: 'Costa' }), text(AT + 40 * MIN)), 'pay-x-A-1')).toBe(false);
  });
  it('is the nearer of two of the same price, so each text answers for one', () => {
    const s = inLedger('pay-A-1', 'cib');
    s.txns.push({ ...s.txns[0], id: 't2', smsKey: 'pay-A-2', ts: AT + 20 * MIN });
    expect(read(s, text(AT + 21 * MIN)).alsoKeys).toEqual(['pay-A-2']);
    expect(read(s, text(AT + MIN)).alsoKeys).toEqual(['pay-A-1']);
    const both = buildRows([text(AT + 21 * MIN), text(AT + 25 * MIN)], { home: 'EGP', state: s, fx: {} });
    expect(both.map((r) => r.alsoKeys)).toEqual([['pay-A-2'], ['pay-A-1']]);
  });
  it('is the same one abroad, though the bank’s rate isn’t the day’s', () => {
    const paid = { amount: -500, note: 'USD 10 at 50.00' };
    const row = read(inLedger('pay-A-1', 'cib', AT, paid), text(AT + MIN, '518.40'));
    expect(row).toMatchObject({ alsoKeys: ['pay-A-1'], amount: 518.4 });
    expect(once(read(inLedger('pay-A-1', 'cib', AT, paid), text(AT + MIN, '700.00')), 'pay-A-1')).toBe(false);
    // Neither was abroad: near isn't the same.
    expect(once(read(inLedger('pay-A-1', 'cib', AT, { amount: -500 }), text(AT + MIN, '518.40')), 'pay-A-1')).toBe(false);
  });
  it('leaves an entry with a receipt where it is', () => {
    const row = read(inLedger('pay-A-1', 'cib', AT, { photo: true }), text(AT + MIN));
    expect(row.dupOf).toBe('t1');
    expect(row.alsoKeys).toBeUndefined();
  });
  it('is not a transfer of the same amount, with a card that doesn’t say whose it is', () => {
    const p = parseSms({ id: 'm', sender: 'CIB', body: 'You have sent EGP 450.00 via InstaPay to account ending 1111. Available balance EGP 3,500.00', ts: AT + MIN }, 'EGP')!;
    expect(once(buildRows([{ p, sender: 'CIB' }], { home: 'EGP', state: inLedger('pay-x-A-1', 'cash'), fx: {} })[0], 'pay-x-A-1')).toBe(false);
  });
  it('is the same one from the bank’s app, which didn’t say which card', () => {
    const s = inLedger('hash', 'cc');
    s.accounts.push({ id: 'cc', name: 'CIB card', type: 'Credit card', smsLinks: [{ sender: 'CIB', card: '9876' }] } as AppState['accounts'][number]);
    const p = parseSms({ id: 'm', sender: 'CIB', body: 'Your card was charged EGP 450.00 at CARREFOUR', ts: AT + MIN }, 'EGP')!;
    expect(p.card).toBeNull();
    expect(buildRows([{ p, sender: 'CIB' }], { home: 'EGP', state: s, fx: {} })[0].dupOf).toBe('t1');
  });
});
