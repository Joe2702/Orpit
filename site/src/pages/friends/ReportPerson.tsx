import React, { useState } from 'react';
import { REPORT_REASONS } from '@core/lib/partner';
import { firstName } from '@core/lib/friends';
import { putLive } from '@core/lib/live';
import { api } from '../../api';
import { t } from '../../i18n';
import { Dialog, Field, FormFoot } from '../../ui/kit';
import { useAct } from './data';

/**
 * Reporting a friend, or a partner who has left. It always ends the
 * connection, and says so before the button rather than asking afterwards.
 */
export function ReportPerson({ who, onClose, onDone }: { who: { id: string; name: string }; onClose: () => void; onDone: () => void }) {
  const act = useAct();
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    if (!reason || busy) return;
    setBusy(true);
    const r = await act(() => api.reportFriend(who.id, { reason, detail: detail.trim() || undefined }), t('Report sent. You’re no longer connected.'));
    setBusy(false);
    if (!r) return;
    putLive('friends', r);
    onClose();
    onDone();
  };
  return (
    <Dialog title={t('Report {v}', { v: firstName(who.name) })} onClose={onClose} onSubmit={() => void send()} unsaved={!!detail.trim()} footer={<FormFoot onCancel={onClose} saveLabel={t('Send report')} busy={busy || !reason} />}>
      <p className="muted" style={{ marginTop: 0 }}>{t('This goes to Orpit for review, along with what they wrote to you. You stop being connected straight away, and they can’t find you or ask again.')}</p>
      <div className="form-grid">
        <Field label={t('What happened?')} full>
          <select className="select" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="" disabled>{t('Pick one')}</option>
            {REPORT_REASONS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
          </select>
        </Field>
        <Field label={t('Anything else? (optional)')} full>
          <textarea className="textarea" rows={4} maxLength={2000} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={t('What you\'d like us to know')} />
        </Field>
      </div>
    </Dialog>
  );
}
