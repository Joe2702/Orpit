import React, { useState } from 'react';
import { useStore } from './store';
import { healthHub, healthPrefs, healthSupported } from './lib/health';
import { setPhoneSleep, usePhoneSleep } from './lib/phoneSleep';
import { Card, Pressable } from './ui';
import { t } from './i18n';

const btn: React.CSSProperties = { flex: 1, minWidth: 0, height: 44, padding: '0 12px', borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' };
const CONNECT_KEY = 'orbit_sleep_connect';
/** Offered until it's connected or turned down: nights that log themselves. */
export function ConnectHealth() {
  const { open, showToast, haptic } = useStore();
  const phone = usePhoneSleep();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(CONNECT_KEY) === 'no';
    } catch {
      return false;
    }
  });
  if (hidden || !healthSupported() || healthPrefs().on || phone.on) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(CONNECT_KEY, 'no');
    } catch {
      /* asked again next time */
    }
  };
  const letPhone = async () => {
    haptic();
    showToast((await setPhoneSleep(true)) ? t('On. Keep your phone near the bed tonight.') : t('Allow Physical activity for Orpit in your phone’s settings first'));
  };
  return (
    <Card style={{ padding: 16, marginBottom: 12, textAlign: 'start' }}>
      <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{t('Let your nights log themselves')}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.45, marginTop: 4 }}>{t('Connect {app}, and sleep from your watch or sleep app comes in by itself.', { app: healthHub() })}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <Pressable onClick={() => open('health')} className="press99" style={{ ...btn, background: 'var(--area-sleep)', color: 'var(--on-accent)' }}>{t('Connect')}</Pressable>
        <Pressable onClick={dismiss} className="press99" style={{ ...btn, background: 'color-mix(in srgb, var(--area-sleep) 13%, var(--surface))', color: 'color-mix(in srgb, var(--area-sleep) 80%, var(--text))' }}>{t('Not now')}</Pressable>
      </div>
      {phone.available && (
        <Pressable block onClick={() => void letPhone()} className="press99" style={{ minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'color-mix(in srgb, var(--area-sleep) 80%, var(--text))', marginTop: 4, marginBottom: -8, cursor: 'pointer' }}>
          {t('No watch? Let this phone notice')}
        </Pressable>
      )}
    </Card>
  );
}
