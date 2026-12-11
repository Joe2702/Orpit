import { describe, it, expect, afterEach } from 'vitest';
import { __setLangForTest } from '../i18n';
import { money, money0, moneyShort, moneySign, signMoney } from '../lib/format';
import { numberRuns } from '../Motion';

// ج.م beside both kinds of digits (audit TRU-12). The symbol follows the
// figure after a no-break space, and a sign stays on the figure's own side:
// with Western digits a left-to-right mark goes before it, as the phone's own
// formatter writes "-1,250" in Arabic, or the sign would land past the digits
// ("ج.م 1,250−"); with Arabic-Indic digits the sign reads first, on their right,
// with no mark needed.

const LRM = '‎';
const NBSP = ' ';

afterEach(() => __setLangForTest('en'));

describe('money signs and the ج.م suffix', () => {
  it('leaves English alone', () => {
    __setLangForTest('en');
    expect(moneySign('−')).toBe('−');
    expect(signMoney(-5)).toBe('−E£5');
    expect(signMoney(1250)).toBe('+E£1,250');
    expect(moneyShort(-289000)).toBe('−E£289k');
  });

  it('keeps a sign on Western digits with a left-to-right mark', () => {
    __setLangForTest('ar', {}, {}, 'latn');
    expect(money(1250)).toBe(`1,250${NBSP}ج.م`);
    expect(signMoney(-1250)).toBe(`${LRM}−1,250${NBSP}ج.م`);
    expect(signMoney(40)).toBe(`${LRM}+40${NBSP}ج.م`);
    expect(moneySign('−') + money0(351.4)).toBe(`${LRM}−351${NBSP}ج.م`);
    expect(moneyShort(-12400).startsWith(`${LRM}−`)).toBe(true);
    // No sign, no mark.
    expect(moneySign('')).toBe('');
  });

  it('writes Arabic-Indic digits with no mark, the symbol a space after', () => {
    __setLangForTest('ar', {}, {}, 'arab');
    expect(money(1250)).toBe(`١٬٢٥٠${NBSP}ج.م`);
    expect(signMoney(-1250)).toBe(`−١٬٢٥٠${NBSP}ج.م`);
    expect(moneySign('+')).toBe('+');
  });

  // The story's rolling figures put each number run in an LTR box of its own;
  // a marked sign has to be inside that box, or it lands past the digits again.
  it('keeps a marked sign in the rolling number box', () => {
    expect(numberRuns(`${LRM}−1,250${NBSP}ج.م`)).toEqual([
      { num: true, s: `${LRM}−1,250` },
      { num: false, s: `${NBSP}ج.م` },
    ]);
    // An unmarked sign (English, or Arabic-Indic digits) stays outside, as before.
    expect(numberRuns('−١٬٢٥٠ ج.م')[0]).toEqual({ num: false, s: '−' });
    expect(numberRuns('−E£1,250')[0]).toEqual({ num: false, s: '−E£' });
  });
});
