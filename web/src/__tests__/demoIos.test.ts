import { describe, it, expect } from 'vitest';
// @ts-expect-error plain-JS demo data shared with the screenshot tour
import { state as seed } from '../../../tools/richstate.mjs';
import { withoutBankMessages } from '../demo';
import type { AppState } from '../types';

// The App Store pictures are taken from the demo as an iPhone has it
// (tools/store/shots.mjs): nothing only bank messages can produce (IA-10).
describe('the iPhone demo', () => {
  const ios = withoutBankMessages(JSON.parse(JSON.stringify(seed)) as AppState);

  it('has no entry, flag or balance from a bank message', () => {
    const txns = ios.txns as any[];
    expect(txns.some((x) => x.sms || x.auto || x.review || x.smsKey || x.pairKey || x.dupOf)).toBe(false);
    const accounts = ios.accounts as any[];
    expect(accounts.some((a) => a.smsBalance != null || a.smsBalanceTs != null || a.smsLinks.length)).toBe(false);
  });

  it('keeps everything typed by hand', () => {
    const typed = (seed.txns as any[]).filter((x) => !x.auto && !x.smsKey);
    expect(ios.txns.length).toBe(typed.length);
    expect(ios.txns.some((x) => x.name === 'Salary')).toBe(true);
    expect(ios.accounts.length).toBe(seed.accounts.length);
  });
});
