import React from 'react';
import { payHeardAt } from '../lib/applePay';
import { ago } from '../lib/format';
import { ShortcutSetup } from './ShortcutSetup';
import { t } from '../i18n';

/** Payments made with Apple Pay, into Money by themselves (lib/applePay.ts). */
export function ApplePaySheet() {
  const heard = payHeardAt();
  return (
    <div style={{ padding: '4px 20px 12px' }}>
      <ShortcutSetup
        file="orpit-apple-pay"
        title={t('Apple Pay payments')}
        intro={t('Pay with your iPhone, and the shop and the amount go into Money by themselves. Set it up once, in about a minute.')}
        working={heard > 0 ? t('It’s working. Last payment {when}.', { when: ago(heard) }) : null}
        switchOn={t('In the Automation list, turn on the one that says Orpit Apple Pay.')}
        note={t('Payments show when you next open Orpit. If your bank texts you about the same payment, it’s counted once. A payment the shop’s machine refused may show too: hold it and choose Delete.')}
        old={t('This needs iOS 27. Update in Settings → General → Software Update, then come back here.')}
      />
    </div>
  );
}
