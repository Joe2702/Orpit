import React from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { REPORT_REASONS } from '../lib/partner';
import { putLive } from '../lib/live';
import { firstName } from '../lib/friends';
import { t } from '../i18n';
import { Pressable } from '../ui';

/**
 * Reporting a friend, or an accountability partner who has left.
 *
 * Two decisions worth naming.
 *
 * The reasons are a fixed list rather than a free-text box alone, because a
 * report that has to be read before it can be triaged is a report that waits.
 * The box is still there underneath for the detail only the reporter knows.
 *
 * Reporting always ends the connection, and the sheet says so before the
 * button rather than asking afterwards. "You said this person harassed you —
 * would you also like to stop being friends?" is a question with one sensible
 * answer, and asking it makes someone say it twice.
 */
export function PartnerReportSheet() {
  const { closeSheet, showToast, sheetData } = useStore();
  const { id = '', name = '', done } = (sheetData ?? {}) as { id?: string; name?: string; done?: () => void };
  const [reason, setReason] = React.useState<string>('');
  const [detail, setDetail] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  useUnsaved([detail]);

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      const said = { reason, detail: detail.trim() || undefined };
      putLive('friends', await api.reportFriend(id, said));
      closeSheet();
      showToast(t('Report sent. You’re no longer connected.'));
      done?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not send that'));
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: '4px 20px 28px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>
        {t('Report {v}', { v: firstName(name) })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.6, marginBottom: 20 }}>
        {t('This goes to Orpit for review, along with what they wrote to you. You stop being connected straight away, and they can’t find you or ask again.')}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('What happened?')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20 }}>
        {REPORT_REASONS.map((r) => {
          const on = reason === r.key;
          return (
            <Pressable
              key={r.key}
              onClick={() => setReason(r.key)}
              className="press99"
              style={{
                border: `1.5px solid ${on ? 'var(--danger)' : 'var(--border)'}`,
                background: on ? 'color-mix(in srgb,var(--danger) 9%,transparent)' : 'var(--bg)',
                color: on ? 'var(--danger)' : 'var(--text)',
                borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer',
              }}
            >
              {r.label}
            </Pressable>
          );
        })}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>
        {t('Anything else? (optional)')}
      </div>
      <textarea
        value={detail}
        onChange={(e) => setDetail(e.target.value.slice(0, 2000))}
        placeholder={t('What you\'d like us to know')}
        rows={4}
        style={{
          width: '100%', borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)',
          padding: '12px 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', resize: 'none',
          fontFamily: 'inherit', lineHeight: 1.45, marginBottom: 24,
        }}
      />

      <Pressable block
        onClick={reason && !busy ? send : undefined}
        className={reason ? 'press99' : undefined}
        aria-disabled={!reason}
        style={{
          height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 'var(--t-sub)', fontWeight: 700, color: '#fff', cursor: reason ? 'pointer' : 'default',
          background: reason ? 'var(--danger)' : 'color-mix(in srgb,var(--danger) 40%,var(--surface))',
        }}
      >
        {busy ? t('Sending…') : t('Send report and disconnect')}
      </Pressable>
    </div>
  );
}
