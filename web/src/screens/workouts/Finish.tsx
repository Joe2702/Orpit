import React, { useMemo, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { useGym, useGymActions } from '../../lib/useGym';
import { useDraft, writeDraft, type Draft } from '../../lib/gymStore';
import { differs, filled, liveMinutes, takeAim, toItems, toSets, updatedItems } from '../../lib/gymDraft';
import { guessCategory, newRecords, plain, recordName, recordValue, routineFrom, volume, volumeText, workSets, distSaved } from '../../lib/gym';
import { setName } from '../../lib/exercises';
import { cancelRest } from '../../lib/notify';
import { minutes } from '../../lib/format';
import { StickySave } from '../../StickySave';
import { chip, Pressable, Stat, StatRow, toggleKnob, toggleTrack } from '../../ui';
import type { Workout } from '../../types';
import { t, tData, tn } from '../../i18n';
import { CARD, FieldLabel, Head, INPUT, Nothing, Page, Trophy } from './bits';

export const EFFORTS = ['Easy', 'Moderate', 'Hard'];

/** A name for a workout that wasn't given one: its type, else "Workout". */
export const nameFor = (typed: string, cat: { name: string } | undefined): string => typed.trim() || cat?.name || 'Workout';

/** The end of a live workout: check it over, then keep it. */
export function WFinish() {
  const { state, go, haptic, showToast, mutateOpt, open } = useStore();
  const { f, custom, history } = useGym();
  const { saveNew } = useGymActions();
  const live = useDraft('live');
  // Held still while this page is open, and after saving empties the draft.
  const [d] = useState<Draft | null>(live);
  const cats = state!.wCats;

  const left = useMemo(() => (d ? d.blocks.flatMap((b) => b.sets.filter((s) => !s.done && filled(takeAim(s, b.kind, f), b.kind, f))).length : 0), [d, f]);
  const ticked = useMemo(() => (d ? toSets(d, f, true).length : 0), [d, f]);
  const [all, setAll] = useState(ticked === 0);
  const sets = useMemo(() => {
    if (!d) return [];
    return all ? toSets({ ...d, blocks: d.blocks.map((b) => ({ ...b, sets: b.sets.map((s) => (s.done ? s : takeAim(s, b.kind, f))) })) }, f) : toSets(d, f, true);
  }, [d, f, all]);

  const [name, setName_] = useState(d?.name ?? '');
  const [catId, setCatId] = useState<string | null>(() => d?.catId ?? (d ? guessCategory(toItems(d, f), cats, custom) : null));
  const [dur, setDur] = useState(String(d ? liveMinutes(d) : 30));
  const [effort, setEffort] = useState<string | null>(null);
  const [note, setNote] = useState(d?.note || '');
  const routine = d?.routineId ? state!.wTemplates.find((r) => r.id === d.routineId) : undefined;
  const changed = routine ? differs(sets, routine, custom) : false;
  const [keepRoutine, setKeepRoutine] = useState(false);

  const mins = Math.max(1, Math.min(1440, Math.round(Number(dur) || 0)));
  const metres = sets.reduce((a, s) => a + (s.m || 0), 0);
  const preview: Workout = { id: 'new', name, catId, dur: mins, dist: null, kcal: null, intensity: effort, note: null, sets, ts: d?.startedAt ?? Date.now() };
  const records = useMemo(() => newRecords(preview, history, custom), [sets, history, custom]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!d)
    return (
      <Page>
        <Head title={t('Finish')} />
        <Nothing title={t('No workout going')} />
      </Page>
    );

  const save = () => {
    if (!sets.length) {
      showToast(t('Tick a set first'));
      return;
    }
    haptic([14, 70, 28]);
    const ts = d.startedAt;
    const final = nameFor(name, cats.find((c) => c.id === catId));
    const id = saveNew({ name: final, catId, dur: mins, dist: distSaved(metres || null), kcal: null, intensity: effort, note: note.trim() || null, sets, ts, routineId: d.routineId }, '');
    if (keepRoutine) {
      if (routine) {
        const items = updatedItems(sets, routine, custom);
        mutateOpt((s) => ({ ...s, wTemplates: s.wTemplates.map((r) => (r.id === routine.id ? { ...r, items } : r)) }), () => api.editRoutine(routine.id, { items })).catch(() => {});
      } else {
        const body = { name: final, catId, dur: mins, intensity: effort, items: routineFrom(sets, custom), plan: null, days: null, note: null };
        mutateOpt((s) => ({ ...s, wTemplates: [...s.wTemplates, { id: 'tmp_r' + Date.now(), ...body }] }), () => api.addRoutine(body)).catch(() => {});
      }
    }
    void cancelRest();
    go('wsession', { id, ts, fresh: true });
    writeDraft('live', null);
  };

  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head title={t('Finish workout')} />
      <StatRow style={{ marginBottom: 20 }}>
        <Stat value={minutes(mins)} label={t('Time')} />
        <Stat value={String(workSets(sets))} label={t('Sets')} />
        <Stat value={volume(sets) > 0 ? volumeText(volume(sets), f.unit) : metres ? `${plain(metres / 1000)} ${t('km')}` : '—'} label={volume(sets) > 0 || !metres ? t('Lifted') : t('Distance')} />
      </StatRow>

      {records.length > 0 && (
        <div style={{ ...CARD, padding: '12px 16px', marginBottom: 20 }}>
          {records.map((r) => (
            <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '4px 0' }}>
              <Trophy size={20} />
              <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', color: 'var(--text)' }}>{setName(r, custom)}</span>
              <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'end' }}>{recordName(r.kind)}, {recordValue(r, f)}</span>
            </div>
          ))}
        </div>
      )}

      {left > 0 && ticked > 0 && (
        <div style={{ ...CARD, padding: 16, marginBottom: 20 }}>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text)', marginBottom: 12 }}>{tn(left, '{n} set isn’t ticked. Did you do it?', '{n} sets aren’t ticked. Did you do them?')}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Pressable aria-pressed={!all} onClick={() => setAll(false)} style={{ ...chip(!all, 'var(--indigo)'), flex: 1, textAlign: 'center' }}>{t('No, leave out')}</Pressable>
            <Pressable aria-pressed={all} onClick={() => setAll(true)} style={{ ...chip(all, 'var(--indigo)'), flex: 1, textAlign: 'center' }}>{t('Yes, count them')}</Pressable>
          </div>
        </div>
      )}

      <FieldLabel htmlFor="fin-name">{t('Name')}</FieldLabel>
      <input id="fin-name" value={tData(name)} onChange={(e) => setName_(e.target.value)} placeholder={tData(nameFor('', cats.find((c) => c.id === catId)))} maxLength={60} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />

      <TypeChips value={catId} onChange={setCatId} onManage={() => open('wcats')} />

      <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
        <div style={{ flex: 1 }}>
          <FieldLabel htmlFor="fin-dur">{t('Minutes')}</FieldLabel>
          <input id="fin-dur" value={dur} onChange={(e) => setDur(e.target.value.replace(/[^\d٠-٩]/g, '').replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)))} onFocus={(e) => e.target.select()} inputMode="numeric" maxLength={4} style={INPUT} />
        </div>
      </div>

      <FieldLabel>{t('How was it?')}</FieldLabel>
      <EffortChips value={effort} onChange={setEffort} />

      <FieldLabel htmlFor="fin-note">{t('Note (optional)')}</FieldLabel>
      <input id="fin-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. knee felt better today')} maxLength={500} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />

      {sets.length > 0 && (!routine || changed) && (
        <Pressable
          block
          role="switch"
          aria-checked={keepRoutine}
          onClick={() => setKeepRoutine(!keepRoutine)}
          style={{ ...CARD, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', marginBottom: 20, cursor: 'pointer' }}
        >
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{routine ? t('Update the routine to match') : t('Save as a routine')}</span>
            <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 }}>{routine ? t('You changed the exercises or sets of {name}.', { name: tData(routine.name) }) : t('Start the same workout again in one tap.')}</span>
          </span>
          <span style={toggleTrack(keepRoutine)}><span style={toggleKnob(keepRoutine)} /></span>
        </Pressable>
      )}

      <StickySave label={t('Save workout')} onClick={save} enabled={sets.length > 0} bottom={16} />
    </Page>
  );
}

export function TypeChips({ value, onChange, onManage }: { value: string | null; onChange: (id: string | null) => void; onManage: () => void }) {
  const { state } = useStore();
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Type')}</span>
        <Pressable inline onClick={onManage} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>{t('Manage')}</Pressable>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
        {state!.wCats.map((c) => (
          <Pressable aria-pressed={value === c.id} key={c.id} onClick={() => onChange(value === c.id ? null : c.id)} style={chip(value === c.id, `var(--${c.color})`)}>{tData(c.name)}</Pressable>
        ))}
      </div>
    </>
  );
}

export function EffortChips({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
      {EFFORTS.map((lvl) => (
        <Pressable aria-pressed={value === lvl} key={lvl} onClick={() => onChange(value === lvl ? null : lvl)} style={{ ...chip(value === lvl, 'var(--indigo)'), flex: 1, textAlign: 'center' }}>{tData(lvl)}</Pressable>
      ))}
    </div>
  );
}
