import React, { useState } from 'react';
import { useStore } from './store';
import { Pressable } from './ui';
import { EyeIcon } from './EyeIcon';
import { t } from './i18n';

/** The server's own rule. */
const MIN = 8;

/**
 * Asks for a password: the current one before something that can't be undone,
 * or the current and a new one to change it. Masked, where `window.prompt`
 * shows what's typed to anyone looking and draws a raw system box. What went
 * wrong is said here and the dialog stays, so one slip isn't starting again.
 */
export function PasswordDialog() {
  const { passwordState, closePassword } = useStore();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!passwordState) return null;
  const { ask, danger, title, message, confirmLabel, submit } = passwordState;
  const wantsCurrent = ask !== 'new';
  const wantsNew = ask !== 'current';
  const full = (!wantsCurrent || !!current) && (!wantsNew || !!next);

  const run = async () => {
    if (!full || busy) return;
    if (wantsNew && next.length < MIN) {
      setError(t('New password must be at least {n} characters', { n: MIN }));
      return;
    }
    setError('');
    setBusy(true);
    try {
      await submit({ current, next });
      closePassword(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Something went wrong'));
      setBusy(false);
    }
  };

  const field = (label: string, value: string, set: (v: string) => void, auto: string, first: boolean, placeholder?: string) => (
    <label style={{ display: 'block', marginTop: 16 }}>
      <span style={{ display: 'block', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{label}</span>
      <input
        type={show ? 'text' : 'password'}
        autoFocus={first}
        autoComplete={auto}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => {
          set(e.target.value);
          setError('');
        }}
        onKeyDown={(e) => e.key === 'Enter' && run()}
        placeholder={placeholder}
        style={{ width: '100%', height: 50, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none' }}
      />
    </label>
  );

  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 99, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
      <div onClick={() => !busy && closePassword(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(8,9,14,.38)', animation: 'fadeIn .2s ease', backdropFilter: 'blur(4px)', WebkitBackdropFilter: 'blur(4px)' }} />
      <div role="dialog" aria-modal="true" aria-label={title} className="glass-strong" data-lens="dialog" style={{ position: 'relative', borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: '24px 24px 20px', width: '100%', maxWidth: 320, animation: 'fadeUp .25s ease' }}>
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)', letterSpacing: '-.01em', textAlign: 'center' }}>{title}</div>
        {message && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.5, textAlign: 'center' }}>{message}</div>}
        {wantsCurrent && field(wantsNew ? t('Current password') : t('Your password'), current, setCurrent, 'current-password', true)}
        {wantsNew && field(t('New password'), next, setNext, 'new-password', !wantsCurrent, t('At least 8 characters'))}
        <Pressable
          onClick={() => setShow((v) => !v)}
          aria-pressed={show}
          className="hit"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 12, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer' }}
        >
          <EyeIcon off={show} size={20} />
          {show ? t('Hide password') : t('Show password')}
        </Pressable>
        {error && (
          <div role="alert" style={{ marginTop: 12, fontSize: 'var(--t-foot)', fontWeight: 500, color: 'var(--danger)', lineHeight: 1.5 }}>
            {error}
          </div>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <Pressable onClick={() => !busy && closePassword(false)} className="press" style={{ flex: 1, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer' }}>
            {t('Cancel')}
          </Pressable>
          <Pressable
            onClick={run}
            aria-disabled={!full || busy}
            className="press"
            style={{ flex: 1, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', background: danger ? 'var(--danger)' : 'var(--indigo)', opacity: full && !busy ? 1 : 0.45, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: danger ? '#fff' : 'var(--on-accent)', cursor: full && !busy ? 'pointer' : 'default' }}
          >
            {busy ? t('Please wait…') : confirmLabel || t('Confirm')}
          </Pressable>
        </div>
      </div>
    </div>
  );
}
