import { describe, it, expect, vi } from 'vitest';

// The bank-messages sheet answers the flow that opened it once: "Allow bank
// messages" is a yes, closing it any other way a no, and nothing after the
// first answer changes it. Android's permission prompt only follows a yes
// (lib/bankTracking).

vi.mock('../store', () => ({ useStore: () => ({}) }));
vi.mock('../api', () => ({ api: {} }));
vi.mock('../lib/smsSync', () => ({ enableSms: vi.fn(), syncSms: vi.fn(), smsSupported: () => true }));

const { answerBankAsk, askBank } = await import('../lib/bankTracking');

describe('the bank-messages ask', () => {
  it('opens the sheet and resolves with the first answer', async () => {
    const open = vi.fn();
    const asked = askBank(open);
    expect(open).toHaveBeenCalledOnce();
    answerBankAsk(true);
    answerBankAsk(false); // the sheet closing after Allow
    await expect(asked).resolves.toBe(true);
  });

  it('is a no when the sheet just closes', async () => {
    const asked = askBank(() => {});
    answerBankAsk(false);
    await expect(asked).resolves.toBe(false);
  });

  it('turns down a question left hanging when a new one is asked', async () => {
    const first = askBank(() => {});
    const second = askBank(() => {});
    answerBankAsk(true);
    await expect(first).resolves.toBe(false);
    await expect(second).resolves.toBe(true);
  });

  it('does nothing with no question open', () => {
    expect(() => answerBankAsk(true)).not.toThrow();
  });
});
