import React, { useState } from 'react';
import { useStore, type PasswordOpts } from './store';
import { Pressable } from './ui';
import { EyeIcon } from './EyeIcon';
import { boxButton, GlassBox } from './QuestionBox';
import { NativeSheet } from './lib/nativeSheet';
import { t } from './i18n';

/** The server's own rule. */
const MIN = 8;

/**
 * Asks for a password: the current one before something that can't be undone,
 * or the current and a new one to change it. Masked, where `window.prompt`
 * shows what's typed to anyone looking and draws a raw system box. What went
 * wrong is said here and the dialog stays, so one slip isn't starting again.
 */
export function PasswordDialog({ native }: { native: boolean }) {
  const { passwordState, closePassword } = useStore();
  // The phone's sheet slides away with the form still in it.
  const [shown, setShown] = useState(passwordState);
  if (passwordState && passwordState !== shown) setShown(passwordState);
  const [busy, setBusy] = useState(false);
  if (native) {
    return shown ? (
      <NativeSheet on={!!passwordState} stay={busy} onPulled={() => closePassword(false)} onGone={() => setShown(null)}>
        <div style={{ padding: '8px 20px 28px' }}>
          <PasswordForm opts={shown} busy={busy} setBusy={setBusy} close={closePassword} />
        </div>
      </NativeSheet>
    ) : null;
  }
  if (!passwordState) return null;
  return (
    <GlassBox z={99} label={{ 'aria-label': passwordState.title }} onOutside={() => !busy && closePassword(false)}>
      <div style={{ padding: '0 8px 8px' }}>
        <PasswordForm opts={passwordState} busy={busy} setBusy={setBusy} close={closePassword} />
      </div>
    </GlassBox>
  );
}

function PasswordForm({ opts, busy, setBusy, close }: { opts: PasswordOpts; busy: boolean; setBusy: (v: boolean) => void; close: (v: boolean) => void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const { ask, danger, title, message, confirmLabel, submit } = opts;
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
      setBusy(false);
      close(true);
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
    <>
      <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)', letterSpacing: '-.01em', lineHeight: 1.35 }}>{title}</div>
      {message && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.5 }}>{message}</div>}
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
      <div style={{ display: 'flex', flexWrap: 'wrap-reverse', gap: 8, marginTop: 24 }}>
        <Pressable onClick={() => !busy && close(false)} className="press" style={boxButton('plain')}>
          {t('Cancel')}
        </Pressable>
        <Pressable onClick={run} aria-disabled={!full || busy} className="press" style={{ ...boxButton(danger ? 'danger' : 'main'), opacity: full && !busy ? 1 : 0.45, cursor: full && !busy ? 'pointer' : 'default' }}>
          {busy ? t('Please wait…') : confirmLabel || t('Confirm')}
        </Pressable>
      </div>
    </>
  );
}
