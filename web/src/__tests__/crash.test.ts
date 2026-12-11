import { describe, it, expect, vi, beforeEach } from 'vitest';

// Crash reports leave the phone with what a person typed or owns taken out,
// keep pointing at the file and line, and don't leave at all when switched off.

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
};
vi.mock('../api', () => ({ getToken: () => null }));

const { scrub, crashReportsOn, setCrashReports, reportError } = await import('../lib/crash');

describe('scrub', () => {
  it('removes emails', () => {
    expect(scrub('No account for youssef@example.com')).toBe('No account for [email]');
  });
  it('removes runs of 4 or more digits, keeps short numbers', () => {
    expect(scrub('Card 1234 charged 12500 on day 12')).toBe('Card #### charged #### on day 12');
  });
  it('removes numbers in Arabic digits and with grouping marks', () => {
    expect(scrub('بقيمة ١٢٣٤٥')).toBe('بقيمة ####');
    expect(scrub('مبلغ ۱۲۳۴')).toBe('مبلغ ####');
    expect(scrub('Invalid amount 1,234.56')).toBe('Invalid amount ####');
    expect(scrub('12,500.00 EGP')).toBe('#### EGP');
    expect(scrub('Call +20 100 123 4567')).toBe('Call +####');
    expect(scrub('day 12 of 30')).toBe('day 12 of 30');
  });
  it('removes tokens, keys, fragments and Arabic quotes', () => {
    expect(scrub('Bad header Bearer eyJhbGciOi.eyJzdWIiOjF9.c2lnbmF0dXJl')).toBe('Bad header Bearer [token]');
    expect(scrub('Rejected orb_9f8e7d6c5b4a39281706f5e4d3c2b1a0')).toBe('Rejected [key]');
    expect(scrub('Open https://orpit.app/reset#token=abc')).toBe('Open https://orpit.app/reset#…');
    expect(scrub('لا توجد عادة «اقرأ القرآن»')).toBe('لا توجد عادة «…»');
  });
  it('removes an email cut short by the length cap', () => {
    expect(scrub('No account for sara@gma')).toBe('No account for [email]');
  });
  it('removes quoted strings', () => {
    expect(scrub('Unknown shop "Talabat Maadi"')).toBe('Unknown shop "…"');
    expect(scrub("Cannot read properties of undefined (reading 'amount')")).toBe("Cannot read properties of undefined (reading '…')");
    expect(scrub('Can’t parse “عشاء مع أحمد”')).toBe('Can’t parse “…”');
    expect(scrub('Failed at `SELECT 1`')).toBe('Failed at `…`');
  });
  it('leaves apostrophes inside words alone', () => {
    expect(scrub("Can't save, it's offline")).toBe("Can't save, it's offline");
  });
  it('removes query strings from addresses', () => {
    expect(scrub('Failed to fetch https://orpit.app/api/txns?email=a@b.co&amount=500')).toBe('Failed to fetch https://orpit.app/api/txns?…');
  });
  it('keeps stack frames’ file, line and column', () => {
    const stack = [
      'TypeError: x is null',
      '    at save (https://orpit.app/assets/index-B4x2c9.js:12:34567)',
      '    at https://orpit.app/assets/vendor-20261204.js?v=1234:1:2048',
      '    at Object.run (http://localhost:5173/src/lib/money.ts?t=1733900000000:88:15)',
      'save@capacitor://localhost/assets/index-9876.js:3:4567',
    ].join('\n');
    expect(scrub(stack)).toBe(
      [
        'TypeError: x is null',
        '    at save (https://orpit.app/assets/index-B4x2c9.js:12:34567)',
        '    at https://orpit.app/assets/vendor-20261204.js:1:2048',
        '    at Object.run (http://localhost:5173/src/lib/money.ts:88:15)',
        'save@capacitor://localhost/assets/index-9876.js:3:4567',
      ].join('\n')
    );
  });
  it('scrubs around frames on the same line', () => {
    expect(scrub('Bad amount 25000 at https://orpit.app/assets/index.js:4:1234')).toBe('Bad amount #### at https://orpit.app/assets/index.js:4:1234');
  });
  it('is empty for empty', () => {
    expect(scrub('')).toBe('');
  });
});

describe('the switch', () => {
  beforeEach(() => store.clear());

  it('is on by default and remembers off', () => {
    expect(crashReportsOn()).toBe(true);
    setCrashReports(false);
    expect(crashReportsOn()).toBe(false);
    setCrashReports(true);
    expect(crashReportsOn()).toBe(true);
  });

  it('sends nothing when off, and scrubbed text when on', () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('{}')));
    (globalThis as { fetch?: unknown }).fetch = fetch;
    (globalThis as { navigator?: unknown }).navigator ??= { userAgent: 'test' };
    setCrashReports(false);
    reportError(new Error('Lost 4500 for a@b.co'));
    expect(fetch).not.toHaveBeenCalled();
    setCrashReports(true);
    reportError(new Error('Lost 4500 for a@b.co'));
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.message).toBe('Lost #### for [email]');
  });

  it('caps a huge message before scrubbing it, so a crash never freezes the app', () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('{}')));
    (globalThis as { fetch?: unknown }).fetch = fetch;
    const t0 = Date.now();
    reportError(new Error('data:' + 'a'.repeat(200000)));
    expect(Date.now() - t0).toBeLessThan(1000);
    const body = JSON.parse((fetch.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.message.length).toBeLessThanOrEqual(500);
  });
});
