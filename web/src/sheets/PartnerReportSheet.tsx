import React from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { REPORT_REASONS } from '../lib/partner';
import { t } from '../i18n';
import { Pressable } from '../ui';

/**
 * Reporting an accountability partner.
 *
 * Two decisions worth naming.
 *
 * The reasons are a fixed list rather than a free-text box alone, because a
 * report that has to be read before it can be triaged is a report that waits.
 * The box is still there underneath for the detail only the reporter knows.
 *
 * Reporting always ends the partnership, and the sheet says so before the
 * button rather than asking afterwards. "You said this person harassed you —
 * would you also like to stop being partners?" is a question with one sensible
 * answer, and asking it makes someone say it twice.
 */
export function PartnerReportSheet({ name, reload }: { name: string; reload: () => void }) {
  const { closeSheet, showToast } = useStore();
  const [reason, setReason] = React.useState<string>('');
  const [detail, setDetail] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  useUnsaved([detail]);

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await api.reportPartner({ reason, detail: detail.trim() || undefined });
      closeSheet();
      showToast(t('Report sent. You are no longer partners.'));
      reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not send that'));
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: '4px 20px 28px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>
        {t('Report {v}', { v: name.split(' ')[0] })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.6, marginBottom: 20 }}>
        {t('This goes to Orpit for review, along with a copy of your messages. You will stop being partners straight away and will not be matched with each other again.')}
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
        {busy ? t('Sending…') : t('Send report and end partnership')}
      </Pressable>
    </div>
  );
}
