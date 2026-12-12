import React from 'react';
import { OrbitMark } from './OrbitMark';
import { reportError } from './lib/crash';
import { isStaleFileError, loadNewVersion } from './lib/freshVersion';
import { t } from './i18n';
import { Pressable } from './ui';

interface State {
  err: Error | null;
  reloading?: boolean;
}

/**
 * Catches render crashes so a bug shows a recoverable screen instead of a blank
 * white page, and reports it so the owner sees it.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { err: null };

  static getDerivedStateFromError(err: Error): State {
    return { err };
  }

  componentDidCatch(err: Error) {
    // A file from an older version: load the new one (once) instead.
    if (isStaleFileError(err) && loadNewVersion()) return this.setState({ reloading: true });
    reportError(err);
  }

  render() {
    if (!this.state.err) return this.props.children;
    if (this.state.reloading) return null;
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: 32,
          // The launch and lock screens' near-black, not a colour of its own.
          background: '#0c0c0f',
          color: '#f0f0f3',
          fontFamily: "'Geist Variable', 'Geist', system-ui, sans-serif",
        }}
      >
        <OrbitMark size={56} style={{ marginBottom: 16 }} />
        <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, marginBottom: 8 }}>{t('Something went wrong')}</div>
        <div style={{ fontSize: 'var(--t-sub)', lineHeight: 1.55, opacity: 0.9, maxWidth: 300, marginBottom: 24 }}>
          {t('The error has been reported. Reloading usually fixes it, and your data is safe on the server.')}
        </div>
        <Pressable
          onClick={() => window.location.reload()}
          style={{ background: '#f0f0f3', color: '#0c0c0f', height: 50, padding: '0 32px', borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer' }}
        >
          {t('Reload Orpit')}
        </Pressable>
      </div>
    );
  }
}
