import React, { useMemo, useState } from 'react';
import type { Workout } from '@core/types';
import type { DraftBlock, DraftSet } from '@core/lib/gymStore';
import { addSet, asDone, blankDraft, blockOf, columns, editDraft, logDefaults, mapBlock, mapSet, momentOf, savedDist, toItems, toSets, withLast, lastText } from '@core/lib/gymDraft';
import { distName, fitnessOf, guessCategory, historyOf, isRoutine, parseNum } from '@core/lib/gym';
import { allExercises, exerciseName, findExercise, searchExercises, setName } from '@core/lib/exercises';
import { workoutLoggedMessage } from '@core/lib/endings';
import { dayKey } from '@core/lib/format';
import { api } from '../api';
import { useData, useStore } from '../store';
import { num, t, tData } from '../i18n';
import { Button, Dialog, Field, FormFoot, Seg } from '../ui/kit';
import { useUnsaved } from '@core/lib/unsaved';
import { DeleteBtn, useRemove, useSave } from './forms';

// Data names, translated by the phone app's data dictionary.
const INTENSITY = ['Easy', 'Moderate', 'Hard'];
type Kind = NonNullable<DraftSet['k']>;
const KINDS: Kind[] = ['w', 'd', 'f'];

/** A workout, written down or changed: the same sets, units and sums as the phone app. */
export function WorkoutForm({ workout, onClose }: { workout?: Workout; onClose: () => void }) {
  const s = useData();
  const { toast } = useStore();
  const { busy, run } = useSave();
  const remove = useRemove();
  const f = fitnessOf(s.profile);
  const custom = s.exercises;
  // What each exercise did last time: for a workout being changed, before that workout.
  const history = useMemo(() => historyOf(workout ? s.workouts.filter((w) => w.ts < workout.ts) : s.workouts, custom), [s.workouts, custom, workout]);
  const [d, setD] = useState(() => {
    if (workout) {
      const x = editDraft(workout, f, custom);
      return { ...x, blocks: x.blocks.map((b) => withLast(b, history, custom)) };
    }
    return { ...blankDraft(f), ...logDefaults(s.workouts) };
  });
  const unsaved = useUnsaved([d]);
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const catId = d.catId ?? guessCategory(toItems(d, f), s.wCats, custom);
  const routines = s.wTemplates.filter(isRoutine);
  const kindName = (k: Kind) => (k === 'w' ? t('Warm-up') : k === 'd' ? t('Drop set') : t('To failure'));

  const save = () => {
    const sets = toSets(d, f);
    const dur = Math.round(parseNum(d.dur || '') ?? 0);
    if (!(dur > 0)) return toast(t('How many minutes was it?'), { bad: true });
    if (dur > 1440) return toast(t('That’s longer than a day'), { bad: true });
    const ts = momentOf(d.day || dayKey(), d.time || '12:00');
    if (ts > Date.now() + 60_000) return toast(t('That time hasn’t come yet'), { bad: true });
    const kcal = Math.round(parseNum(d.kcal || '') ?? 0);
    const cat = s.wCats.find((c) => c.id === catId);
    const body = {
      name: d.name.trim() || cat?.name || 'Workout', catId, dur, dist: savedDist(d, sets, f), kcal: kcal > 0 ? kcal : null, intensity: d.intensity, note: d.note.trim() || null, sets: sets.length ? sets : null, ts,
    };
    if (workout) return run(() => api.editWorkout(workout.id, body), t('Saved'), onClose);
    return run(() => api.addWorkout({ ...body, routineId: d.routineId }), workoutLoggedMessage([...s.workouts.map((w) => w.ts), ts], ts), onClose);
  };

  return (
    <Dialog
      wide
      title={workout ? t('Edit workout') : t('Log a workout')}
      onClose={onClose}
      unsaved={unsaved}
      onSubmit={save}
      footer={
        <FormFoot
          onCancel={onClose}
          busy={busy}
          saveLabel={workout ? t('Save') : t('Log workout')}
          left={workout && <DeleteBtn onClick={() => remove(t('this workout'), () => api.deleteWorkout(workout.id), onClose, (st) => ({ ...st, workouts: st.workouts.filter((x) => x.id !== workout.id) }))} />}
        />
      }
    >
      <div className="form-grid three">
        <Field label={t('Day')}>
          <input className="input" type="date" value={d.day || ''} max={dayKey()} onChange={(e) => e.target.value && set({ day: e.target.value })} />
        </Field>
        <Field label={t('Started')}>
          <input className="input" type="time" value={d.time || ''} onChange={(e) => e.target.value && set({ time: e.target.value })} />
        </Field>
        <Field label={t('Minutes')}>
          <input className="input num" inputMode="numeric" value={d.dur || ''} onChange={(e) => set({ dur: e.target.value })} />
        </Field>
        <Field label={t('Type')}>
          <select className="select" value={catId || ''} onChange={(e) => set({ catId: e.target.value || null })}>
            <option value="">{t('No type')}</option>
            {s.wCats.map((c) => (
              <option key={c.id} value={c.id}>
                {tData(c.name)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('Distance, {unit}', { unit: distName(f.dist) })}>
          <input className="input num" inputMode="decimal" placeholder="–" value={d.far || ''} onChange={(e) => set({ far: e.target.value })} />
        </Field>
        <Field label={t('Calories')}>
          <input className="input num" inputMode="numeric" placeholder="–" value={d.kcal || ''} onChange={(e) => set({ kcal: e.target.value })} />
        </Field>
        <Field label={t('Name')} style={{ gridColumn: !workout && routines.length ? 'span 2' : '1 / -1' }}>
          <input className="input" dir="auto" maxLength={80} value={d.name} placeholder={tData(s.wCats.find((c) => c.id === catId)?.name || 'Workout')} onChange={(e) => set({ name: e.target.value })} />
        </Field>
        {!workout && routines.length > 0 && (
          <Field label={t('Fill it in from')}>
            <select
              className="select"
              value={d.routineId || ''}
              onChange={(e) => {
                const r = routines.find((x) => x.id === e.target.value);
                set(r ? { routineId: r.id, name: r.name, catId: r.catId, blocks: asDone(r.items || [], history, f, custom) } : { routineId: null });
              }}
            >
              <option value="">{t('Nothing')}</option>
              {routines.map((r) => (
                <option key={r.id} value={r.id}>
                  {tData(r.name)}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>

      <div className="label" style={{ margin: '24px 0 8px' }}>{t('Exercises')}</div>
      {d.blocks.map((b) => (
        <BlockTable
          key={b.uid}
          b={b}
          title={setName(b, custom)}
          kindName={kindName}
          cols={columns(b, custom, f)}
          last={(x) => lastText(x, b.kind, f)}
          onSet={(id, p) => setD((x) => mapSet(x, b.uid, id, (y) => ({ ...y, ...p })))}
          onAdd={() => setD((x) => mapBlock(x, b.uid, (y) => withLast(addSet(y, f, true), history, custom)))}
          onDropSet={(id) => setD((x) => ({ ...mapBlock(x, b.uid, (y) => ({ ...y, sets: y.sets.filter((z) => z.uid !== id) })) }))}
          onDrop={() => setD((x) => ({ ...x, blocks: x.blocks.filter((y) => y.uid !== b.uid) }))}
        />
      ))}
      <AddExercise onAdd={(ex) => setD((x) => ({ ...x, blocks: [...x.blocks, blockOf(ex, history, custom)] }))} />

      <div className="form-grid" style={{ marginTop: 24 }}>
        <Field label={t('How was it?')} full>
          <Seg full value={d.intensity || ''} onChange={(v) => set({ intensity: v || null })} options={INTENSITY.map((x) => [x, tData(x)] as [string, string])} />
        </Field>
        <Field label={t('Note')} full>
          <textarea className="textarea" dir="auto" value={d.note} onChange={(e) => set({ note: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}

function BlockTable({ b, title, cols, kindName, last, onSet, onAdd, onDropSet, onDrop }: {
  b: DraftBlock;
  title: string;
  cols: ReturnType<typeof columns>;
  kindName: (k: Kind) => string;
  last: (s: DraftSet) => string;
  onSet: (id: string, p: Partial<DraftSet>) => void;
  onAdd: () => void;
  onDropSet: (id: string) => void;
  onDrop: () => void;
}) {
  let n = 0;
  return (
    <div className="card sets">
      <div className="card-head">
        <span className="card-title" dir="auto">{title}</span>
        <span className="spacer" />
        <Button size="sm" kind="ghost" icon="trash" title={t('Remove {name}', { name: title })} onClick={onDrop} />
      </div>
      <table className="t">
        <thead>
          <tr>
            <th style={{ width: 150 }}>{t('Set')}</th>
            <th>{t('Last')}</th>
            {cols.map((c) => (
              <th key={c.key} style={{ width: 120 }}>{c.head}</th>
            ))}
            <th style={{ width: 48 }} />
          </tr>
        </thead>
        <tbody>
          {b.sets.map((x) => {
            const at = x.k === 'w' ? '' : num(++n);
            return (
              <tr key={x.uid}>
                <td>
                  <select className="select" aria-label={t('Kind of set')} value={x.k || ''} onChange={(e) => onSet(x.uid, { k: (e.target.value || undefined) as DraftSet['k'] })}>
                    <option value="">{at ? t('Set {n}', { n: at }) : t('Normal set')}</option>
                    {KINDS.map((k) => (
                      <option key={k} value={k}>{kindName(k)}</option>
                    ))}
                  </select>
                </td>
                <td className="muted num"><bdi>{last(x) || '–'}</bdi></td>
                {cols.map((c) => (
                  <td key={c.key}>
                    <input className="input num" inputMode={c.decimal ? 'decimal' : 'numeric'} aria-label={`${title}, ${c.name}`} placeholder="–" maxLength={8} value={x[c.key]} onChange={(e) => onSet(x.uid, { [c.key]: e.target.value })} />
                  </td>
                ))}
                <td className="r">
                  <Button size="sm" kind="ghost" icon="x" title={t('Remove set')} onClick={() => onDropSet(x.uid)} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ padding: '8px 12px' }}>
        <Button size="sm" kind="ghost" icon="plus" onClick={onAdd}>{t('Add set')}</Button>
      </div>
    </div>
  );
}

/** A box that finds an exercise by its name, or takes a new name as it is. */
function AddExercise({ onAdd }: { onAdd: (e: Parameters<typeof blockOf>[0]) => void }) {
  const s = useData();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const all = useMemo(() => allExercises(s.exercises), [s.exercises]);
  const found = q.trim() ? searchExercises(all, q).slice(0, 7) : [];
  const own = q.trim() && !findExercise({ ex: q.trim() }, s.exercises) ? q.trim() : '';
  const count = found.length + (own ? 1 : 0);
  const pick = (i: number) => {
    const e = found[i];
    if (e) onAdd(e);
    else if (own) onAdd({ name: own, kind: 'weight' });
    else return;
    setQ('');
    setAt(0);
  };
  return (
    <div style={{ position: 'relative' }}>
      <input
        className="input"
        dir="auto"
        value={q}
        placeholder={t('Add an exercise…')}
        aria-label={t('Add an exercise')}
        role="combobox"
        aria-expanded={count > 0}
        aria-controls="wf-found"
        aria-activedescendant={count ? `wf-found-${at}` : undefined}
        maxLength={60}
        onChange={(e) => (setQ(e.target.value), setAt(0))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.preventDefault(), pick(at));
          else if (e.key === 'ArrowDown') (e.preventDefault(), setAt(Math.min(count - 1, at + 1)));
          else if (e.key === 'ArrowUp') (e.preventDefault(), setAt(Math.max(0, at - 1)));
          else if (e.key === 'Escape' && q) (e.stopPropagation(), e.nativeEvent.stopImmediatePropagation(), setQ(''));
        }}
      />
      {count > 0 && (
        <div id="wf-found" role="listbox" className="found">
          {found.map((e, i) => (
            <button key={e.id} id={`wf-found-${i}`} type="button" role="option" tabIndex={-1} aria-selected={i === at} className={i === at ? 'on' : ''} onMouseEnter={() => setAt(i)} onClick={() => pick(i)}>
              <span dir="auto">{exerciseName(e)}</span>
            </button>
          ))}
          {own && (
            <button id={`wf-found-${found.length}`} type="button" role="option" tabIndex={-1} aria-selected={at === found.length} className={at === found.length ? 'on' : ''} onMouseEnter={() => setAt(found.length)} onClick={() => pick(found.length)}>
              {t('Add “{name}”', { name: own })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
