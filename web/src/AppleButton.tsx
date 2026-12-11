import React, { useState } from 'react';
import { useStore } from './store';
import { appleAvailable, appleSignIn, cancelled } from './lib/appleAuth';
import { ApiError } from './api';
import { t } from './i18n';
import { Pressable } from './ui';

/** "Sign in with Apple": the system sheet on iPhone, Apple's own page on the web. Nothing where it isn't set up. */
export function AppleButton() {
  const { appleAuth, showToast } = useStore();
  const [busy, setBusy] = useState(false);
  if (!appleAvailable()) return null;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { idToken, name } = await appleSignIn();
      await appleAuth(idToken, name);
    } catch (e) {
      // The server hasn't been given its Apple settings yet (APPLE_SIGNIN.md).
      if (e instanceof ApiError && e.status === 503) showToast(t('Sign in with Apple isn’t ready yet. Use email for now.'));
      else {
        const msg = e instanceof Error ? e.message : t('Apple sign-in failed');
        if (!cancelled(msg)) showToast(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', justifyContent: 'center' }}>
      <Pressable
        onClick={run}
        aria-busy={busy}
        className="press apple-btn"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          width: '100%',
          maxWidth: 300,
          height: 48,
          borderRadius: 'var(--r-pill)',
          fontSize: 'var(--t-sub)',
          fontWeight: 600,
          cursor: busy ? 'default' : 'pointer',
          opacity: busy ? 0.6 : 1,
        }}
      >
        <svg width="16" height="20" viewBox="0 0 16 20" aria-hidden style={{ fill: 'currentColor', marginTop: -4 }}>
          <path d="M13.2 10.6c0-2.4 2-3.6 2.1-3.6-1.1-1.7-2.9-1.9-3.5-1.9-1.5-.2-2.9.9-3.7.9-.8 0-1.9-.9-3.2-.8C3.3 5.2 1.8 6.2 1 7.7c-1.7 3-.4 7.4 1.2 9.8.8 1.2 1.8 2.5 3 2.4 1.2 0 1.7-.8 3.1-.8 1.5 0 1.9.8 3.2.8 1.3 0 2.1-1.2 2.9-2.4.9-1.4 1.3-2.7 1.3-2.8 0 0-2.5-1-2.5-4.1ZM10.8 3.4c.7-.8 1.1-1.9 1-3-1 0-2.1.7-2.8 1.5-.6.7-1.2 1.8-1 2.9 1 .1 2.1-.6 2.8-1.4Z" />
        </svg>
        {busy ? t('Signing in…') : t('Sign in with Apple')}
      </Pressable>
    </div>
  );
}
