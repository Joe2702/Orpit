import { describe, it, expect, beforeEach } from 'vitest';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
};

const { bankFrom, BANK_NAMES } = await import('../lib/bankSetup');
const { importBankTexts } = await import('../lib/smsSync');
const { freshGuestState } = await import('../lib/guest');
import BANKS from '../lib/egyptBanks.json';
import type { AppState } from '../types';
import type { SmsRow } from '../lib/ledger';

// Bank payments on an iPhone: a text and the bank's app can both tell of one
// payment, and one text can be handed over twice.

beforeEach(() => mem.clear());

describe('which bank it is', () => {
  it('is one name, from its texts or its app', () => {
    for (const b of BANKS) expect(bankFrom(b.appName)).toBe(b.name);
    expect(['CIB', 'cib', 'NBE', 'BanqueMisr', 'QNB ALAHLI'].map(bankFrom)).toEqual(['CIB', 'CIB', 'NBE', 'Banque Misr', 'QNB']);
  });
  it('leaves anyone else as they signed', () => {
    expect(['VF-Cash', 'Bank', '', ' 19623 '].map(bankFrom)).toEqual(['VF-Cash', 'Bank', '', '19623']);
  });
  it('keeps the list short enough for Shortcuts, each app once', () => {
    expect(BANKS.length).toBeLessThanOrEqual(30);
    expect(new Set(BANKS.map((b) => b.app)).size).toBe(BANKS.length);
    expect(new Set(BANK_NAMES).size).toBe(BANK_NAMES.length);
  });
});

describe('one payment heard of twice', () => {
  const T = new Date(2026, 11, 18, 14).getTime();
  const give = async (state: AppState, sender: string, body: string, ts: number) => {
    const pushed: SmsRow[] = [];
    const r = await importBankTexts(state, [{ sender, body, ts }], async (rows) => {
      pushed.push(...rows);
      return state;
    });
    return { ...r, pushed };
  };
  const text = 'Your CIB card ending 1234 was charged EGP 250.00 at CARREFOUR';

  it('drops the same words handed over again within moments', async () => {
    const s = freshGuestState(T);
    expect((await give(s, 'CIB', text, T)).pushed).toHaveLength(1);
    const again = await give(s, 'Bank', text, T + 1500);
    expect(again.pushed).toHaveLength(0);
    expect(again.read).toBe(1);
    // The same shop and price an hour later is another payment.
    expect((await give(s, 'CIB', text, T + 3600_000)).pushed).toHaveLength(1);
  });

  it('tries the same message again when saving it failed', async () => {
    const s = freshGuestState(T);
    await expect(importBankTexts(s, [{ sender: 'CIB', body: text, ts: T }], async () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
    expect((await give(s, 'CIB', text, T)).pushed).toHaveLength(1);
  });

  it('sees a text and the app’s alert as one, in one account', async () => {
    const s = freshGuestState(T);
    const first = await give(s, 'CIB', text, T);
    const link = first.pushed[0].link!;
    const acc = { ...s.accounts[0], id: 'cib', smsLinks: [link] };
    const had: AppState = {
      ...s,
      accounts: [...s.accounts, acc],
      txns: [{ id: 'x', name: 'Carrefour', cat: 'Groceries', amount: -250, income: false, accId: 'cib', toAccId: null, adjust: false, note: null, photo: false, ts: T, sms: true, smsKey: first.pushed[0].key }],
    };
    const alert = await give(had, 'CIB Mobile Banking App', 'Purchase of EGP 250.00 at CARREFOUR with your card 1234', T + 20_000);
    expect(alert.pushed[0].dupOf).toBe('x');
  });
});
