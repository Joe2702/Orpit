import React, { useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { t, tk } from '../i18n';
import { Pressable } from '../ui';

const KINDS: [string, string][] = [
  ['suggestion', tk('Suggestion')],
  ['bug', tk('Bug')],
  ['complaint', tk('Complaint')],
  ['other', tk('Other')],
];

export function FeedbackSheet() {
  const { closeSheet, showToast, haptic } = useStore();
  const [kind, setKind] = useState('suggestion');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useUnsaved([message]);
  const canSend = !!message.trim() && !busy;

  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    haptic();
    try {
      await api.sendFeedback(kind, message.trim());
      showToast(t('Thanks, it’s sent'));
      closeSheet();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not send'));
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>{t('Send feedback')}</div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 20, lineHeight: 1.5 }}>
        {t('Ideas, bugs, or anything on your mind. It goes straight to the person who builds Orpit.')}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Type')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
        {KINDS.map(([val, label]) => {
          const active = kind === val;
          return (
            <Pressable
              key={val}
              onClick={() => setKind(val)}
              style={{
                padding: '8px 16px',
                borderRadius: 'calc(var(--r-sm) * var(--sq))',
                fontSize: 'var(--t-sub)',
                fontWeight: 600,
                cursor: 'pointer',
                border: `1.5px solid ${active ? 'var(--indigo)' : 'var(--border)'}`,
                background: active ? 'color-mix(in srgb,var(--indigo) 14%,transparent)' : 'var(--surface)',
                color: active ? 'var(--indigo)' : 'var(--text2)',
              }}
            >
              {t(label)}
            </Pressable>
          );
        })}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Message')}</div>
      <textarea
        value={message}
        onChange={(e) => setMessage(e.target.value)}
        placeholder={t('Tell us what\'s on your mind…')}
        rows={5}
        style={{ width: '100%', borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '12px 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', resize: 'none', marginBottom: 24, lineHeight: 1.5 }}
      />

      <Pressable block
        onClick={send}
        className="press"
        style={{ background: canSend ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: canSend ? 'pointer' : 'default' }}
      >
        {busy ? t('Sending…') : t('Send feedback')}
      </Pressable>
    </div>
  );
}
