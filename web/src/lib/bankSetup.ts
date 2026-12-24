import { Capacitor, registerPlugin } from '@capacitor/core';
import BANKS from './egyptBanks.json';

// Automatic bank payments on an iPhone.
//
// iOS lets no app read texts, and no Egyptian bank offers a connection to its
// accounts yet. What's left, and what every wallet app on an iPhone uses, is
// an automation in Apple's Shortcuts app that passes a bank's text on as it
// arrives. Orpit brings that automation ready made (public/orpit-bank-payments
// .shortcut, from ios/scripts/bank-shortcut.mjs): people add it and switch it
// on, rather than build it. It also listens to the banks' own apps, which
// iOS 27 allows; before iOS 27 an automation couldn't be handed over at all.

/** The automations Orpit brings, by file (public/<name>.shortcut). */
export type ReadyMade = 'orpit-bank-payments' | 'orpit-apple-pay';

interface OrbitBankPlugin {
  /** Whether this iPhone can take the ready-made automation (iOS 27). */
  check(): Promise<{ supported: boolean }>;
  /** Offer the file to Shortcuts. `offered` is false when nothing here opens it. */
  add(o: { file: ReadyMade }): Promise<{ offered: boolean }>;
  /** Open Shortcuts, to switch it on. */
  openShortcuts(): Promise<{ opened: boolean }>;
}
export const OrbitBank = registerPlugin<OrbitBankPlugin>('OrbitBank');

export async function bankSetupSupported(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'ios') return false;
  try {
    return (await OrbitBank.check()).supported;
  } catch {
    return false;
  }
}

/** The banks whose apps it listens to, each once. */
export const BANK_NAMES: string[] = [...new Set(BANKS.map((b) => b.name))];

/**
 * One name for a bank however it's heard of: its text is from "CIB" and its
 * app's alert from "CIB Mobile Banking App". With one name, the ledger sees
 * that the two are one payment (lib/ledger.ts) and keeps them in one account.
 * Anyone else stays as they signed.
 */
export function bankFrom(sender: string): string {
  const s = sender.trim();
  const k = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return BANKS.find((b) => b.says.some((x) => k.startsWith(x)))?.name ?? s;
}

const HEARD = 'orpit_bank_heard';
/** When the automation last passed something on, so the setup can say it works. */
export function bankHeardAt(): number {
  try {
    return Number(localStorage.getItem(HEARD)) || 0;
  } catch {
    return 0;
  }
}
export function noteBankHeard(ts: number): void {
  try {
    localStorage.setItem(HEARD, String(Math.max(ts, bankHeardAt())));
  } catch {
    /* only the "It's working" line goes without */
  }
}
export function forgetBankHeard(): void {
  try {
    localStorage.removeItem(HEARD);
  } catch {
    /* nothing kept */
  }
}
