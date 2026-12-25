import React, { useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { dayKey, hm, parseClock } from '../lib/format';
import { draftHours, draftOf, draftProblem, isMeasured, isNap, newDraft, nightBody, nightOn, sameNight, sourceName, type NightDraft } from '../lib/nights';
import { useEntryActions } from '../lib/entryActions';
import { isUnsynced } from '../lib/offline';
import { startOfDay } from '../lib/period';
import { FeelPicker } from '../FeelPicker';
import { StickySave } from '../StickySave';
import { IconTrash } from '../icons';
import type { Night } from '../types';
import { date, t } from '../i18n';
import { Pressable, Segmented } from '../ui';

/** A time of day the way a time input takes it. */
const clockValue = (h: number): string => {
  const min = Math.round(h * 60) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
};
const labelStyle: React.CSSProperties = { fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' };

/**
 * One form for a night or a nap, new or saved. Logging a night that's here
 * already (the watch had it first) opens that one, so there's nothing to type
 * twice and nothing to replace by accident.
 */
export function SleepSheet() {
  const { state, sheetData, closeSheet, mutateOpt, confirm, haptic } = useStore();
  const { remove } = useEntryActions();
  const s = state!;
  const today = dayKey();
  // The night it was opened on, and otherwise whatever is saved for the day.
  const opened = (sheetData?.night as Night | undefined) ?? null;
  const savedOn = (day: string, nap: boolean): Night | null => (nap ? null : (nightOn(s.nights, startOfDay(new Date(`${day}T12:00`).getTime())) ?? null));
  const start = (day: string, nap: boolean): { night: Night | null; draft: NightDraft } => {
    const night = savedOn(day, nap);
    return { night, draft: night ? draftOf(night) : newDraft(s, day, nap) };
  };
  const [{ night, draft }, setForm] = useState(() => (opened ? { night: opened, draft: draftOf(opened) } : start(today, sheetData?.nap === true)));
  const [touched, setTouched] = useState(false);
  const set = (patch: Partial<NightDraft>) => {
    setTouched(true);
    setForm((f) => ({ ...f, draft: { ...f.draft, ...patch } }));
  };
  // Another day, or a nap instead: what's saved there, or the usual, unless
  // they've started putting in their own.
  const move = (day: string, nap: boolean) => {
    haptic(8);
    if (opened || touched) return setForm((f) => ({ night: opened ?? savedOn(day, nap), draft: { ...f.draft, day, nap } }));
    setForm(start(day, nap));
  };
  useUnsaved([touched, draft.note, draft.feel, touched ? draft.bedH : 0, touched ? draft.wakeH : 0, opened ? draft.day : '', opened ? draft.nap : '']);

  const hours = draftHours(draft, night);
  const problem = draftProblem(draft);
  const measured = !!night && isMeasured(night);

  const save = () => {
    haptic();
    const body = nightBody(draft, night);
    // One not on the server yet has no id there to edit: sent again, the
    // server puts the first one right (the same night, by its waking time).
    const editing = night && !isUnsynced(night.id) ? night : null;
    const tempId = 'tmp_' + Date.now();
    mutateOpt(
      (st) => {
        const same = night ? st.nights.find((n) => n.id === night.id) : sameNight(st.nights, body.ts, body.nap);
        return { ...st, nights: same ? st.nights.map((n) => (n === same ? { ...n, ...body } : n)) : [...st.nights, { id: tempId, ...body }] };
      },
      () => (editing ? api.editNight(editing.id, body) : api.addNight(body)),
      night ? t('Changes saved') : body.nap ? t('Nap logged') : t('Sleep logged')
    ).catch(() => {});
    closeSheet();
  };

  const del = async () => {
    if (!night) return;
    if (!(await confirm({ title: isNap(night) ? t('Delete this nap?') : t('Delete this night?'), message: t('You can undo this right after.'), confirmLabel: t('Delete'), danger: true }))) return;
    remove('sleep', night);
    closeSheet();
  };

  const timeCard = (labelText: string, icon: React.ReactNode, value: number, onChange: (h: number) => void) => (
    // minWidth 0: a time input has a wide intrinsic size, and without it the
    // second card was pushed past the edge of the sheet on a 390px phone.
    <label style={{ flex: 1, minWidth: 0, overflow: 'hidden', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: '12px 16px', cursor: 'pointer' }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
        {icon}
        <span style={labelStyle}>{labelText}</span>
      </span>
      <input
        type="time"
        aria-label={labelText}
        value={clockValue(value)}
        onChange={(e) => e.target.value && onChange(parseClock(e.target.value))}
        style={{ width: '100%', minWidth: 0, minHeight: 32, border: 'none', background: 'none', fontSize: 'var(--t-title2)', fontWeight: 700, color: 'var(--text)', outline: 'none', fontVariantNumeric: 'tabular-nums', letterSpacing: '-.02em', padding: 0, textAlign: 'start' }}
      />
    </label>
  );
  const stroke: React.CSSProperties = { fill: 'none', stroke: 'var(--area-sleep)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, margin: '8px 0 16px' }}>
        <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{opened ? (isNap(opened) ? t('Edit nap') : t('Edit night')) : t('Log sleep')}</div>
        <label style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)', padding: '8px 12px', minHeight: 40, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', flex: 'none' }}>
          <svg width="15" height="15" aria-hidden style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <rect x="2" y="3" width="11" height="10" rx="2" />
            <path d="M2 6h11M5 1.5v3M10 1.5v3" />
          </svg>
          {draft.day === today ? t('Today') : date(new Date(`${draft.day}T00:00`), { month: 'short', day: 'numeric' })}
          <input
            type="date"
            aria-label={t('The day you woke up')}
            value={draft.day}
            max={today}
            onChange={(e) => e.target.value && move(e.target.value, draft.nap)}
            style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', border: 'none', cursor: 'pointer' }}
          />
        </label>
      </div>

      <Segmented
        label={t('Kind of sleep')}
        options={[{ value: 'night', label: t('Night') }, { value: 'nap', label: t('Nap') }]}
        value={draft.nap ? 'nap' : 'night'}
        onChange={(v) => move(draft.day, v === 'nap')}
        style={{ marginBottom: 16 }}
      />

      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <div aria-live="polite" style={{ fontSize: 'var(--t-large)', fontWeight: 700, letterSpacing: '-.03em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }}>{hm(hours)}</div>
        <div style={{ ...labelStyle, marginTop: 2 }}>{measured ? t('Time asleep') : t('Time in bed')}</div>
      </div>

      <div style={{ display: 'flex', alignItems: 'stretch', gap: 12, marginBottom: 12 }}>
        {timeCard(draft.nap ? t('Fell asleep') : t('Bedtime'), <svg width="16" height="16" aria-hidden style={stroke}><path d="M14 9.3A5.6 5.6 0 1 1 6.7 2a4.4 4.4 0 0 0 7.3 7.3Z" /></svg>, draft.bedH, (bedH) => set({ bedH }))}
        {timeCard(t('Wake-up'), <svg width="16" height="16" aria-hidden style={stroke}><circle cx="8" cy="8" r="3.2" /><path d="M8 1.5v1.4M8 13.1v1.4M1.5 8h1.4M13.1 8h1.4M3.4 3.4l1 1M11.6 11.6l1 1M12.6 3.4l-1 1M4.4 11.6l-1 1" /></svg>, draft.wakeH, (wakeH) => set({ wakeH }))}
      </div>

      {problem ? (
        <div role="alert" style={{ fontSize: 'var(--t-foot)', color: 'var(--danger)', textAlign: 'center', marginBottom: 12 }}>{problem}</div>
      ) : hours > 14 ? (
        // Nearly always a morning put in as an evening.
        <div role="status" style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'center', marginBottom: 12 }}>{t('That’s a long one. Is it AM or PM?')}</div>
      ) : !opened && night ? (
        <div role="status" style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'center', marginBottom: 12 }}>
          {night.source ? t('Already here from {app}. Change what you like.', { app: sourceName(night.source) }) : t('You already logged this night. Change what you like.')}
        </div>
      ) : null}

      <div style={{ ...labelStyle, margin: '16px 0 8px' }}>{t('How did it feel? (optional)')}</div>
      <FeelPicker
        value={draft.feel}
        onPick={(feel) => {
          haptic(8);
          setForm((f) => ({ ...f, draft: { ...f.draft, feel } }));
        }}
      />

      <div style={{ ...labelStyle, margin: '16px 0 8px' }}>{t('Note (optional)')}</div>
      <input
        value={draft.note}
        onChange={(e) => {
          const note = e.target.value;
          setForm((f) => ({ ...f, draft: { ...f.draft, note } }));
        }}
        aria-label={t('Note (optional)')}
        placeholder={draft.nap ? t('e.g. after lunch') : t('e.g. woke up twice')}
        maxLength={200}
        style={{ width: '100%', height: 50, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', marginBottom: 8 }}
      />

      <StickySave label={night ? t('Save changes') : draft.nap ? t('Save nap') : t('Save sleep')} onClick={save} color="area-sleep" enabled={!problem} />

      {night && (
        <Pressable block onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginTop: 12 }}>
          <IconTrash />
          {isNap(night) ? t('Delete nap') : t('Delete night')}
        </Pressable>
      )}
    </div>
  );
}
