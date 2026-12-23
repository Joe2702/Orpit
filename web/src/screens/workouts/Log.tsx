import React, { useEffect, useMemo } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { useGym, useGymActions } from '../../lib/useGym';
import { changeDraft, useDraft, writeDraft, type Draft, type Slot } from '../../lib/gymStore';
import { blankDraft, asDone, editDraft, fromSets, inUnits, logDefaults, momentOf, savedDist, seal, toItems, toSets, touched, withLast } from '../../lib/gymDraft';
import { distName, guessCategory, isRoutine, parseNum } from '../../lib/gym';
import { isUnsynced, unsyncedMessage } from '../../lib/offline';
import { dayKey } from '../../lib/format';
import { StickySave } from '../../StickySave';
import { Pressable } from '../../ui';
import type { Workout, WTemplate } from '../../types';
import { t, tData } from '../../i18n';
import { BlocksEditor } from './BlocksEditor';
import { EffortChips, nameFor, TypeChips } from './Finish';
import { CARD, Chevron, FieldLabel, Head, INPUT, LineIcon, Nothing, Page } from './bits';

/**
 * Writing a workout down, after it happened: now, yesterday, or one from last
 * month being corrected. What's typed is kept, so leaving to look something up
 * loses nothing.
 */
export function WLog() {
  const { state, screenData, go, back, confirm, haptic, showToast, mutateOpt, open } = useStore();
  const { f, custom, workouts, history } = useGym();
  const { start, saveNew } = useGymActions();
  const id: string | undefined = screenData?.edit;
  const editing = id ? workouts.find((w) => w.id === id) : undefined;
  const slot: Slot = id ? 'edit' : 'log';
  const d = useDraft(slot);

  // What each exercise did before this workout: for a new one, everything.
  const before = useMemo(() => (editing ? new Map([...history].map(([k, l]) => [k, l.filter((s) => s.workout.ts < editing.ts)])) : history), [history, editing]);
  const fresh = (): Draft => seal({ ...blankDraft(f), ...logDefaults(workouts) });

  useEffect(() => {
    if (id) {
      if (editing && d?.editId !== id) {
        const e = editDraft(editing, f, custom);
        writeDraft('edit', seal({ ...e, blocks: e.blocks.map((b) => withLast(b, before, custom)) }));
      }
    } else if (!d || !touched(d)) writeDraft('log', fresh());
    else {
      // From a routine or an earlier workout, or typed before: only what's missing is filled in.
      changeDraft('log', (x) => ({ ...logDefaults(workouts), ...x, blocks: x.blocks.map((b) => withLast(b, history, custom)) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => {
    changeDraft(slot, (x) => inUnits(x, f));
  }, [f, slot]);

  if (id && !editing)
    return (
      <Page>
        <Head title={t('Edit workout')} />
        <Nothing title={t('This workout isn’t here any more')} />
      </Page>
    );
  if (!d || (id && d.editId !== id)) return null;

  const set = (patch: Partial<Draft>) => changeDraft(slot, (x) => ({ ...x, ...patch }));
  const cats = state!.wCats;
  const sets = toSets(d, f);
  const today = dayKey();

  const leave = async () => {
    if (id && touched(d)) {
      if (!(await confirm({ title: t('Leave without saving?'), message: t('Your changes to this workout are lost.'), confirmLabel: t('Leave'), cancelLabel: t('Keep editing'), danger: true }))) return;
      writeDraft('edit', null);
    } else if (id) writeDraft('edit', null);
    back();
  };

  const save = () => {
    const mins = Math.round(parseNum(d.dur || '') ?? 0);
    if (mins < 1 || mins > 1440) {
      showToast(t('How many minutes was it?'));
      return;
    }
    const ts = momentOf(d.day || today, d.time || '12:00');
    if (ts > Date.now() + 5 * 60_000) {
      showToast(t('That time hasn’t come yet'));
      return;
    }
    const catId = d.catId ?? guessCategory(toItems(d, f), cats, custom);
    const kcal = Math.round(parseNum(d.kcal || '') ?? 0);
    const body = {
      name: nameFor(d.name, cats.find((c) => c.id === catId)), catId, dur: mins, dist: savedDist(d, sets, f), kcal: kcal > 0 ? kcal : null, intensity: d.intensity, note: d.note.trim() || null, sets: sets.length ? sets : null, ts,
    };
    if (editing) {
      if (isUnsynced(editing.id)) {
        showToast(unsyncedMessage());
        return;
      }
      haptic();
      mutateOpt((s) => ({ ...s, workouts: s.workouts.map((w) => (w.id === editing.id ? { ...w, ...body } : w)) }), () => api.editWorkout(editing.id, body), t('Workout updated')).catch(() => {});
      go('wsession', { id: editing.id, ts });
      writeDraft('edit', null);
      return;
    }
    haptic();
    const at = saveNew({ ...body, routineId: d.routineId });
    go('wsession', { id: at, ts });
    writeDraft('log', null);
  };

  const fill = (from: { workout?: Workout; routine?: WTemplate }) => {
    haptic(8);
    const src = (from.workout ?? from.routine)!;
    const blocks = from.workout ? fromSets(from.workout.sets, f, custom).map((b) => withLast(b, history, custom)) : asDone(from.routine!.items || [], history, f, custom);
    set({ name: src.name, catId: src.catId, dur: src.dur ? String(src.dur) : d.dur, intensity: src.intensity, routineId: from.routine ? from.routine.id : from.workout?.routineId ?? null, blocks });
  };
  const last = !id ? [...workouts].sort((a, b) => b.ts - a.ts)[0] : undefined;
  const quick = !id ? [...state!.wTemplates].sort((a, b) => Number(isRoutine(b)) - Number(isRoutine(a))) : [];
  const pill = { minHeight: 44, padding: '8px 16px', borderRadius: 'var(--r-pill)', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer', flex: 'none', whiteSpace: 'nowrap' } as const;

  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head
        title={id ? t('Edit workout') : t('Log a workout')}
        onBack={leave}
        action={!id && touched(d) ? <Pressable inline onClick={() => writeDraft('log', fresh())} className="hit" style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>{t('Clear')}</Pressable> : undefined}
      />

      {!id && (
        <Pressable block onClick={() => start(null)} className="press99" style={{ ...CARD, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', marginBottom: 20, cursor: 'pointer' }}>
          <LineIcon d="M10 5.5V10l3 2M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z" color="var(--area-workouts)" />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{t('Working out now?')}</span>
            <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{t('Start it live and tick each set as you go.')}</span>
          </span>
          <Chevron />
        </Pressable>
      )}

      {(last || quick.length > 0) && (
        <div style={{ marginBottom: 20 }}>
          <FieldLabel>{t('Fill it in from')}</FieldLabel>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -20px', padding: '0 20px', scrollbarWidth: 'none' }}>
            {last && <Pressable onClick={() => fill({ workout: last })} className="press92" style={pill}>{t('Last one: {name}', { name: tData(last.name) })}</Pressable>}
            {quick.map((r) => (
              <Pressable key={r.id} onClick={() => fill({ routine: r })} className="press92" style={pill}>{tData(r.name)}</Pressable>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1fr)', gap: 12, marginBottom: 20 }}>
        <div style={{ minWidth: 0 }}>
          <FieldLabel htmlFor="wl-day">{t('Day')}</FieldLabel>
          <input id="wl-day" type="date" value={d.day || today} max={today} onChange={(e) => e.target.value && set({ day: e.target.value })} style={{ ...INPUT, padding: '0 12px' }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <FieldLabel htmlFor="wl-time">{t('Started')}</FieldLabel>
          <input id="wl-time" type="time" value={d.time || '12:00'} onChange={(e) => e.target.value && set({ time: e.target.value })} style={{ ...INPUT, padding: '0 12px' }} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 12, marginBottom: 20 }}>
        <div style={{ minWidth: 0 }}>
          <FieldLabel htmlFor="wl-dur">{t('Minutes')}</FieldLabel>
          <input id="wl-dur" value={d.dur || ''} onChange={(e) => set({ dur: e.target.value })} onFocus={(e) => e.target.select()} inputMode="numeric" maxLength={4} style={INPUT} />
        </div>
        <div style={{ minWidth: 0 }}>
          <FieldLabel htmlFor="wl-far">{t('Distance, {unit}', { unit: distName(f.dist) })}</FieldLabel>
          <input id="wl-far" value={d.far || ''} onChange={(e) => set({ far: e.target.value })} inputMode="decimal" maxLength={7} placeholder="–" style={INPUT} />
        </div>
        <div style={{ minWidth: 0 }}>
          <FieldLabel htmlFor="wl-kcal">{t('Calories')}</FieldLabel>
          <input id="wl-kcal" value={d.kcal || ''} onChange={(e) => set({ kcal: e.target.value })} inputMode="numeric" maxLength={5} placeholder="–" style={INPUT} />
        </div>
      </div>

      <TypeChips value={d.catId} onChange={(c) => set({ catId: c })} onManage={() => open('wcats')} />

      <FieldLabel>{t('Exercises (optional)')}</FieldLabel>
      <BlocksEditor slot={slot} mode="log" draft={d} f={f} custom={custom} history={before} />

      <div style={{ height: 24 }} />
      <FieldLabel>{t('How was it?')}</FieldLabel>
      <EffortChips value={d.intensity} onChange={(v) => set({ intensity: v })} />

      <FieldLabel htmlFor="wl-name">{t('Name (optional)')}</FieldLabel>
      <input id="wl-name" value={d.name ? tData(d.name) : ''} onChange={(e) => set({ name: e.target.value })} placeholder={tData(nameFor('', cats.find((c) => c.id === d.catId)))} maxLength={60} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />

      <FieldLabel htmlFor="wl-note">{t('Note (optional)')}</FieldLabel>
      <input id="wl-note" value={d.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('e.g. knee felt better today')} maxLength={500} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />

      <StickySave label={t('Save workout')} onClick={save} bottom={16} />
    </Page>
  );
}
