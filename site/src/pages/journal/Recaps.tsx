import React, { useState } from 'react';
import { dayKey } from '@core/lib/format';
import { defaultRecapMonth } from '@core/lib/recap';
import { inkHex } from '@core/lib/pages';
import { useData } from '../../store';
import { date, t } from '../../i18n';
import { Icon } from '../../ui/Icon';

/** The months there's a recap for: the latest one large, the rest below it. */
export function Recaps({ play }: { play: (year: number, month: number) => void }) {
  const s = useData();
  const [now] = useState(() => Date.now());
  const main = defaultRecapMonth(now);
  const began = dayKey(s.profile.createdAt || now);
  const max = new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  // Back to when the account began, and no further than the year the account's data goes back.
  const min = Math.max(Number(began.slice(0, 4)) * 12 + Number(began.slice(5, 7)) - 1, max - 12);
  const rest: { year: number; month: number }[] = [];
  for (let m = max; m >= min; m--) if (m !== main.year * 12 + main.month) rest.push({ year: Math.floor(m / 12), month: m % 12 });
  const name = (x: { year: number; month: number }) => date(new Date(x.year, x.month, 15), { month: 'long', year: 'numeric' });

  return (
    <>
      <button
        type="button"
        className="recap-hero"
        onClick={() => play(main.year, main.month)}
        style={{ background: `linear-gradient(120deg, ${inkHex('indigo')}, color-mix(in srgb, ${inkHex('purple')} 72%, #07070f))` }}
      >
        <span aria-hidden className="recap-orbit" />
        <span className="recap-month">{name(main)}</span>
        <span style={{ maxWidth: 380 }}>{t('Your month as a story, with a picture to share at the end.')}</span>
        <span className="recap-play">
          <Icon name="play" size={16} style={{ fill: 'currentColor' }} />
          {t('Watch your month')}
        </span>
      </button>
      {rest.length > 0 && (
        <>
          <h2 className="section-title">{t('Other months')}</h2>
          <div className="recap-grid">
            {rest.map((x) => (
              <button type="button" key={`${x.year}-${x.month}`} className="card recap-tile" onClick={() => play(x.year, x.month)}>
                <span style={{ flex: 1, textAlign: 'start' }}>{name(x)}</span>
                <Icon name="play" size={16} style={{ color: 'var(--accent)' }} />
              </button>
            ))}
          </div>
        </>
      )}
      <p className="faint" style={{ fontSize: 12, marginTop: 24, maxWidth: 760 }}>
        {t('The step comparison is an estimate: your average day against the phones of 717,000 people in 111 countries (Althoff et al., Nature, 2017), taking steps to spread on a log-normal curve around that study’s average of 4,961 a day.')}
      </p>
    </>
  );
}
