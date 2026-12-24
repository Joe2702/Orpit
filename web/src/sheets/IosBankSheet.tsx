import React, { useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { importBankTexts } from '../lib/smsSync';
import { BANK_NAMES, bankHeardAt } from '../lib/bankSetup';
import { ShortcutSetup, bigButton } from './ShortcutSetup';
import { ago, listSep } from '../lib/format';
import { Pressable } from '../ui';
import { t, tData, tn } from '../i18n';

// Automatic bank payments on an iPhone. iOS lets no app read texts, so a
// ready-made automation passes the bank's ones on (lib/bankSetup.ts): add it
// with one button, switch it on with another. And any text can be pasted in
// by hand, read by the same reader as Android's inbox.

const label = (text: string) => <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>;
const field: React.CSSProperties = { width: '100%', borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '12px 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none' };

export function IosBankSheet() {
  const { state, applyState, showToast, haptic } = useStore();
  const [text, setText] = useState('');
  const [sender, setSender] = useState('');
  const [busy, setBusy] = useState(false);
  useUnsaved([text]);
  const canAdd = !!text.trim() && !busy;
  const heard = bankHeardAt();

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

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <ShortcutSetup
        account
        file="orpit-bank-payments"
        title={t('Automatic bank payments')}
        intro={t('When your bank texts you or its app sends an alert, the payment goes into Money by itself. Set it up once, in about a minute.')}
        working={heard > 0 ? t('It’s working. Last heard from your bank {when}.', { when: ago(heard) }) : null}
        switchOn={t('In the Automation list, turn on the four that say Orpit bank payments.')}
        note={t('Payments show when you next open Orpit. It listens for texts with EGP, جنيه or مبلغ in them, and for alerts from {banks}. Everything is read on your iPhone; anything that isn’t a payment is ignored.', { banks: BANK_NAMES.map((b) => tData(b)).join(listSep()) })}
        old={t('This needs iOS 27. Update in Settings → General → Software Update, then come back here. Until then, paste your bank’s messages below.')}
      />

      {label(t('Or paste a bank message'))}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder={t('Your CIB card was charged EGP 300.00 at …')}
        style={{ ...field, resize: 'none', lineHeight: 1.4, marginBottom: 12, fontFamily: 'inherit' }}
      />
      <input value={sender} onChange={(e) => setSender(e.target.value)} placeholder={t('From (your bank, e.g. CIB)')} style={{ ...field, height: 48, marginBottom: 16 }} />
      <Pressable block aria-disabled={!canAdd} onClick={add} className={canAdd ? 'press99' : undefined} style={{ ...bigButton(false), color: canAdd ? 'var(--text)' : 'var(--text3)', cursor: canAdd ? 'pointer' : 'default' }}>
        {busy ? t('Reading…') : t('Add payment')}
      </Pressable>
    </div>
  );
}
