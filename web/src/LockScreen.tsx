import React, { useEffect, useRef } from 'react';
import { OrbitMark } from './OrbitMark';
import { Wordmark } from './Wordmark';
import { unlockToOpen } from './lib/appLock';
import { isIOS } from './lib/platform';
import { t } from './i18n';

/**
 * Covers the app until the phone's own unlock passes. Asks straight away when
 * it appears, and offers a button for when the prompt was dismissed.
 */
export function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const asking = useRef(false);
  const ask = async () => {
    if (asking.current) return;
    asking.current = true;
    const ok = await unlockToOpen();
    asking.current = false;
    if (ok) onUnlocked();
  };
  useEffect(() => {
    ask();
    // Asked once on appearing; after that, only when the button is pressed.
    // On an iPhone, also on coming to the front: Siri can start Orpit in the
    // background, where Face ID can't be asked, and opening it later should
    // still bring the prompt up.
    if (!isIOS()) return;
    const onVis = () => document.visibilityState === 'visible' && ask();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('Orpit is locked')}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        background: '#0c0c0f',
        color: '#f0f0f3',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        padding: '0 32px',
      }}
    >
      {/* The launch screen's lockup, so a locked Orpit still looks like Orpit. */}
      <OrbitMark size={60} />
      <Wordmark height={40} />
      <div style={{ fontSize: 'var(--t-sub)', color: 'rgba(240,240,243,.72)' }}>{t('Locked')}</div>
      <button
        onClick={ask}
        className="press"
        style={{ marginTop: 8, background: '#f0f0f3', color: '#0c0c0f', border: 'none', height: 52, padding: '0 32px', borderRadius: 'calc(var(--r-md) * var(--sq))', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer' }}
      >
        {t('Unlock')}
      </button>
    </div>
  );
}
