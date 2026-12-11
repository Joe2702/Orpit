import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { chip, Pressable } from '../ui';
import { IconTrash } from '../icons';
import { hm, signMoney } from '../lib/format';
import { SetsEditor } from '../SetsEditor';
import { useEntryActions } from '../lib/entryActions';
import { isUnsynced, unsyncedMessage } from '../lib/offline';
import { ReceiptField } from '../Receipt';
import type { Workout, Night, Txn, WorkoutSet } from '../types';
import { t, tData } from '../i18n';

export function EditSheet() {
  const { state, sheetData, open, closeSheet, mutateOpt, haptic, confirm, showToast, guest } = useStore();
  const { remove, duplicate: dup } = useEntryActions();
  const kind: 'workout' | 'sleep' | 'txn' = sheetData?.kind;
  const item = sheetData?.item;

  const w = kind === 'workout' ? (item as Workout) : null;
  const [catId, setCatId] = useState<string>(w?.catId || state!.wCats[0]?.id || '');
  const [dur, setDur] = useState<number>(w?.dur || 0);
  const [dist, setDist] = useState<string>(w?.dist || '');
  const [kcal, setKcal] = useState<string>(w?.kcal ? String(w.kcal) : '');
  const [sets, setSets] = useState<WorkoutSet[]>(w?.sets || []);

  const title =
    kind === 'workout' ? t('Edit workout') : kind === 'sleep' ? t('Edit sleep') : kind === 'txn' ? t('Edit transaction') : t('Edit entry');
  const summary =
    kind === 'workout'
      ? `${tData((item as Workout).name)} · ${t('{n} min', { n: (item as Workout).dur })}`
      : kind === 'sleep'
      ? `${hm((item as Night).hours)} · ${(item as Night).quality}/10`
      : kind === 'txn'
      ? `${(item as Txn).name} · ${signMoney((item as Txn).amount)}`
      : '';

  const saveWorkout = () => {
    // The server has never seen this entry, so there is no row to patch.
    if (isUnsynced(w!.id)) {
      showToast(unsyncedMessage());
      return;
    }
    haptic();
    const clean = sets.filter((s) => s.ex.trim());
    const patch = { dur, catId, dist: dist.trim() || null, kcal: kcal ? Number(kcal) : null, sets: clean.length ? clean : null };
    mutateOpt(
      (s) => ({ ...s, workouts: s.workouts.map((x) => (x.id === w!.id ? { ...x, ...patch } : x)) }),
      () => api.editWorkout(w!.id, patch),
      t('Workout updated')
    ).catch(() => {});
    closeSheet();
  };

  // Duplicate: re-log the same entry with today's date — quicker than retyping
  // a repeat meal, expense or session.
  const duplicate = () => {
    dup(kind, item);
    closeSheet();
  };

  // Opened from a tap rather than a swipe, so confirm first — the swipe path
  // relies on the undo toast instead.
  const del = async () => {
    const title = kind === 'workout' ? t('Delete this workout?') : kind === 'sleep' ? t('Delete this sleep entry?') : t('Delete this transaction?');
    if (!(await confirm({ title, message: t('You can undo this right after.') }))) return;
    remove(kind, item);
    closeSheet();
  };

  const label = (text: string) => (
    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>
  );
  const fieldInput: React.CSSProperties = {
    width: '100%',
    height: 50,
    borderRadius: 'calc(var(--r-md) * var(--sq))',
    border: '1px solid var(--border)',
    background: 'var(--bg)',
    padding: '0 16px',
    fontSize: 'var(--t-sub)',
    color: 'var(--text)',
    outline: 'none',
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 16px' }}>{title}</div>
      <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '16px 16px', marginBottom: 20, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{summary}</div>

      {kind === 'workout' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Category')}</span>
            <Pressable inline onClick={() => open('wcats')} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>{t('Manage')}</Pressable>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
            {state!.wCats.map((c) => (
              <Pressable aria-pressed={catId === c.id} key={c.id} onClick={() => setCatId(c.id)} style={chip(catId === c.id, `var(--${c.color})`)}>
                {tData(c.name)}
              </Pressable>
            ))}
          </div>

          {label(t('Duration'))}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 24, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: 16, marginBottom: 24 }}>
            <Pressable aria-label={t('5 minutes less')} onClick={() => setDur(Math.max(5, dur - 5))} className="press92" style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none' }}>
              <svg width="20" height="20" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2.4, strokeLinecap: 'round' }}><path d="M5 10h10" /></svg>
            </Pressable>
            <div style={{ textAlign: 'center', minWidth: 96 }}>
              <span style={{ fontSize: 'var(--t-large)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{dur}</span>
              <span style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)' }}>{' ' + t('min')}</span>
            </div>
            <Pressable aria-label={t('5 minutes more')} onClick={() => setDur(dur + 5)} className="press92" style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--indigo)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none' }}>
              <svg width="20" height="20" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.4, strokeLinecap: 'round' }}><path d="M10 5v10M5 10h10" /></svg>
            </Pressable>
          </div>

          <div style={{ display: 'flex', gap: 12, marginBottom: 24 }}>
            <div style={{ flex: 1 }}>
              {label(t('Distance'))}
              <input value={dist} onChange={(e) => setDist(e.target.value)} placeholder={t('e.g. 5.2 km')} style={fieldInput} />
            </div>
            <div style={{ flex: 1 }}>
              {label(t('Calories'))}
              <input value={kcal} onChange={(e) => setKcal(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder="e.g. 312" style={fieldInput} />
            </div>
          </div>

          {label(t('Sets & reps'))}
          <div style={{ marginBottom: 24 }}>
            <SetsEditor sets={sets} onChange={setSets} />
          </div>

          <Pressable block onClick={saveWorkout} className="press" style={{ background: 'var(--indigo)', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer', marginBottom: 8 }}>
            {t('Save changes')}
          </Pressable>
        </>
      )}

      {/* Receipts are kept on the server, so they wait for an account. */}
      {kind === 'txn' && !guest && (
        <div style={{ marginBottom: 20 }}>
          {label(t('Receipt'))}
          <ReceiptField txn={item as Txn} />
        </div>
      )}

      <Pressable block onClick={duplicate} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', marginBottom: 8 }}>
        <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
          <rect x="6" y="6" width="10" height="10" rx="2" />
          <path d="M12 4H4v8" />
        </svg>
        {t('Duplicate to today')}
      </Pressable>

      <Pressable block onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer' }}>
        <IconTrash />
        {t('Delete entry')}
      </Pressable>
    </div>
  );
}
