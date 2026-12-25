import BANKS from './egyptBanks.json';
import { isNamed } from './merchants';

/** The banks Orpit knows by name, each once. */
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

/** Whether a sender, or a card's name in Wallet, says which bank it is. */
export const isBank = (sender: string): boolean => BANK_NAMES.includes(bankFrom(sender)) || isNamed(sender);
