import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { Pressable } from '../ui';
import { dayKey } from '../lib/format';
import { reflectionOn, SUMMARY_MAX, REFLECTION_MAX } from '../lib/reflection';
import { date, t } from '../i18n';

const label = (text: string, htmlFor: string) => (
  <label htmlFor={htmlFor} style={{ display: 'block', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>
    {text}
  </label>
);
const field: React.CSSProperties = {
  width: '100%', borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)',
  padding: '16px 16px', fontSize: 'var(--t-body)', color: 'var(--text)', outline: 'none', fontFamily: 'inherit',
};

/**
 * "Get better tomorrow": a line that sums the day up and a few sentences on
 * what would make tomorrow better, either or both. One per day; saving with
 * both empty takes the day back to not written.
 */
export function ReflectSheet() {
  const { state, sheetData, closeSheet, mutateOpt, haptic } = useStore();
  const day: string = typeof sheetData?.day === 'string' ? sheetData.day : dayKey();
  const had = reflectionOn(state!, day);
  const [summary, setSummary] = useState(had?.summary ?? '');
  const [body, setBody] = useState(had?.body ?? '');
  const isToday = day === dayKey();
  const when = date(new Date(`${day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' });
  const empty = !summary.trim() && !body.trim();

  const save = () => {
    if (empty && !had) return closeSheet();
    haptic();
    const s = summary.trim().replace(/\s*\n\s*/g, ' ') || null;
    const b = body.trim() || null;
    mutateOpt(
      (st) => ({
        ...st,
        reflections: [
          ...(s || b ? [{ day, summary: s, body: b, ts: Date.now() }] : []),
          ...(st.reflections || []).filter((r) => r.day !== day),
        ].sort((x, y) => (x.day < y.day ? 1 : -1)),
      }),
      () => api.saveReflection(day, { summary: s, body: b }),
      s || b ? t('Saved. Here’s to tomorrow.') : t('Reflection removed')
    ).catch(() => {});
    closeSheet();
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 4px' }}>{t('Get better tomorrow')}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginBottom: 24 }}>{isToday ? t('Today, {date}', { date: when }) : when}</div>

      {label(t('The day in one line'), 'reflect-summary')}
      <input
        id="reflect-summary"
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        placeholder={t('e.g. Slow start, strong finish')}
        maxLength={SUMMARY_MAX}
        enterKeyHint="next"
        style={{ ...field, height: 52, padding: '0 16px', marginBottom: 20 }}
      />

      {label(t('What would make tomorrow better?'), 'reflect-body')}
      <textarea
        id="reflect-body"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={t('A few sentences: what worked, what got in the way, one thing to change.')}
        maxLength={REFLECTION_MAX}
        rows={5}
        style={{ ...field, resize: 'none', lineHeight: 1.45, marginBottom: 8 }}
      />
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', marginBottom: 24 }}>{t('Only you see this. Skipped days show in your monthly recap.')}</div>

      <Pressable block
        onClick={save}
        className="press99"
        style={{
          background: empty && !had ? 'color-mix(in srgb,var(--indigo) 40%,var(--surface))' : 'var(--indigo)', color: 'var(--on-accent)', height: 54,
          borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer',
        }}
      >
        {had ? (empty ? t('Remove it') : t('Save changes')) : t('Save')}
      </Pressable>
    </div>
  );
}
