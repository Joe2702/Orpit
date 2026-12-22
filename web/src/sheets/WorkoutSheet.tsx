import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { chip, Pressable } from '../ui';
import { SetsEditor } from '../SetsEditor';
import type { WorkoutSet } from '../types';
import { StickySave } from '../StickySave';
import { date, t, tData } from '../i18n';
import { workoutLoggedMessage } from '../lib/endings';

// Local YYYY-MM-DD (not UTC) for the date input's default.
function todayISO(): string {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function WorkoutSheet() {
  const { state, open, closeSheet, mutateOpt, mutate, haptic, showToast } = useStore();
  const cats = state!.wCats;
  const [catId, setCatId] = useState(cats[0]?.id || '');
  const [dur, setDur] = useState(30);
  const [intensity, setIntensity] = useState('Moderate');
  const [day, setDay] = useState(todayISO());
  const [note, setNote] = useState('');
  const [sets, setSets] = useState<WorkoutSet[]>([]);

  // Most recent workout — offered as a one-tap repeat, the most common case.
  const last = state!.workouts.length
    ? [...state!.workouts].sort((a, b) => b.ts - a.ts)[0]
    : null;
  const lastCatName = cats.find((c) => c.id === last?.catId)?.name || last?.name || 'Workout';

  const log = (o: { catId: string; dur: number; intensity: string | null; ts: number; note?: string | null; sets?: WorkoutSet[] | null }) => {
    const catName = cats.find((c) => c.id === o.catId)?.name || 'Workout';
    const tempId = 'tmp_' + Date.now();
    // Half-filled rows (an exercise card added but never named) are dropped
    // rather than saved as a blank exercise.
    const clean = (o.sets || []).filter((s) => s.ex.trim());
    const payload = clean.length ? clean : null;
    mutateOpt(
      (s) => ({
        ...s,
        workouts: [...s.workouts, { id: tempId, name: catName, catId: o.catId, dur: o.dur, dist: null, kcal: null, intensity: o.intensity, note: o.note ?? null, sets: payload, ts: o.ts }],
      }),
      () => api.addWorkout({ catId: o.catId, dur: o.dur, dist: null, kcal: null, intensity: o.intensity, note: o.note ?? null, sets: payload, ts: o.ts }),
      // Ends on the week so far, this session included.
      workoutLoggedMessage([...state!.workouts.map((w) => w.ts), o.ts], o.ts)
    ).catch(() => {});
    closeSheet();
  };

  const save = () => {
    if (!catId) return;
    haptic();
    log({ catId, dur, intensity, note: note.trim() || null, sets, ts: new Date(`${day}T12:00:00`).getTime() });
  };

  // Saved presets ("Push day · 45 min · Hard") — pick one to log instantly.
  const templates = state!.wTemplates || [];
  const saveTemplate = () => {
    if (!catId) return;
    const catName = cats.find((c) => c.id === catId)?.name || 'Workout';
    haptic();
    mutate(() => api.addTemplate({ name: `${catName} · ${dur}m`, catId, dur, intensity }), t('Preset saved')).catch(() => {});
  };

  const repeatLast = () => {
    if (!last?.catId) return;
    haptic();
    log({ catId: last.catId, dur: last.dur, intensity: last.intensity, ts: Date.now() });
  };

  const label = (text: string) => (
    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>
  );

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', margin: '8px 0 20px' }}>
        <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{t('Log workout')}</div>
        <label style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)', padding: '8px 12px', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer' }}>
          <svg width="15" height="15" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <rect x="2" y="3" width="11" height="10" rx="2" />
            <path d="M2 6h11M5 1.5v3M10 1.5v3" />
          </svg>
          {day === todayISO() ? t('Today') : date(new Date(`${day}T00:00`), { month: 'short', day: 'numeric' })}
          <input
            type="date"
            aria-label={t('Date')}
            value={day}
            max={todayISO()}
            onChange={(e) => e.target.value && setDay(e.target.value)}
            style={{ position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', border: 'none', cursor: 'pointer' }}
          />
        </label>
      </div>

      {last && (
        <Pressable block
          onClick={repeatLast}
          className="press99"
          style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'color-mix(in srgb,var(--indigo) 10%,var(--surface))', border: '1px solid color-mix(in srgb,var(--indigo) 30%,var(--border))', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px', marginBottom: 20, cursor: 'pointer' }}
        >
          <span style={{ width: 34, height: 34, borderRadius: 'calc(var(--r-sm) * var(--sq))', flex: 'none', background: 'color-mix(in srgb,var(--indigo) 16%,transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <path d="M4 8a5 5 0 0 1 9-2M13 4v3h-3M14 10a5 5 0 0 1-9 2M4 15v-3h3" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Repeat last workout')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>
              {tData(lastCatName)} · {t('{n} min', { n: last.dur })}
              {last.intensity ? ` · ${tData(last.intensity)}` : ''}
            </div>
          </div>
        </Pressable>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Category')}</span>
        <Pressable inline onClick={() => open('wcats')} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>{t('Manage')}</Pressable>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
        {cats.map((c) => (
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
        <Pressable aria-label={t('5 minutes more')} onClick={() => setDur(dur + 5)} className="press92" style={{ width: 44, height: 44, borderRadius: '50%', background: 'var(--indigo)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none', boxShadow: '0 6px 12px -6px rgba(40,36,28,.20)' }}>
          <svg width="20" height="20" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.4, strokeLinecap: 'round' }}><path d="M10 5v10M5 10h10" /></svg>
        </Pressable>
      </div>

      {label(t('Intensity'))}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
        {['Easy', 'Moderate', 'Hard'].map((lvl) => (
          <Pressable aria-pressed={intensity === lvl} key={lvl} onClick={() => setIntensity(lvl)} style={{ ...chip(intensity === lvl, 'var(--indigo)'), flex: 1, textAlign: 'center' }}>
            {tData(lvl)}
          </Pressable>
        ))}
      </div>

      {templates.length > 0 && (
        <>
          {label(t('Your presets'))}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
            {templates.map((t) => (
              <Pressable
                key={t.id}
                onClick={() => {
                  haptic();
                  log({ catId: t.catId || catId, dur: t.dur, intensity: t.intensity, ts: Date.now() });
                }}
                className="pressRow"
                style={{ padding: '8px 16px', borderRadius: 'var(--r-pill)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer', border: '1.5px solid color-mix(in srgb,var(--indigo) 40%,var(--border))', background: 'color-mix(in srgb,var(--indigo) 9%,transparent)', color: 'var(--indigo)' }}
              >
                {t.name}
              </Pressable>
            ))}
          </div>
        </>
      )}

      {label(t('Sets & reps (optional)'))}
      <div style={{ marginBottom: 24 }}>
        <SetsEditor sets={sets} onChange={setSets} />
      </div>

      {label(t('Note (optional)'))}
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={t('e.g. knee felt better today')}
        maxLength={200}
        style={{ width: '100%', height: 50, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', marginBottom: 24 }}
      />

      <Pressable block onClick={saveTemplate} className="pressRow" style={{ textAlign: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', padding: 8, marginBottom: 8, cursor: 'pointer' }}>
        {t('Save this as a preset')}
      </Pressable>

      {/* A sheet has no tab bar under it, so this rests on the scrollport edge. */}
      <StickySave label={t('Save workout')} onClick={save} color="indigo" />
    </div>
  );
}
