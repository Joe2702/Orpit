import React, { useState } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable } from '../ui';
import { GoogleButton } from '../GoogleButton';
import { AppleButton } from '../AppleButton';
import { appleAvailable, providerOrder } from '../lib/appleAuth';
import { googleAvailable } from '../lib/googleAuth';
import { t } from '../i18n';

// One tap first (audit TRU-01): the phone's own sign-in leads (Apple on an
// iPhone, Google on Android), then the other, then email behind its own
// button. A provider that isn't set up isn't shown; with none, email is the
// page. Passkeys would go at the top of this list (they need the platform
// credential APIs through a plugin); not built yet.
export function Signin() {
  const { go, back, authMode, setAuthMode, login, signup, guest } = useStore();
  const signUp = authMode === 'signup';
  const offered = providerOrder().filter((p) => (p === 'apple' ? appleAvailable() : googleAvailable()));
  const [emailOpen, setEmailOpen] = useState(offered.length === 0);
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
    <div style={{ flex: 1, minHeight: '100%', display: 'flex', flexDirection: 'column', padding: '8px 28px 36px', animation: 'fadeUp .4s ease' }}>
      {/* From a guest's app, Back returns to where they asked; signed out, to Welcome. */}
      <BackButton onClick={() => (guest ? back() : go('welcome'))} />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: '24px 0' }}>
        {/* A large title like every screen's: the display serif, not bold sans. */}
        <h1 className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)', margin: 0 }}>
          {guest && signUp ? t('Back up and sync') : signUp ? t('Create your account') : t('Welcome back')}
        </h1>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.5 }}>
          {guest ? t('Everything on this phone comes with you.') : signUp ? t('Start tracking in seconds.') : t('Sign in to pick up where you left off.')}
        </div>

        {offered.length > 0 && (
          <div style={{ marginTop: 32, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {offered.map((p) => (p === 'apple' ? <AppleButton key={p} /> : <GoogleButton key={p} />))}
            {!emailOpen && (
              <Pressable
                onClick={() => setEmailOpen(true)}
                className="press"
                style={{ alignSelf: 'center', width: '100%', maxWidth: 300, height: 48, borderRadius: 'var(--r-pill)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' }}
              >
                {t('Continue with email')}
              </Pressable>
            )}
          </div>
        )}

        {emailOpen && offered.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 24, color: 'var(--text2)', fontSize: 'var(--t-foot)' }}>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            {t('or')}
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>
        )}

        {emailOpen && (
          <>
            {signUp && (
              <div style={{ marginTop: offered.length ? 16 : 32 }}>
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
            <div style={{ marginTop: signUp || offered.length ? 16 : 32 }}>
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
          </>
        )}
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
