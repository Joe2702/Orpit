import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { OrbitBank, bankSetupSupported, type ReadyMade } from '../lib/bankSetup';
import { Pressable } from '../ui';
import { t } from '../i18n';

// Setting up one of Orpit's ready-made automations for Apple's Shortcuts app
// (lib/bankSetup.ts): add it with one button, switch it on with another. The
// bank payments and Apple Pay sheets are both this, each in its own words.

export const bigButton = (main: boolean): React.CSSProperties => ({
  height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: main ? 'none' : '1px solid var(--border)', background: main ? 'var(--indigo)' : 'var(--surface)', color: main ? 'var(--on-accent)' : 'var(--text)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer',
});

export function ShortcutSetup({ file, title, intro, working, switchOn, note, old, account }: {
  file: ReadyMade;
  title: string;
  intro: string;
  /** Said once something has come through it. */
  working: string | null;
  switchOn: string;
  note: string;
  /** What to do before iOS 27. */
  old: string;
  /** It only works signed in. */
  account?: boolean;
}) {
  const { showToast, haptic, guest, needAccount } = useStore();
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void bankSetupSupported().then((ok) => alive && setReady(ok));
    return () => {
      alive = false;
    };
  }, []);

  const missing = () => showToast(t('Couldn’t open Shortcuts. Is it installed?'));
  const add = async () => {
    haptic();
    if (account && guest) return void needAccount();
    const r = await OrbitBank.add({ file }).catch(() => ({ offered: false }));
    if (!r.offered) missing();
  };
  const turnOn = async () => {
    haptic();
    const r = await OrbitBank.openShortcuts().catch(() => ({ opened: false }));
    if (!r.opened) missing();
  };

  const step = (n: number, name: string, body: string, action: React.ReactNode) => (
    <li style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <span aria-hidden style={{ width: 24, height: 24, flex: 'none', borderRadius: '50%', background: 'var(--surface2)', color: 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-callout)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.4 }}>{name}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.45, margin: '4px 0 12px' }}>{body}</div>
        {action}
      </div>
    </li>
  );

  return (
    <>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>{title}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 20 }}>{intro}</div>

      {working && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', marginBottom: 20, borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'color-mix(in srgb,var(--success) 14%,transparent)', color: 'var(--text)', fontSize: 'var(--t-sub)', fontWeight: 600 }}>
          <span aria-hidden style={{ width: 8, height: 8, flex: 'none', borderRadius: '50%', background: 'var(--success)' }} />
          {working}
        </div>
      )}

      {ready && (
        <>
          <ol style={{ listStyle: 'none', margin: '0 0 20px', padding: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
            {step(1, t('Add it'), t('Tap the button, pick Shortcuts, then Add Shortcut.'), <Pressable block onClick={() => void add()} className="press99" style={bigButton(true)}>{t('Add to my iPhone')}</Pressable>)}
            {step(2, t('Switch it on'), switchOn, <Pressable block onClick={() => void turnOn()} className="press99" style={bigButton(false)}>{t('Open the list')}</Pressable>)}
          </ol>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 28 }}>{note}</div>
        </>
      )}
      {ready === false && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 28 }}>{old}</div>}
    </>
  );
}
