import { basicNormalize, type ParsedSms } from './smsParse';
import { PAY_ANY, PAY_KEY, buildRows, type Fx, type SmsRow } from './ledger';
import { bankFrom, isBank } from './banks';
import { senderName } from './merchants';
import type { AppState } from '../types';

// Apple Pay payments, on an iPhone.
//
// No app is told about another's Apple Pay payments, but Apple's Shortcuts app
// is: an automation can run when a card in Wallet is used, and gets the
// amount, the shop and the card. Orpit brings that automation ready made
// (public/orpit-apple-pay.shortcut, from ios/scripts/bank-shortcut.mjs); it
// hands the three to Orpit (AddApplePayIntent), which queues them for the app
// (lib/widgetQueue.ts).
//
// Many banks text about the same payment. So it goes in the way a bank's texts
// do, where lib/ledger.ts sees that the two are one: into that bank's account
// when the card's name in Wallet says whose it is, and otherwise into the
// account the card's last payment was in, to be matched with any bank's text.

export interface Payment {
  id: string;
  /** Zero when a pass was tapped rather than money spent. */
  amount: number;
  /** ISO code; null when only a bare figure came. */
  currency: string | null;
  merchant: string;
  card: string;
  ts: number;
}

/** How the phone writes money, by the code it stands for. Longest first: "US$" before "$". */
const SIGNS: [string, string][] = [
  ['US$', 'USD'], ['E£', 'EGP'], ['ج.م', 'EGP'], ['ر.س', 'SAR'], ['د.إ', 'AED'], ['د.ا', 'AED'], ['د.ك', 'KWD'], ['ر.ق', 'QAR'], ['د.ب', 'BHD'], ['ر.ع', 'OMR'], ['د.أ', 'JOD'],
  ['€', 'EUR'], ['£', 'GBP'], ['₺', 'TRY'], ['₹', 'INR'], ['¥', 'JPY'], ['$', 'USD'],
];
/** Those with thousandths, where "1.500" is one and a half. */
const THREE = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'LYD', 'IQD']);

/** "EGP 1,234.50", "US$9.99", "9,99 €" or "‏١٢٠٫٠٠ ج.م.‏" as the phone wrote it. Null without a figure. */
export function readAmount(text: string): { amount: number; currency: string | null } | null {
  const s = basicNormalize(text);
  const figure = s.match(/\d[\d.,'’ ]*/)?.[0].replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
  if (!figure) return null;
  const currency = s.toUpperCase().match(/(?<![A-Z])[A-Z]{3}(?![A-Z$])/)?.[0] ?? SIGNS.find(([sign]) => s.includes(sign))?.[1] ?? null;
  // The last mark is the decimal one when no more than two figures follow it.
  const mark = Math.max(figure.lastIndexOf('.'), figure.lastIndexOf(','));
  const after = figure.length - mark - 1;
  const cents = mark >= 0 && (after <= 2 || (after === 3 && !!currency && THREE.has(currency)));
  const amount = Number(cents ? `${figure.slice(0, mark).replace(/[.,]/g, '')}.${figure.slice(mark + 1)}` : figure.replace(/[.,]/g, ''));
  return Number.isFinite(amount) ? { amount, currency } : null;
}

/** An ordinary entry, on a phone without an Orpit account (which takes no bank texts either). */
export interface PayEntry {
  name: string;
  cat: string;
  amount: number;
  income: false;
  accId: string | null;
  note: string | null;
  ts: number;
}

/**
 * One payment as it goes into Money. `row` goes in the way a bank's texts do;
 * `entry` is for a guest.
 */
export function payRow(state: AppState, p: Payment, fx: Record<string, Fx>): { row: SmsRow; entry: PayEntry } {
  const home = state.profile.currency || 'EGP';
  const bank = senderName(bankFrom(p.card));
  const known = isBank(p.card);
  // A credit card is an account of its own. Told apart by its name in Wallet,
  // and only when there's one it can be.
  const credit = state.accounts.filter((a) => a.type === 'Credit card' && a.smsLinks?.some((l) => l.sender === bank));
  const onCredit = known && /credit|ائتمان/i.test(p.card) && credit.length === 1;
  const parsed: ParsedSms = {
    key: ((known ? PAY_KEY : PAY_ANY) + p.id).slice(0, 80),
    amount: p.amount,
    currency: p.currency ?? home,
    income: false,
    merchant: p.merchant,
    card: onCredit ? credit[0].smsLinks!.find((l) => l.sender === bank)!.card : null,
    ts: p.ts,
    body: p.merchant,
    balance: null,
    fee: 0,
    atm: false,
    refund: false,
    salary: false,
    transfer: false,
    instrument: onCredit ? 'credit' : 'card',
  };
  const [row] = buildRows([{ p: parsed, sender: known ? bank : p.card || 'Apple Pay' }], { home, state, fx });
  const accId = accountFor(state, p.card);
  return {
    row: known ? row : { ...row, link: null, accId },
    entry: { name: row.name, cat: row.cat, amount: row.amount, income: false, accId, note: row.note, ts: p.ts },
  };
}

// ---- Which account a card is ----

const CARDS = 'orpit_pay_cards';
const cards = (): Record<string, number> => {
  try {
    const v = JSON.parse(localStorage.getItem(CARDS) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
};

/**
 * The account of the last payment with this card, so moving one entry to the
 * right account is enough; else one of the same name; else the first.
 */
function accountFor(state: AppState, card: string): string | null {
  const last = cards()[card];
  const before = last ? state.txns.find((x) => x.ts === last)?.accId : null;
  if (before && state.accounts.some((a) => a.id === before)) return before;
  const k = card.trim().toLowerCase();
  const named = k ? state.accounts.find((a) => a.name.length >= 3 && (k.includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(k))) : undefined;
  return (named ?? state.accounts[0])?.id ?? null;
}

/** Remembered once it's in: when, and with which card. */
export function notePay(p: Payment): void {
  try {
    localStorage.setItem(CARDS, JSON.stringify({ ...cards(), [p.card]: p.ts }));
  } catch {
    /* the next one with this card goes to the first account */
  }
}
/** When the automation last passed a payment on, so the setup can say it works. */
export const payHeardAt = (): number => Math.max(0, ...Object.values(cards()).filter((x) => typeof x === 'number'));
export function forgetPay(): void {
  try {
    localStorage.removeItem(CARDS);
  } catch {
    /* nothing kept */
  }
}
