import React, { useState } from 'react';
import { invitedHere } from '../../store';
import { waitingInvite } from '../../lib/friends';
import { platform } from '../../lib/platform';
import { Glyph } from '../../lib/appIcons';
import { t } from '../../i18n';
import { BigButton, Hello } from './parts';

/**
 * A friend's invite link opened in a phone's browser. Someone with the app
 * carries on there, already signed in; anyone else carries on here, and the
 * invite waits until they have an account.
 */
export function InviteLanding() {
  const [on, setOn] = useState(() => invitedHere && platform() === 'web' && !!waitingInvite());
  const [tried, setTried] = useState(false);
  if (!on) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label={t('You’re invited')} style={{ position: 'absolute', inset: 0, zIndex: 97, background: 'var(--app-bg)', display: 'flex', flexDirection: 'column', justifyContent: 'center', overflowX: 'hidden', overflowY: 'auto', padding: 'calc(24px + env(safe-area-inset-top)) 24px calc(24px + env(safe-area-inset-bottom))' }}>
      <Hello icon={<Glyph name="people" size={30} />} title={t('A friend invited you to Orpit')}>
        {t('Connect to compare your weeks and keep each other going. You choose what they see.')}
      </Hello>
      <div style={{ display: 'grid', gap: 8 }}>
        <BigButton
          onClick={() => {
            window.location.href = `orbit://add/${waitingInvite()}`;
            setTried(true);
          }}
        >
          {t('Open the Orpit app')}
        </BigButton>
        <BigButton kind="soft" onClick={() => setOn(false)}>{t('Continue in the browser')}</BigButton>
      </div>
      {tried && <div role="status" style={{ marginTop: 16, textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>{t('Nothing happened? The app isn’t on this phone, so continue in the browser.')}</div>}
    </div>
  );
}
