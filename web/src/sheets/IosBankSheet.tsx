import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { importBankTexts } from '../lib/smsSync';
import { BANK_NAMES, OrbitBank, bankHeardAt, bankSetupSupported } from '../lib/bankSetup';
import { ago, listSep } from '../lib/format';
import { Pressable } from '../ui';
import { t, tData, tn } from '../i18n';

// Automatic bank payments on an iPhone. iOS lets no app read texts, so a
// ready-made automation passes the bank's ones on (lib/bankSetup.ts): add it
// with one button, switch it on with another. And any text can be pasted in
// by hand, read by the same reader as Android's inbox.

const label = (text: string) => <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>;
const field: React.CSSProperties = { width: '100%', borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '12px 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none' };
const big = (main: boolean): React.CSSProperties => ({
  height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: main ? 'none' : '1px solid var(--border)', background: main ? 'var(--indigo)' : 'var(--surface)', color: main ? 'var(--on-accent)' : 'var(--text)',
  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer',
});

export function IosBankSheet() {
  const { state, applyState, showToast, haptic, guest, needAccount } = useStore();
  const [ready, setReady] = useState<boolean | null>(null);
  const [text, setText] = useState('');
  const [sender, setSender] = useState('');
  const [busy, setBusy] = useState(false);
  const canAdd = !!text.trim() && !busy;
  const heard = bankHeardAt();

  useEffect(() => {
    let alive = true;
    void bankSetupSupported().then((ok) => alive && setReady(ok));
    return () => {
      alive = false;
    };
  }, []);

  const add = async () => {
    if (!canAdd || !state) return;
    haptic();
    setBusy(true);
    try {
      const r = await importBankTexts(state, [{ sender, body: text, ts: Date.now() }], (items) => api.importSms(items), (base) => api.fx(base));
      if (r.state) applyState(r.state);
      if (r.added) {
        showToast(tn(r.added, 'Added {n} payment', 'Added {n} payments'));
        setText('');
      } else if (r.read) showToast(t('That payment is already in Money'));
      else showToast(r.skipped[0] ? t(r.skipped[0]) : t('No payment found in that message'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not add it'));
    } finally {
      setBusy(false);
    }
  };

  const hand = async () => {
    haptic();
    // The server files bank payments into the account: without one, offer it.
    if (guest) return void needAccount();
    const r = await OrbitBank.add().catch(() => ({ offered: false }));
    if (!r.offered) showToast(t('Couldn’t open Shortcuts. Is it installed?'));
  };
  const turnOn = async () => {
    haptic();
    const r = await OrbitBank.openShortcuts().catch(() => ({ opened: false }));
    if (!r.opened) showToast(t('Couldn’t open Shortcuts. Is it installed?'));
  };

  const step = (n: number, title: string, body: string, action: React.ReactNode) => (
    <li style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <span aria-hidden style={{ width: 24, height: 24, flex: 'none', borderRadius: '50%', background: 'var(--surface2)', color: 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-callout)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.4 }}>{title}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.45, margin: '4px 0 12px' }}>{body}</div>
        {action}
      </div>
    </li>
  );

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>{t('Automatic bank payments')}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 20 }}>
        {t('When your bank texts you or its app sends an alert, the payment goes into Money by itself. Set it up once, in about a minute.')}
      </div>

      {heard > 0 && (
        <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', marginBottom: 20, borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'color-mix(in srgb,var(--success) 14%,transparent)', color: 'var(--text)', fontSize: 'var(--t-sub)', fontWeight: 600 }}>
          <span aria-hidden style={{ width: 8, height: 8, flex: 'none', borderRadius: '50%', background: 'var(--success)' }} />
          {t('It’s working. Last heard from your bank {when}.', { when: ago(heard) })}
        </div>
      )}

      {ready && (
        <>
          <ol style={{ listStyle: 'none', margin: '0 0 20px', padding: 0, display: 'flex', flexDirection: 'column', gap: 20 }}>
            {step(1, t('Add it'), t('Tap the button, pick Shortcuts, then Add Shortcut.'), <Pressable block onClick={() => void hand()} className="press99" style={big(true)}>{t('Add to my iPhone')}</Pressable>)}
            {step(2, t('Switch it on'), t('In the Automation list, turn on the four that say Orpit bank payments.'), <Pressable block onClick={() => void turnOn()} className="press99" style={big(false)}>{t('Open the list')}</Pressable>)}
          </ol>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 28 }}>
            {t('Payments show when you next open Orpit. It listens for texts with EGP, جنيه or مبلغ in them, and for alerts from {banks}. Everything is read on your iPhone; anything that isn’t a payment is ignored.', { banks: BANK_NAMES.map((b) => tData(b)).join(listSep()) })}
          </div>
        </>
      )}
      {ready === false && (
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 28 }}>
          {t('This needs iOS 27. Update in Settings → General → Software Update, then come back here. Until then, paste your bank’s messages below.')}
        </div>
      )}

      {label(t('Or paste a bank message'))}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder={t('Your CIB card was charged EGP 300.00 at …')}
        style={{ ...field, resize: 'none', lineHeight: 1.4, marginBottom: 12, fontFamily: 'inherit' }}
      />
      <input value={sender} onChange={(e) => setSender(e.target.value)} placeholder={t('From (your bank, e.g. CIB)')} style={{ ...field, height: 48, marginBottom: 16 }} />
      <Pressable block aria-disabled={!canAdd} onClick={add} className={canAdd ? 'press99' : undefined} style={{ ...big(false), color: canAdd ? 'var(--text)' : 'var(--text3)', cursor: canAdd ? 'pointer' : 'default' }}>
        {busy ? t('Reading…') : t('Add payment')}
      </Pressable>
    </div>
  );
}
