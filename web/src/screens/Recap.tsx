import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable, Segmented, Skeleton } from '../ui';
import { MonthStep } from './Reflections';
import { buildRecap, defaultRecapMonth } from '../lib/recap';
import { CARD_H, CARD_W, drawRecapCard } from '../lib/recapCard';
import { shareRecap, type ShareTarget } from '../lib/recapShare';
import { track } from '../lib/usage';
import { dayKey } from '../lib/format';
import { getLang, t, type Lang } from '../i18n';

// The monthly recap: the month on one card, in English or Arabic, to share.
// What's on it is worked out in lib/recap.ts and drawn in lib/recapCard.ts;
// this screen shows the card as it will be sent and the ways to send it.

const pad = (n: number) => String(n).padStart(2, '0');

/** Each app's button: its own colour behind a plain mark. */
const TARGETS: { id: ShareTarget; label: () => string; bg: string; fg: string; mark: React.ReactNode }[] = [
  {
    id: 'instagram',
    label: () => t('Instagram Story'),
    bg: 'linear-gradient(45deg,#f9a13a,#e1306c 55%,#8a3ab9)',
    fg: '#fff',
    mark: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="4.5" />
        <circle cx="12" cy="12" r="3.8" />
        <circle cx="16.8" cy="7.2" r=".6" fill="currentColor" />
      </>
    ),
  },
  {
    id: 'snapchat',
    label: () => t('Snapchat'),
    bg: '#fffc00',
    fg: '#111',
    mark: <path d="M12 4c2.8 0 4.6 2 4.6 4.8v2.1l1.6-.5.5 1.2-1.9.9c.5 1.6 1.7 2.8 3.2 3.3l-.3 1c-1 .2-1.8.4-2.1 1.2-.9-.2-1.9-.1-2.9.6-.9.6-1.7.9-2.7.9s-1.8-.3-2.7-.9c-1-.7-2-.8-2.9-.6-.3-.8-1.1-1-2.1-1.2l-.3-1c1.5-.5 2.7-1.7 3.2-3.3l-1.9-.9.5-1.2 1.6.5V8.8C7.4 6 9.2 4 12 4z" />,
  },
  {
    id: 'facebook',
    label: () => t('Facebook'),
    bg: '#1877f2',
    fg: '#fff',
    mark: <path d="M13.5 20v-6.5h2.3l.4-2.8h-2.7V9c0-.8.3-1.4 1.4-1.4h1.4V5.2c-.3 0-1.1-.1-2.1-.1-2.1 0-3.4 1.2-3.4 3.5v2.1H8.5v2.8h2.3V20" />,
  },
  {
    id: 'whatsapp',
    label: () => t('WhatsApp'),
    bg: '#25d366',
    fg: '#fff',
    mark: (
      <>
        <path d="M4.5 19.5l1.2-3.6a7.8 7.8 0 1 1 3 2.8z" />
        <path d="M9.4 8.6c.2-.4.5-.5.8-.5h.4l1 2.1-.6.9c.4.9 1.1 1.6 2 2l.9-.6 2.1 1v.4c0 .3-.2.7-.5.8-.6.3-1.3.4-2.1.1a6.6 6.6 0 0 1-3.8-3.9c-.3-.8-.2-1.6.2-2.2z" />
      </>
    ),
  },
  {
    id: 'more',
    label: () => t('More'),
    bg: 'var(--surface)',
    fg: 'var(--text)',
    mark: <path d="M12 15V4.5M8 8.5l4-4 4 4M7 11H5.5v8.5h13V11H17" />,
  },
];

export function Recap() {
  const { state, back, haptic, showToast } = useStore();
  const s = state!;
  // Fixed while the screen is open, so the card is drawn once per change, not per render.
  const [now] = useState(() => Date.now());
  const [ym, setYm] = useState(() => defaultRecapMonth(now));
  const [lang, setLang] = useState<Lang>(getLang());
  const [png, setPng] = useState<string | null>(null);
  const [busy, setBusy] = useState<ShareTarget | null>(null);

  const began = dayKey(s.profile.createdAt || now);
  const max = new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  // Back to when the account began, and no further than the year the phone has.
  const min = Math.max(Number(began.slice(0, 4)) * 12 + Number(began.slice(5, 7)) - 1, max - 12);
  const recap = useMemo(() => buildRecap(s, ym.year, ym.month, now), [s, ym, now]);

  useEffect(() => {
    let alive = true;
    setPng(null);
    drawRecapCard(recap, lang)
      .then((url) => alive && setPng(url))
      .catch(() => alive && showToast(t('Couldn’t draw the card. Try again.')));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recap, lang]);

  const send = async (target: ShareTarget) => {
    if (!png || busy) return;
    haptic();
    setBusy(target);
    try {
      const r = await shareRecap(target, png, `Orpit recap ${ym.year}-${pad(ym.month + 1)} ${lang}.png`);
      if (r !== 'cancelled') track('recap_share');
      if (r === 'saved') showToast(t('Saved the card'));
    } catch {
      showToast(t('Couldn’t open the share sheet. Try again.'));
    } finally {
      setBusy(null);
    }
  };

  // What the card says, for VoiceOver.
  const alt = [
    recap.steps && t('{n} steps', { n: recap.steps.total }),
    recap.money && t('Spent this month'),
    recap.habits.length ? t('Habits done') : null,
    recap.note && t('Longest note'),
    t('Get better tomorrow'),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{t('Monthly recap')}</div>
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 2px 16px' }}>{t('Your month on one card, ready for a story or a chat.')}</div>

      <MonthStep year={ym.year} month={ym.month} min={min} max={max} onChange={(year, month) => setYm({ year, month })} />
      <Segmented
        label={t('Card language')}
        value={lang}
        onChange={(v) => setLang(v)}
        options={[
          { value: 'en', label: 'English' },
          { value: 'ar', label: 'العربية' },
        ]}
        style={{ marginBottom: 16 }}
      />

      <div style={{ width: '100%', maxWidth: 360, marginInline: 'auto', aspectRatio: `${CARD_W} / ${CARD_H}`, borderRadius: 'calc(var(--r-lg) * var(--sq))', overflow: 'hidden', boxShadow: '0 16px 40px -16px rgba(0,0,0,.55)', background: '#141447', marginBottom: 24 }}>
        {png ? <img src={png} alt={alt} style={{ width: '100%', height: '100%', display: 'block' }} /> : <Skeleton w="100%" h={640} r="0" />}
      </div>

      <div role="group" aria-label={t('Share to')} style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8, marginBottom: 24 }}>
        {TARGETS.map((x) => (
          <Pressable key={x.id} onClick={() => void send(x.id)} aria-disabled={!png || undefined} aria-busy={busy === x.id} className="press92" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: png ? 'pointer' : 'default', opacity: png ? (busy && busy !== x.id ? 0.5 : 1) : 0.4 }}>
            <span style={{ width: 52, height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', background: x.bg, color: x.fg, display: 'flex', alignItems: 'center', justifyContent: 'center', border: x.id === 'more' ? 'var(--card-line) solid var(--border)' : 'none', boxShadow: 'var(--shadow)' }}>
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                {x.mark}
              </svg>
            </span>
            <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)', textAlign: 'center', lineHeight: 1.2 }}>{x.label()}</span>
          </Pressable>
        ))}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', lineHeight: 1.5, margin: '0 4px' }}>
        {t('The step comparison is an estimate: your average day against the phones of 717,000 people in 111 countries (Althoff et al., Nature, 2017), taking steps to spread on a log-normal curve around that study’s average of 4,961 a day.')}
      </div>
    </div>
  );
}
