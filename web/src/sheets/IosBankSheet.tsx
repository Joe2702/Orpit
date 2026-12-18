import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { importBankTexts } from '../lib/smsSync';
import { Pressable } from '../ui';
import { t, tn } from '../i18n';

// Bank texts on an iPhone. iOS lets no app read messages, so the automatic
// way is the phone's own Shortcuts: an automation that runs when a text comes
// from the bank and hands it to Orpit's "Add bank message" action
// (ios/App/App/SiriIntents.swift), with nothing to tap. It's set up once, in
// the Shortcuts app; this sheet says how. And any text can be pasted in by
// hand, read by the same reader as Android's inbox.

const label = (text: string) => <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>;
const field: React.CSSProperties = { width: '100%', borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '12px 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none' };

export function IosBankSheet() {
  const { state, applyState, showToast, haptic } = useStore();
  const [text, setText] = useState('');
  const [sender, setSender] = useState('');
  const [busy, setBusy] = useState(false);
  const canAdd = !!text.trim() && !busy;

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

  const steps = [
    t('Open Shortcuts, tap Automation, then +.'),
    t('Choose Message. Under Sender, pick your bank (for example CIB), and choose Run Immediately.'),
    t('Tap New Blank Automation, add the action Orpit › Add bank message, and set Message to Shortcut Input.'),
    t('That’s it. Each bank text is added to Money when you next open Orpit.'),
  ];

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>{t('Bank texts on iPhone')}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 20 }}>
        {t('iPhone doesn’t let any app read your messages. One Shortcuts automation hands each bank text to Orpit as it arrives, with nothing to tap.')}
      </div>
      <ol style={{ listStyle: 'none', margin: '0 0 20px', padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {steps.map((s, i) => (
          <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
            <span aria-hidden style={{ width: 24, height: 24, flex: 'none', borderRadius: '50%', background: 'var(--surface2)', color: 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</span>
            <span style={{ fontSize: 'var(--t-sub)', color: 'var(--text)', lineHeight: 1.45, paddingTop: 2 }}>{s}</span>
          </li>
        ))}
      </ol>
      <Pressable
        block
        onClick={() => {
          haptic();
          // The app's web view hands a scheme it can't load to iOS, which opens Shortcuts.
          window.location.href = 'shortcuts://';
        }}
        className="press99"
        style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'var(--indigo)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer', marginBottom: 28 }}
      >
        {t('Open Shortcuts')}
      </Pressable>

      {label(t('Or paste a bank message'))}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder={t('Your CIB card was charged EGP 300.00 at …')}
        style={{ ...field, resize: 'none', lineHeight: 1.4, marginBottom: 12, fontFamily: 'inherit' }}
      />
      <input value={sender} onChange={(e) => setSender(e.target.value)} placeholder={t('From (your bank, e.g. CIB)')} style={{ ...field, height: 48, marginBottom: 16 }} />
      <Pressable
        block
        aria-disabled={!canAdd}
        onClick={add}
        className={canAdd ? 'press99' : undefined}
        style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--surface)', color: canAdd ? 'var(--text)' : 'var(--text3)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: canAdd ? 'pointer' : 'default' }}
      >
        {busy ? t('Reading…') : t('Add payment')}
      </Pressable>
    </div>
  );
}
