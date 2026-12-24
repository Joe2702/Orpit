import React, { useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { chip, Pressable } from '../ui';
import { IconTrash } from '../icons';
import { CIcon, CTR_ICONS } from '../lib/iconPaths';
import { cNum, counterTotals } from '../lib/format';
import { COUNTER_PRESETS, notYetHad } from '../lib/presets';
import { t } from '../i18n';
import { PICK_COLORS } from '../lib/palette';
import { colorName } from '../lib/pages';

const COLORS = PICK_COLORS;
const UNITS = ['reps', 'pages', 'hours', 'min', 'km', 'cups'];
const STEPS = [1, 5, 10, 25];

// --- Create / edit a counter ---
export function CounterSheet() {
  const { state, sheetData, closeSheet, mutateOpt, haptic, confirm, showToast } = useStore();
  const editId: string | null = sheetData?.id ?? null;
  const ideas = notYetHad(COUNTER_PRESETS, state!.counters);
  const pending = !!editId && editId.startsWith('tmp_');
  const [name, setName] = useState<string>(sheetData?.name ?? '');
  const [unit, setUnit] = useState<string>(sheetData?.unit ?? 'reps');
  const [color, setColor] = useState<string>(sheetData?.color ?? 'indigo');
  const [icon, setIcon] = useState<string>(sheetData?.icon ?? 'reps');
  const [step, setStep] = useState<number>(sheetData?.step ?? 5);
  useUnsaved([name, unit, color, icon, step]);
  const canSave = !!name.trim();

  // Apply the change to the UI immediately and close; the server call reconciles
  // in the background (rolls back on failure). Avoids the ~2s wait on the free host.
  const save = () => {
    if (!canSave) return;
    if (pending) {
      showToast(t('Still saving. Try again in a moment.'));
      return;
    }
    haptic();
    const body = { name: name.trim(), unit: unit.trim() || 'count', color, icon, step };
    if (editId) {
      mutateOpt(
        (s) => ({ ...s, counters: s.counters.map((c) => (c.id === editId ? { ...c, ...body } : c)) }),
        () => api.editCounter(editId, body),
        t('Counter updated')
      ).catch(() => {});
    } else {
      const tempId = 'tmp_' + Date.now();
      mutateOpt(
        (s) => ({ ...s, counters: [...s.counters, { id: tempId, ...body }] }),
        () => api.addCounter(body),
        t('Counter created')
      ).catch(() => {});
    }
    closeSheet();
  };
  const del = async () => {
    if (!editId) return;
    if (pending) {
      showToast(t('Still saving. Try again in a moment.'));
      return;
    }
    if (!(await confirm({ title: t('Delete this counter?'), message: t('It and all its logs will be removed.') }))) return;
    haptic();
    mutateOpt(
      (s) => ({
        ...s,
        counters: s.counters.filter((c) => c.id !== editId),
        countLogs: s.countLogs.filter((l) => l.counterId !== editId),
      }),
      () => api.deleteCounter(editId),
      t('Counter deleted')
    ).catch(() => {});
    closeSheet();
  };

  const input: React.CSSProperties = { width: '100%', height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none' };
  const label = (text: string) => <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>;

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 20px' }}>{editId ? t('Edit counter') : t('New counter')}</div>
      {label(t('Name'))}
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Pull-ups')} style={{ ...input, marginBottom: editId ? 20 : 16 }} />
      {!editId && ideas.length > 0 && (
        <>
          {label(t('Suggestions'))}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
            {ideas.map((p) => (
              <Pressable
                key={p.name}
                onClick={() => {
                  setName(p.name);
                  setUnit(p.unit);
                  setIcon(p.icon);
                  setColor(p.color);
                  setStep(p.step);
                }}
                className="pressRow"
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 'var(--r-pill)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer', border: `1.5px solid color-mix(in srgb,var(--${p.color}) 45%,var(--border))`, background: `color-mix(in srgb,var(--${p.color}) 10%,transparent)`, color: `var(--${p.color})` }}
              >
                <CIcon icon={p.icon} color={`var(--${p.color})`} size={16} />
                {p.name}
              </Pressable>
            ))}
          </div>
        </>
      )}
      {label(t('Unit'))}
      <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder={t('e.g. reps')} style={{ ...input, marginBottom: 12 }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
        {UNITS.map((u) => (
          <Pressable aria-pressed={unit === u} key={u} onClick={() => setUnit(u)} style={chip(unit === u, 'var(--indigo)')}>{u}</Pressable>
        ))}
      </div>
      {label(t('Quick-add step'))}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {STEPS.map((n) => (
          <Pressable aria-pressed={step === n} key={n} onClick={() => setStep(n)} style={{ ...chip(step === n, 'var(--indigo)'), flex: 1, textAlign: 'center' }}>+{n}</Pressable>
        ))}
      </div>
      {label(t('Color'))}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 20, paddingInlineStart: 2 }}>
        {COLORS.map((c) => (
          <Pressable aria-label={colorName(c)} aria-pressed={color === c} key={c} onClick={() => setColor(c)} style={{ width: 38, height: 38, borderRadius: '50%', cursor: 'pointer', flex: 'none', background: `var(--${c})`, transition: 'all .15s', boxShadow: color === c ? `0 0 0 3px var(--surface),0 0 0 5px var(--${c})` : '0 0 0 0 transparent' }} />
        ))}
      </div>
      {label(t('Icon'))}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 8, marginBottom: 24 }}>
        {CTR_ICONS.map((ic) => (
          <Pressable aria-label={ic} aria-pressed={icon === ic} key={ic} onClick={() => setIcon(ic)} style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', border: `1.5px solid ${icon === ic ? 'var(--indigo)' : 'var(--border)'}`, background: icon === ic ? `color-mix(in srgb,var(--${color}) 12%,transparent)` : 'var(--bg)' }}>
            <CIcon icon={ic} color={icon === ic ? 'var(--indigo)' : 'var(--text2)'} size={22} />
          </Pressable>
        ))}
      </div>
      <Pressable block onClick={save} style={{ background: canSave ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: canSave ? 'pointer' : 'default', marginTop: 8, transition: 'all .2s' }}>
        {editId ? t('Save changes') : t('Create counter')}
      </Pressable>
      {editId && (
        <Pressable block onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginTop: 8 }}>
          <IconTrash />{t('Delete counter')}
        </Pressable>
      )}
    </div>
  );
}

// --- Pick a counter to log ---
export function CountPickSheet() {
  const { state, open } = useStore();
  const logs = state!.countLogs;
  return (
    <div style={{ padding: '8px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 4px 16px' }}>{t('Log a counter')}</div>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', overflow: 'hidden', marginBottom: 16 }}>
        {state!.counters.map((c, i) => {
          const tx = counterTotals(logs, c.id);
          return (
            <Pressable block key={c.id} onClick={() => open('countlog', { counterId: c.id, amount: c.step })} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: i === state!.counters.length - 1 ? 'none' : '1px solid var(--border)', cursor: 'pointer' }}>
              <span style={{ width: 26, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <CIcon icon={c.icon} color="var(--text2)" size={22} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{c.name}</div>
                <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('{n} {unit} this month', { n: cNum(tx.month), unit: c.unit })}</div>
              </div>
              <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}><path className="flip-rtl" d="M7 4l5 5-5 5" /></svg>
            </Pressable>
          );
        })}
      </div>
      <Pressable block onClick={() => open('counter')} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1.5px dashed color-mix(in srgb,var(--indigo) 40%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer', background: 'color-mix(in srgb,var(--indigo) 6%,transparent)' }}>
        <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg>{t('New counter')}
      </Pressable>
    </div>
  );
}

// --- Log an amount against a counter ---
export function CountLogSheet() {
  const { state, sheetData, closeSheet, mutateOpt, haptic, showToast } = useStore();
  const counter = state!.counters.find((c) => c.id === sheetData?.counterId);
  const step = counter?.step || 1;
  const [amount, setAmount] = useState<number>(sheetData?.amount ?? step);
  useUnsaved([amount]);
  // How much this counter has recorded in total — you can't remove more than
  // that, so the running total can never go negative.
  const runningTotal = state!.countLogs
    .filter((l) => l.counterId === counter?.id)
    .reduce((a, l) => a + l.amount, 0);
  const setClamped = (v: number) => setAmount(Math.max(-runningTotal, v));
  // Quick-add chips scale with the counter's own step instead of a fixed 1/5/10/25.
  const chips = Array.from(new Set([step, step * 2, step * 5, step * 10])).slice(0, 4);

  const save = () => {
    if (amount === 0) {
      showToast(t('Adjust the amount first'));
      return;
    }
    haptic();
    const cid = counter!.id;
    const at = Date.now();
    const tempId = 'tmp_' + at;
    const unit = counter?.unit || '';
    // Log instantly in the UI, sync in the background. A negative amount removes.
    mutateOpt(
      // Same timestamp in the optimistic row and on the wire, so an entry that
      // syncs days later still belongs to the day it was logged.
      (s) => ({ ...s, countLogs: [...s.countLogs, { id: tempId, counterId: cid, amount, ts: at }] }),
      () => api.logCounter(cid, amount, at),
      amount > 0 ? t('Logged {n} {unit}', { n: cNum(amount), unit }) : t('Removed {n} {unit}', { n: cNum(-amount), unit })
    ).catch(() => {});
    closeSheet();
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '8px 0 24px' }}>
        <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{t('Log {n}', { n: counter?.name || 'counter' })}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)', padding: '8px 12px', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Today')}</div>
      </div>
      <div style={{ textAlign: 'center', marginBottom: 20 }}>
        <span style={{ fontSize: 'var(--t-hero)', fontWeight: 700, letterSpacing: '-.03em', color: amount < 0 ? 'var(--danger)' : 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{cNum(amount)}</span>
        <span style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text2)', marginInlineStart: 8 }}>{counter?.unit}</span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 24, marginBottom: 20 }}>
        <Pressable onClick={() => setClamped(amount - step)} className="press92" aria-label={t('Decrease by {step}', { step })} style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none' }}>
          <svg width="22" height="22" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2.4, strokeLinecap: 'round' }} aria-hidden><path d="M5 11h12" /></svg>
        </Pressable>
        <Pressable onClick={() => setClamped(amount + step)} className="press92" aria-label={t('Increase by {step}', { step })} style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--indigo)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none', boxShadow: '0 6px 12px -6px rgba(40,36,28,.22)' }}>
          <svg width="22" height="22" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.4, strokeLinecap: 'round' }} aria-hidden><path d="M11 5v12M5 11h12" /></svg>
        </Pressable>
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        {chips.map((n) => (
          <Pressable key={n} onClick={() => setClamped(amount + n)} className="pressRow" style={{ flex: 1, textAlign: 'center', padding: '12px 0', borderRadius: 'calc(var(--r-sm) * var(--sq))', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', background: 'var(--bg)', border: '1px solid var(--border)', cursor: 'pointer' }}>+{cNum(n)}</Pressable>
        ))}
      </div>
      {amount < 0 && (
        <div style={{ textAlign: 'center', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 8 }}>
          {t('Removing {amount} of {total} {unit} logged', { amount: cNum(-amount), total: cNum(runningTotal), unit: counter?.unit ?? '' })}</div>
      )}
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <Pressable inline onClick={() => setAmount(0)} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer', padding: 8 }}>{t('Reset')}</Pressable>
      </div>
      <Pressable block onClick={save} style={{ background: amount === 0 ? 'color-mix(in srgb,var(--indigo) 40%,var(--surface))' : amount < 0 ? 'var(--danger)' : 'var(--indigo)', color: amount < 0 ? '#fff' : 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: amount === 0 ? 'default' : 'pointer', marginTop: 8, transition: 'all .2s' }}>{amount < 0 ? t('Remove') : t('Save log')}</Pressable>
    </div>
  );
}
