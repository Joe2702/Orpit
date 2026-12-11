import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { api, API_BASE } from '../api';
import { ago } from '../lib/format';
import { awaitFirstBrief, keyLast4, rememberKey, setAssistantSetUp } from '../lib/assistant';
import { date, t } from '../i18n';
import { Pressable } from '../ui';

const btn = (primary: boolean): React.CSSProperties => ({
  height: 52,
  borderRadius: 'calc(var(--r-md) * var(--sq))',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 'var(--t-sub)',
  fontWeight: 700,
  cursor: 'pointer',
  background: primary ? 'var(--indigo)' : 'var(--surface)',
  color: primary ? 'var(--on-accent)' : 'var(--text)',
  border: primary ? 'none' : '1px solid var(--border)',
  marginTop: 8,
});

/** What to hand Claude: where to send the brief, the key, and the shape. */
export function claudeSetup(key: string, base: string = API_BASE || window.location.origin): string {
  return [
    'After writing the morning brief, also deliver it to my Orpit app:',
    '',
    `POST ${base}/api/assistant/brief`,
    `Header  X-Orpit-Key: ${key}`,
    'Header  Content-Type: application/json',
    'Body    {"title": "Morning brief", "sections": [{"heading": "Today\'s post", "body": "Markdown text"}, …]}',
    '',
    'One section per heading of the brief (up to 12), each body in Markdown (up to 8000 characters).',
    'The server may take up to a minute to wake: wait 90 seconds, and retry once if it fails.',
  ].join('\n');
}

/**
 * Claude's morning brief, delivered into Orpit. A key the person makes here
 * lets their scheduled Claude task post the brief it wrote; it shows at the
 * top of Orpit's brief. The key is shown once; after that, its last four
 * characters (when it was made on this phone), when it was made and when a
 * brief last came in with it.
 *
 * No QR code or deep link: a QR needs a generator Orpit doesn't ship, and a
 * link carrying the setup would put the secret key in a URL.
 */
export function AssistantSheet() {
  const { confirm, showToast, haptic } = useStore();
  const [info, setInfo] = useState<{ exists: boolean; createdAt?: number; lastUsedAt?: number | null } | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api
      .assistantKey()
      .then((i) => {
        setInfo(i);
        setAssistantSetUp(i.exists);
      })
      .catch(() => setFailed(true));
  }, []);

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      haptic(10);
      showToast(done);
    } catch {
      showToast(t('Couldn’t copy. Press and hold the key to select it.'));
    }
  };

  const make = async () => {
    if (info?.exists && !(await confirm({ title: t('Make a new key?'), message: t('The old key stops working, so Claude will need the new one.'), confirmLabel: t('Make a new key') }))) return;
    setBusy(true);
    try {
      const r = await api.makeAssistantKey();
      setFresh(r.key);
      setInfo({ exists: true, createdAt: r.createdAt, lastUsedAt: r.lastUsedAt });
      setAssistantSetUp(true);
      rememberKey(r.key, r.createdAt);
      // App toasts when the first brief made with this key syncs in.
      awaitFirstBrief(r.createdAt || Date.now());
    } catch {
      showToast(t('Couldn’t make a key. Try again in a moment.'));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    if (!(await confirm({ title: t('Turn off Claude’s brief?'), message: t('The key stops working. Briefs already delivered stay until they’re replaced.'), confirmLabel: t('Turn off'), danger: true }))) return;
    setBusy(true);
    try {
      await api.revokeAssistantKey();
      setFresh(null);
      setInfo({ exists: false });
      setAssistantSetUp(false);
      rememberKey(null);
      awaitFirstBrief(null);
    } catch {
      showToast(t('Couldn’t turn it off. Try again in a moment.'));
    } finally {
      setBusy(false);
    }
  };

  // Only a key made on this phone, and only while it's still the account's
  // key; read on each render so a new key shows at once.
  const last4 = info?.exists ? keyLast4(info.createdAt) : null;
  const p: React.CSSProperties = { fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, margin: '0 2px 12px' };

  return (
    <div style={{ padding: '8px 20px 32px' }}>
      <div className="display" style={{ fontSize: 'var(--t-title1)', lineHeight: 1.1, color: 'var(--text)', margin: '8px 2px 12px' }}>{t('Claude’s morning brief')}</div>
      <div style={p}>{t('If Claude writes you a morning brief on a schedule, it can send it here too. It shows at the top of your morning brief in Orpit, and you can open it from You any time.')}</div>

      {failed && <div style={{ ...p, color: 'var(--danger)' }}>{t('Couldn’t reach Orpit. Check your connection and open this again.')}</div>}

      {fresh ? (
        <>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', margin: '8px 2px 8px' }}>{t('Your key')}</div>
          <div
            style={{
              fontFamily: 'var(--font-mono, ui-monospace, monospace)',
              fontSize: 'var(--t-foot)',
              lineHeight: 1.45,
              color: 'var(--text)',
              background: 'var(--bg)',
              border: '1px solid var(--border)',
              borderRadius: 'calc(var(--r-md) * var(--sq))',
              padding: '12px 16px',
              wordBreak: 'break-all',
              userSelect: 'all',
              WebkitUserSelect: 'all',
              direction: 'ltr',
              textAlign: 'left',
            }}
          >
            {fresh}
          </div>
          <div style={{ ...p, fontSize: 'var(--t-foot)', marginTop: 8 }}>{t('This is the only time Orpit shows it. Copy it into your Claude task now; if it’s lost, make a new one.')}</div>
          {/* One primary action: the whole setup, key included, ready to paste
              into the Claude task. The bare key is for someone editing a task
              that already has the rest. */}
          <Pressable block onClick={() => copy(claudeSetup(fresh), t('Copied. Paste it to Claude.'))} className="press" style={btn(true)}>
            {t('Copy setup for Claude')}
          </Pressable>
          <Pressable block onClick={() => copy(fresh, t('Key copied'))} className="press" style={btn(false)}>
            {t('Copy key only')}
          </Pressable>
        </>
      ) : info?.exists ? (
        <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '16px 16px', marginBottom: 4 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>
            {/* Word order is the translation's; the isolate marks keep the
                key's characters left to right inside Arabic. */}
            {last4 ? t('Key ending {last4}', { last4: `\u2066${last4}\u2069` }) : t('On')}
          </div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.45 }}>
            {info.createdAt ? t('Key made {date}', { date: date(info.createdAt, { month: 'short', day: 'numeric' }) }) : ''}
            {info.createdAt ? ' · ' : ''}
            {info.lastUsedAt ? t('Last used {ago}', { ago: ago(info.lastUsedAt) }) : t('Not used yet')}
          </div>
        </div>
      ) : null}

      {info && (
        <>
          {!fresh && (
            <Pressable block aria-disabled={busy} onClick={() => !busy && make()} className="press" style={{ ...btn(!info.exists), opacity: busy ? 0.6 : 1 }}>
              {info.exists ? t('Make a new key') : t('Make a key for Claude')}
            </Pressable>
          )}
          {info.exists && (
            <Pressable block onClick={() => !busy && revoke()} style={{ textAlign: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', padding: 16, marginTop: 8, cursor: 'pointer' }}>
              {t('Turn off')}
            </Pressable>
          )}
        </>
      )}

      <div style={{ ...p, fontSize: 'var(--t-foot)', color: 'var(--text3)', marginTop: 16, marginBottom: 0 }}>
        {t('The key can only add a brief. It can’t read anything in your account or change it.')}
      </div>
    </div>
  );
}
