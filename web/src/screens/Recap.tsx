import { useState } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable } from '../ui';
import { MonthStep } from './Reflections';
import { Glyph } from '../lib/appIcons';
import { defaultRecapMonth } from '../lib/recap';
import { inkHex } from '../lib/pages';
import { dayKey } from '../lib/format';
import { date, t } from '../i18n';

// Under the monthly recap's story (RecapStory.tsx), which You opens straight
// into: which month to play, and playing it again.

export function Recap() {
  const { state, back, haptic, openRecap } = useStore();
  const [now] = useState(() => Date.now());
  const [ym, setYm] = useState(() => defaultRecapMonth(now));

  const began = dayKey(state!.profile.createdAt || now);
  const max = new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  // Back to when the account began, and no further than the year the phone has.
  const min = Math.max(Number(began.slice(0, 4)) * 12 + Number(began.slice(5, 7)) - 1, max - 12);

  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{t('Monthly recap')}</div>
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 2px 16px' }}>{t('Your month as a story, with a picture to share at the end.')}</div>

      <MonthStep year={ym.year} month={ym.month} min={min} max={max} onChange={(year, month) => setYm({ year, month })} />

      <Pressable
        onClick={() => {
          haptic();
          openRecap(ym.year, ym.month);
        }}
        className="press96"
        style={{
          position: 'relative', width: '100%', maxWidth: 320, marginInline: 'auto', aspectRatio: '4 / 5', borderRadius: 'calc(var(--r-xl) * var(--sq))', overflow: 'hidden', cursor: 'pointer',
          background: `linear-gradient(160deg, ${inkHex('indigo')}, color-mix(in srgb, ${inkHex('purple')} 72%, #07070f))`, color: '#fff',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 24, textAlign: 'center', padding: 24, boxShadow: '0 16px 40px -16px rgba(0,0,0,.55)', marginBottom: 24,
        }}
      >
        <span aria-hidden style={{ position: 'absolute', left: '50%', top: '50%', width: 380, height: 380, margin: -190, borderRadius: '50%', border: '2px solid rgba(255,255,255,.16)', animation: 'storyOrbit 26s linear infinite' }}>
          <span style={{ position: 'absolute', left: 48, top: 48, width: 18, height: 18, borderRadius: '50%', background: '#ffd27a' }} />
        </span>
        <span className="display" style={{ position: 'relative', fontSize: 'var(--t-large)', lineHeight: 1.1 }}>{date(new Date(ym.year, ym.month, 15), { month: 'long', year: 'numeric' })}</span>
        <span style={{ position: 'relative', minHeight: 48, padding: '0 20px', borderRadius: 'var(--r-pill)', background: '#fff', color: '#1f2024', display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-headline)', fontWeight: 600 }}>
          <Glyph name="play" size={18} color="#1f2024" />
          {t('Watch your month')}
        </span>
      </Pressable>

      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', lineHeight: 1.5, margin: '0 4px' }}>
        {t('The step comparison is an estimate: your average day against the phones of 717,000 people in 111 countries (Althoff et al., Nature, 2017), taking steps to spread on a log-normal curve around that study’s average of 4,961 a day.')}
      </div>
    </div>
  );
}
