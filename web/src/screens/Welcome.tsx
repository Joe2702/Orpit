import React, { useCallback, useState } from 'react';
import { OrbitMark } from '../OrbitMark';
import { Wordmark } from '../Wordmark';
import { useStore } from '../store';
import { getLang, langPref, setLangPref, t } from '../i18n';
import { Space } from '../Space';
import { LanguagePick } from './LanguagePick';
import { reducedMotion } from '../Motion';
import { Pressable } from '../ui';

/** Between the sentence and the buttons. */
const GAP = 48;

// The first screen anyone sees, after the language. Deliberately plain: the
// mark, the wordmark, one sentence, two buttons, on the
// same night sky as the tour. A gradient backdrop and a row
// of feature chips under a tagline is the stock layout of generated landing
// pages, and it made the app look like one.
//
// Get started needs no account (audit IA-X1): Orpit runs on the phone from the
// first tap, and asks for an account only when something needs one.
export function Welcome() {
  const { go, setAuthMode, startGuest } = useStore();
  // The planet's rim runs through the gap between the sentence and the
  // buttons, wherever that falls on this phone: a fixed height drew it across
  // the words on some.
  const [rim, setRim] = useState(170);
  const buttons = useCallback((el: HTMLDivElement | null) => el && setRim(el.offsetHeight + GAP - 10), []);
  // The first time Orpit opens, before anything else: which language.
  if (langPref() === 'auto') return <LanguagePick />;
  const signIn = () => {
    setAuthMode('signin');
    go('signin');
  };
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        padding: '0 28px',
        color: '#f0f0f3',
        background: '#06060a',
        animation: 'fadeIn .5s ease',
        overflow: 'hidden',
      }}
    >
      <Space horizonTop={`calc(100% - ${rim}px)`} animate={!reducedMotion()} />
      {/* The language is chosen before anything else is read, so it's offered
          here in the other language's own words. */}
      <div style={{ position: 'relative', display: 'flex', justifyContent: 'flex-end', paddingTop: 'max(18px, env(safe-area-inset-top))' }}>
        <Pressable
          lang={getLang() === 'ar' ? 'en' : 'ar'}
          onClick={() => setLangPref(getLang() === 'ar' ? 'en' : 'ar')}
          style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'rgba(240,240,243,.75)', padding: '8px 4px', cursor: 'pointer' }}
        >
          {getLang() === 'ar' ? 'English' : 'العربية'}
        </Pressable>
      </div>
      <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', paddingBottom: GAP }}>
        <OrbitMark size={60} style={{ marginBottom: 24 }} />
        {/* The wordmark, not the name typed: the same drawing as the launch
            screen and the store pictures, in either language. */}
        <Wordmark height={76} />
        <div style={{ fontSize: 'var(--t-body)', lineHeight: 1.5, marginTop: 16, color: 'rgba(240,240,243,.72)', maxWidth: 300 }}>
          {t('Habits, workouts, sleep and money, kept in one place.')}
        </div>
      </div>
      <div ref={buttons} style={{ position: 'relative', paddingBottom: 'max(30px, env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 4 }}>
        <Pressable
          onClick={startGuest}
          className="press"
          style={{ background: '#f0f0f3', color: '#0c0c0f', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' }}
        >
          {t('Get started')}
        </Pressable>
        <Pressable
          onClick={signIn}
          style={{ textAlign: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'rgba(240,240,243,.75)', padding: 16, cursor: 'pointer' }}
        >
          {t('I already have an account')}
        </Pressable>
      </div>
    </div>
  );
}
