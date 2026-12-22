import { afterEach, describe, expect, it, vi } from 'vitest';
import { notYetHad } from '../lib/presets';
import { relInline } from '../lib/format';
import { __setLangForTest, t, tData } from '../i18n';
import { AR, AR_DATA } from '../i18n/ar';

afterEach(() => {
  __setLangForTest('en');
  vi.useRealTimers();
});

describe('suggestions', () => {
  const ideas = [{ name: 'Read' }, { name: 'Meditate' }];
  it('leaves out what someone already has, whatever the capitals', () => {
    expect(notYetHad(ideas, [{ name: ' read ' }])).toEqual([{ name: 'Meditate' }]);
    expect(notYetHad(ideas, [])).toEqual(ideas);
  });
  it('knows a starter habit by its Arabic name too', () => {
    __setLangForTest('ar', AR, AR_DATA);
    // The suggestion is named by t, a starter habit shown by tData.
    expect(t('Read')).not.toBe('Read');
    expect(tData('Read')).toBe(t('Read'));
    expect(notYetHad([{ name: t('Read') }], [{ name: 'Read' }])).toEqual([]);
  });
});

describe('a day inside a sentence', () => {
  it('lower-cases today and yesterday, never a weekday', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 12));
    expect(relInline(new Date(2026, 11, 22, 9).getTime())).toBe('today');
    expect(relInline(new Date(2026, 11, 21, 9).getTime())).toBe('yesterday');
    expect(relInline(new Date(2026, 11, 20, 9).getTime())).toBe('Sunday');
  });
});
