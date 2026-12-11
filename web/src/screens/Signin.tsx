import React, { useState } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable } from '../ui';
import { GoogleButton } from '../GoogleButton';
import { t } from '../i18n';

export function Signin() {
  const { go, authMode, setAuthMode, login, signup } = useStore();
  const signUp = authMode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setError('');
    setBusy(true);
    try {
      if (signUp) await signup(email.trim(), password, name.trim());
      else await login(email.trim(), password);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Something went wrong'));
    } finally {
      setBusy(false);
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    height: 52,
    borderRadius: 'calc(var(--r-md) * var(--sq))',
    border: '1px solid var(--border)',
    background: 'var(--surface)',
    padding: '0 16px',
    fontSize: 'var(--t-sub)',
    color: 'var(--text)',
    outline: 'none',
  };
  const labelStyle: React.CSSProperties = {
    fontSize: 'var(--t-foot)',
    fontWeight: 600,
    color: 'var(--text2)',
    marginBottom: 8,
  };

  return (
    <div style={{ minHeight: '100%', display: 'flex', flexDirection: 'column', padding: '8px 28px 36px', animation: 'fadeUp .4s ease' }}>
      <BackButton onClick={() => go('welcome')} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '24px 0' }}>
        <div style={{ fontSize: 'var(--t-title1)', fontWeight: 700, letterSpacing: '-.025em', color: 'var(--text)' }}>
          {signUp ? t('Create your account') : t('Welcome back')}
        </div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.5 }}>
          {signUp ? t('Start tracking in seconds.') : t('Sign in to pick up where you left off.')}
        </div>

        {signUp && (
          <div style={{ marginTop: 32 }}>
            <div style={labelStyle}>{t('Name')}</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('Your name')}
              style={inputStyle}
            />
          </div>
        )}

        {/* No date of birth: it existed only to unlock stranger matching,
            which is switched off (lib/flags.ts), and the server never required
            it. The partner screen still asks for it, should that come back. */}
        <div style={{ marginTop: signUp ? 16 : 32 }}>
          <div style={labelStyle}>{t('Email')}</div>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('you@example.com')}
            style={inputStyle}
          />
        </div>

        <div style={{ marginTop: 16 }}>
          <div style={labelStyle}>{t('Password')}</div>
          <div style={{ position: 'relative' }}>
            <input
              type={showPw ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              placeholder={signUp ? t('At least 8 characters') : t('Your password')}
              style={{ ...inputStyle, paddingInlineEnd: 48 }}
            />
            <Pressable
              onClick={() => setShowPw((s) => !s)}
              style={{ position: 'absolute', insetInlineEnd: 6, top: 0, height: 52, width: 42, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              aria-label={showPw ? t('Hide password') : t('Show password')}
            >
              {showPw ? (
                <svg width="22" height="22" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                  <path d="M3 3l16 16M9.5 5.2A6.8 6.8 0 0 1 11 5c5 0 8 6 8 6a13 13 0 0 1-2.2 2.8M6.2 6.2A13 13 0 0 0 3 11s3 6 8 6a6.8 6.8 0 0 0 3.3-.8M9.5 9.5a2.2 2.2 0 0 0 3 3" />
                </svg>
              ) : (
                <svg width="22" height="22" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                  <path d="M3 11s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6Z" />
                  <circle cx="11" cy="11" r="2.4" />
                </svg>
              )}
            </Pressable>
          </div>
        </div>

        {error && (
          <div style={{ marginTop: 16, fontSize: 'var(--t-foot)', fontWeight: 500, color: 'var(--danger)' }}>{error}</div>
        )}

        <Pressable
          onClick={busy ? undefined : submit}
          className="press"
          style={{
            background: 'var(--indigo)',
            color: 'var(--on-accent)',
            height: 54,
            borderRadius: 'calc(var(--r-md) * var(--sq))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 'var(--t-sub)',
            fontWeight: 600,
            cursor: busy ? 'default' : 'pointer',
            marginTop: 16,
            opacity: busy ? 0.7 : 1,
            boxShadow: '0 8px 20px -10px rgba(40,36,28,.26)',
          }}
        >
          {busy ? t('Please wait…') : signUp ? t('Create account') : t('Continue')}
        </Pressable>

        {!signUp && (
          <Pressable
            onClick={() => go('forgot')}
            style={{ textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)', padding: '16px 8px 0', cursor: 'pointer' }}
          >
            {t('Forgot password?')}
          </Pressable>
        )}

        <GoogleButton />
      </div>
      <Pressable
        onClick={() => {
          setAuthMode(signUp ? 'signin' : 'signup');
          setError('');
        }}
        style={{ textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)', padding: 8, cursor: 'pointer' }}
      >
        {signUp ? t('Already have an account? Sign in') : t('New here? Create an account')}
      </Pressable>
    </div>
  );
}
