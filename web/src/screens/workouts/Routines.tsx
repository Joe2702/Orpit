import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store';
import { Hold } from '../../HoldMenu';
import { api, type RoutineBody } from '../../api';
import { useGym, useGymActions } from '../../lib/useGym';
import { useDraft, writeDraft } from '../../lib/gymStore';
import { asDone, inUnits, routineDraft, seal, toItems, touched } from '../../lib/gymDraft';
import { doneWith, isRoutine, lastDone, routineLine, routineMinutes, setText, clock } from '../../lib/gym';
import { findExercise, setName } from '../../lib/exercises';
import { PLANS, planItems, planLevel, planRoutines, planWhere } from '../../lib/plans';
import { isUnsynced, unsyncedMessage } from '../../lib/offline';
import { daysLabel, minutes, relInline } from '../../lib/format';
import { dayLetter, dayName, WEEK_STARTS_ON } from '../../lib/period';
import { StickySave } from '../../StickySave';
import { Reorderable } from '../../Reorderable';
import { Pressable, SectionLabel } from '../../ui';
import type { RoutineItem, WTemplate } from '../../types';
import { t, tData, tn } from '../../i18n';
import { BlocksEditor, SetBadge, setLabels } from './BlocksEditor';
import { nameFor, TypeChips } from './Finish';
import { Button, CARD, Chevron, Dots, ExerciseMark, FieldLabel, Head, INPUT, LINE, Nothing, Page, Plus, RoundButton, Row, WorkoutRow } from './bits';

const tidyDays = (d: string | null | undefined): string => (/^[01]{7}$/.test(d || '') ? d! : '0000000');
const planned = (r: Pick<WTemplate, 'days'>): boolean => tidyDays(r.days).includes('1');

/** Copying and deleting a routine, from its page or from the list. */
function useRoutineActions() {
  const { mutateOpt, haptic, confirm, showToast } = useStore();
  return {
    /** Resolves to whether it went. */
    remove: async (r: WTemplate): Promise<boolean> => {
      if (isUnsynced(r.id)) {
        showToast(unsyncedMessage());
        return false;
      }
      if (!(await confirm({ title: t('Delete this routine?'), message: t('Workouts you did with it stay.'), confirmLabel: t('Delete'), danger: true }))) return false;
      mutateOpt((s) => ({ ...s, wTemplates: s.wTemplates.filter((x) => x.id !== r.id) }), () => api.deleteRoutine(r.id), t('Routine deleted')).catch(() => {});
      return true;
    },
    copy: (r: WTemplate) => {
      haptic();
      const body: RoutineBody = { name: t('{name} (copy)', { name: tData(r.name) }), catId: r.catId, dur: r.dur, intensity: r.intensity, items: r.items ?? null, plan: r.plan ?? null, days: null, note: r.note ?? null };
      mutateOpt((s) => ({ ...s, wTemplates: [...s.wTemplates, { ...body, id: 'tmp_r' + Date.now() }] }), () => api.addRoutine(body), t('Routine copied')).catch(() => {});
    },
  };
}

/** Every routine, in the order they're done, each one tap from starting. */
export function WRoutines() {
  const { state, go, mutateOpt, haptic, open, confirm } = useStore();
  const { f, custom, workouts } = useGym();
  const { start } = useGymActions();
  const actions = useRoutineActions();
  const [moving, setMoving] = useState(false);
  const all = state!.wTemplates;
  const mine = all.filter(isRoutine);
  const quick = all.filter((r) => !isRoutine(r));
  const plans = [...new Set(mine.map((r) => r.plan || ''))];

  const save = (ids: string[]) => {
    const order = [...ids, ...all.map((r) => r.id).filter((id) => !ids.includes(id))];
    mutateOpt((s) => ({ ...s, wTemplates: order.flatMap((id) => s.wTemplates.find((r) => r.id === id) ?? []) }), () => api.reorderRoutines(order)).catch(() => {});
  };
  const removeQuick = async (r: WTemplate) => {
    if (!(await confirm({ title: t('Delete this preset?'), confirmLabel: t('Delete'), danger: true }))) return;
    mutateOpt((s) => ({ ...s, wTemplates: s.wTemplates.filter((x) => x.id !== r.id) }), () => api.deleteRoutine(r.id), t('Preset deleted')).catch(() => {});
  };

  const card = (r: WTemplate) => {
    const last = lastDone(r, workouts);
    const c = state!.wCats.find((x) => x.id === r.catId);
    return (
      <Hold
        items={() =>
          moving
            ? []
            : [
                { label: t('Start'), icon: 'play', run: () => start({ routine: r }) },
                { label: t('Edit'), icon: 'edit', run: () => go('wroutineEdit', { id: r.id }) },
                { label: t('Duplicate'), icon: 'copy', run: () => actions.copy(r) },
                { label: t('Delete'), icon: 'delete', danger: true, run: () => void actions.remove(r) },
              ]
        }
      >
      <div style={{ ...CARD, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px 4px 4px', paddingInline: '4px 12px' }}>
        <Pressable onClick={() => !moving && go('wroutine', { id: r.id })} className="pressRow" style={{ flex: 1, minWidth: 0, display: 'block', padding: '12px 12px', borderRadius: 'calc(var(--r-md) * var(--sq))', textAlign: 'start', cursor: 'pointer' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span aria-hidden style={{ width: 12, height: 12, borderRadius: 4, flex: 'none', background: `var(--${c?.color || 'coral'})` }} />
            <span dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{tData(r.name)}</span>
          </span>
          <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4, ...LINE }}>{routineLine(r, custom)}</span>
          <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, ...LINE }}>
            {[minutes(routineMinutes(r, workouts, f.rest)), planned(r) ? daysLabel(tidyDays(r.days)) : '', last ? t('last done {when}', { when: relInline(last.ts) }) : ''].filter(Boolean).join(' · ')}
          </span>
        </Pressable>
        {!moving && (
          <Pressable onClick={() => start({ routine: r })} aria-label={t('Start {name}', { name: tData(r.name) })} className="press92" style={{ height: 44, padding: '0 16px', flex: 'none', borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb, var(--indigo) 12%, transparent)', color: 'var(--indigo)', fontSize: 'var(--t-foot)', fontWeight: 700, cursor: 'pointer' }}>{t('Start')}</Pressable>
        )}
      </div>
      </Hold>
    );
  };

  return (
    <Page>
      <Head title={t('Routines')} action={<RoundButton label={t('New routine')} onClick={() => go('wroutineEdit')}><Plus /></RoundButton>} />
      {!mine.length ? (
        <Nothing title={t('No routines yet')} body={t('A routine is a workout you do again: its exercises, sets and rests, ready to start in one tap.')}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Button label={t('Choose a ready-made plan')} onClick={() => go('wplans')} />
            <Button kind="plain" label={t('Make your own')} onClick={() => go('wroutineEdit')} />
          </div>
        </Nothing>
      ) : (
        <>
          {mine.length > 1 && <SectionLabel action={{ label: moving ? t('Done') : t('Change order'), onClick: () => (haptic(8), setMoving(!moving)) }}>{moving ? t('Hold and drag') : t('Done in this order')}</SectionLabel>}
          {moving ? (
            <Reorderable editing items={mine.map((r) => ({ id: r.id, node: <div style={{ paddingBottom: 12 }}>{card(r)}</div> }))} onReorder={save} handleTop={24} />
          ) : (
            plans.map((p) => (
              <div key={p || 'own'} style={{ marginBottom: 8 }}>
                {plans.length > 1 && <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', margin: '8px 4px 8px' }}>{p ? tData(p) : t('Your own')}</div>}
                {mine.filter((r) => (r.plan || '') === p).map((r) => <div key={r.id} style={{ marginBottom: 12 }}>{card(r)}</div>)}
              </div>
            ))
          )}
          <Button kind="plain" label={t('Ready-made plans')} onClick={() => go('wplans')} />
        </>
      )}
      {quick.length > 0 && (
        <div style={{ marginTop: 28 }}>
          <SectionLabel>{t('Quick presets')}</SectionLabel>
          <div style={CARD}>
            {quick.map((r, i) => (
              <Row
                key={r.id}
                last={i === quick.length - 1}
                label={tData(r.name)}
                sub={[minutes(r.dur), r.intensity ? tData(r.intensity) : ''].filter(Boolean).join(' · ')}
                onClick={() => open('wmenu', { title: tData(r.name), sub: t('A type and a length, with no exercises. It’s offered when you log a workout.'), items: [{ label: t('Add exercises'), onPick: () => go('wroutineEdit', { id: r.id }) }, { label: t('Delete'), danger: true, onPick: () => removeQuick(r) }] })}
              />
            ))}
          </div>
        </div>
      )}
    </Page>
  );
}

/** What an exercise in a routine asks for: "3 × 8 · 60 kg", or its sets one by one when they differ. */
function Targets({ i, f, custom }: { i: RoutineItem; f: Parameters<typeof setText>[2]; custom: Parameters<typeof findExercise>[1] }) {
  const kind = findExercise(i, custom)?.kind ?? (i.sets.some((s) => s.m) ? 'cardio' : i.sets.some((s) => s.s) ? 'time' : 'weight');
  const labels = setLabels(i.sets);
  const text = (s: RoutineItem['sets'][number]) => {
    if (!s.reps && !s.weight && !s.s && !s.m) return t('as many as you can');
    return setText({ reps: s.reps || 0, weight: s.reps ? s.weight : null, s: s.s, m: s.m }, kind, f);
  };
  const same = i.sets.every((s) => !s.k && text(s) === text(i.sets[0]));
  if (same) return <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}><bdi>{tn(i.sets.length, '{n} set', '{n} sets')} · {text(i.sets[0])}</bdi></span>;
  return (
    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 4 }}>
      {i.sets.map((s, n) => (
        <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>
          <SetBadge label={labels[n]} k={s.k} size={20} />
          <bdi>{text(s)}</bdi>
        </span>
      ))}
    </span>
  );
}

function Items({ items, onOpen }: { items: RoutineItem[]; onOpen?: (key: string) => void }) {
  const { f, custom } = useGym();
  return (
    <div style={CARD}>
      {items.map((i, n) => {
        const e = findExercise(i, custom);
        const body = (
          <>
            <ExerciseMark equip={e?.equip} kind={e?.kind} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span dir="auto" className="own-line" style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{setName(i, custom)}</span>
              <Targets i={i} f={f} custom={custom} />
              {(i.ss || i.note || i.rest != null) && <span dir="auto" className="own-text" style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{[i.ss ? t('Superset {n}', { n: i.ss }) : '', i.rest != null && e?.kind !== 'cardio' ? t('Rest {time}', { time: i.rest ? clock(i.rest) : t('Off') }) : '', i.note || ''].filter(Boolean).join(' · ')}</span>}
            </span>
          </>
        );
        const style = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: n === items.length - 1 ? 'none' : '1px solid var(--hairline)', textAlign: 'start' } as const;
        return e && onOpen ? <Pressable block key={n} onClick={() => onOpen(e.id)} className="pressRow" style={{ ...style, cursor: 'pointer' }}>{body}<Chevron /></Pressable> : <div key={n} style={style}>{body}</div>;
      })}
    </div>
  );
}

/** One routine: what's in it, how it's gone, and the button that starts it. */
export function WRoutine() {
  const { state, screenData, go, back, open } = useStore();
  const { f, workouts, custom, history } = useGym();
  const { start, logPast } = useGymActions();
  const actions = useRoutineActions();
  // Just made, its stand-in id is replaced by the server's; its name finds it then.
  const r = state!.wTemplates.find((x) => x.id === screenData?.id) ?? [...state!.wTemplates].reverse().find((x) => screenData?.name && x.name === screenData.name);
  if (!r)
    return (
      <Page>
        <Head title={t('Routine')} />
        <Nothing title={t('This routine isn’t here any more')} />
      </Page>
    );
  const done = workouts.filter((w) => doneWith(w, r)).sort((a, b) => b.ts - a.ts);
  const del = async () => {
    if (await actions.remove(r)) back();
  };
  const copy = () => {
    actions.copy(r);
    go('wroutines');
  };
  return (
    <Page>
      <Head
        title={tData(r.name)}
        sub={[r.plan ? tData(r.plan) : '', minutes(routineMinutes(r, workouts, f.rest)), planned(r) ? daysLabel(tidyDays(r.days)) : ''].filter(Boolean).join(' · ')}
        action={<RoundButton label={t('Options')} onClick={() => open('wmenu', { title: tData(r.name), items: [{ label: t('Edit'), onPick: () => go('wroutineEdit', { id: r.id }) }, { label: t('Make a copy'), onPick: copy }, { label: t('Log it as already done'), onPick: () => logPast({ ...routineDraft(r, f, custom), editId: null, routineId: r.id, note: '', days: undefined, dur: String(routineMinutes(r, workouts, f.rest)), blocks: asDone(r.items || [], history, f, custom) }) }, { label: t('Delete'), danger: true, onPick: del }] })}><Dots /></RoundButton>}
      />
      <Button label={t('Start')} onClick={() => start({ routine: r })} style={{ marginBottom: 20 }} />
      {r.note && <div dir="auto" className="own-text" style={{ ...CARD, padding: '12px 16px', marginBottom: 20, fontSize: 'var(--t-sub)', color: 'var(--text)', lineHeight: 1.5 }}>{r.note}</div>}
      <SectionLabel action={{ label: t('Edit'), onClick: () => go('wroutineEdit', { id: r.id }) }}>{t('Exercises')}</SectionLabel>
      {r.items?.length ? <Items items={r.items} onOpen={(key) => go('wexercise', { key })} /> : <Nothing title={t('No exercises in it yet')} />}
      {done.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <SectionLabel>{tn(done.length, 'Done {n} time', 'Done {n} times')}</SectionLabel>
          <div style={CARD}>{done.slice(0, 5).map((w, i, l) => <WorkoutRow key={w.id} w={w} f={f} custom={custom} last={i === l.length - 1} />)}</div>
        </div>
      )}
    </Page>
  );
}

export function WRoutineEdit() {
  const { state, screenData, go, back, confirm, haptic, showToast, mutateOpt, open } = useStore();
  const { f, custom, history } = useGym();
  const id: string | null = screenData?.id ?? null;
  const r = id ? state!.wTemplates.find((x) => x.id === id) : null;
  const d = useDraft('routine');
  const right = !!d && (d.editId ?? null) === id;
  useEffect(() => {
    if (!right || !d || !touched(d)) writeDraft('routine', seal(routineDraft(r ?? null, f, custom)));
    else writeDraft('routine', inUnits(d, f));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, f.unit, f.dist]);
  if (!d || !right) return null;
  const set = (patch: Partial<typeof d>) => writeDraft('routine', { ...d, ...patch });
  const days = tidyDays(d.days);
  const leave = async () => {
    if (touched(d) && !(await confirm({ title: t('Leave without saving?'), message: t('Your changes to this routine are lost.'), confirmLabel: t('Leave'), cancelLabel: t('Keep editing'), danger: true }))) return;
    writeDraft('routine', null);
    back();
  };
  const save = () => {
    if (!d.blocks.length) return showToast(t('Add an exercise first'));
    if (r && isUnsynced(r.id)) return showToast(unsyncedMessage());
    haptic();
    const items = toItems(d, f);
    const cat = state!.wCats.find((c) => c.id === d.catId);
    const body: RoutineBody = {
      name: d.name.trim() || (cat ? nameFor('', cat) : t('My routine')), catId: d.catId, intensity: r?.intensity ?? null, items, plan: d.plan ?? null, days: days.includes('1') ? days : null, note: d.note.trim() || null,
      dur: routineMinutes({ id: 'new', name: '', catId: null, dur: 30, intensity: null, items }, [], f.rest),
    };
    if (r) mutateOpt((s) => ({ ...s, wTemplates: s.wTemplates.map((x) => (x.id === r.id ? { ...x, ...body } : x)) }), () => api.editRoutine(r.id, body), t('Routine saved')).catch(() => {});
    else mutateOpt((s) => ({ ...s, wTemplates: [...s.wTemplates, { ...body, id: 'tmp_r' + Date.now() }] }), () => api.addRoutine(body), t('Routine saved')).catch(() => {});
    go('wroutine', { id: r?.id ?? null, name: body.name });
    writeDraft('routine', null);
  };
  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head title={r ? t('Edit routine') : t('New routine')} onBack={leave} />
      <FieldLabel htmlFor="wr-name">{t('Name')}</FieldLabel>
      <input id="wr-name" value={tData(d.name)} onChange={(e) => set({ name: e.target.value })} placeholder={t('e.g. Push day')} maxLength={60} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />
      <TypeChips value={d.catId} onChange={(c) => set({ catId: c })} onManage={() => open('wcats')} />
      <FieldLabel>{t('Days (optional)')}</FieldLabel>
      <div role="group" aria-label={t('Days (optional)')} style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
        {Array.from({ length: 7 }, (_, i) => (WEEK_STARTS_ON + i) % 7).map((i) => {
          const on = days[i] === '1';
          return (
            <Pressable key={i} aria-pressed={on} aria-label={dayName(i)} onClick={() => set({ days: [...days].map((x, n) => (n === i ? (x === '1' ? '0' : '1') : x)).join('') })} className="press92" style={{ flex: 1, height: 44, textAlign: 'center', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: on ? 'var(--indigo)' : 'var(--surface)', border: '1px solid var(--border)', color: on ? 'var(--on-accent)' : 'var(--text2)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer' }}>
              {dayLetter(i)}
            </Pressable>
          );
        })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, margin: '8px 0 20px' }}>{t('Today offers it on these days. With none, your routines come up in turn.')}</div>
      <FieldLabel>{t('Exercises')}</FieldLabel>
      <BlocksEditor slot="routine" mode="routine" draft={d} f={f} custom={custom} history={history} />
      <div style={{ height: 20 }} />
      <FieldLabel htmlFor="wr-note">{t('Note (optional)')}</FieldLabel>
      <input id="wr-note" value={d.note} onChange={(e) => set({ note: e.target.value })} placeholder={t('e.g. warm up 5 minutes first')} maxLength={500} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />
      <StickySave label={t('Save routine')} onClick={save} enabled={d.blocks.length > 0} bottom={16} />
    </Page>
  );
}

// ---- Ready-made plans ------------------------------------------------------------------

export function WPlans() {
  const { state, go } = useStore();
  const have = new Set(state!.wTemplates.map((r) => r.plan));
  return (
    <Page>
      <Head title={t('Plans')} sub={t('Ready to use, and yours to change')} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {PLANS.map((p) => (
          <Pressable block key={p.id} onClick={() => go('wplan', { id: p.id })} className="press99" style={{ ...CARD, display: 'flex', alignItems: 'center', gap: 12, padding: 16, textAlign: 'start', cursor: 'pointer' }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{tData(p.name)}</span>
                {have.has(p.name) && <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--success)' }}>{t('Added')}</span>}
              </span>
              <span style={{ display: 'block', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginTop: 4 }}>
                {[p.id === 'ppl' ? t('3 or 6 days a week') : tn(p.days, '{n} day a week', '{n} days a week'), planWhere(p), planLevel(p)].join(' · ')}
              </span>
              <span style={{ display: 'block', fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.45 }}>{p.about()}</span>
            </span>
            <Chevron />
          </Pressable>
        ))}
      </div>
    </Page>
  );
}

export function WPlan() {
  const { state, screenData, go, mutateOpt, haptic, confirm } = useStore();
  const { custom } = useGym();
  const { saveFitness } = useGymActions();
  const p = PLANS.find((x) => x.id === screenData?.id);
  const lists = useMemo(() => p?.routines.map((r) => ({ name: r.name, items: planItems(r) })) ?? [], [p]);
  if (!p) return null;
  const have = state!.wTemplates.some((r) => r.plan === p.name);
  const add = async () => {
    if (have && !(await confirm({ title: t('Add it again?'), message: t('You already have routines from this plan.'), confirmLabel: t('Add'), danger: false }))) return;
    haptic([14, 70, 28]);
    const routines = planRoutines(p, state!.wCats, custom);
    const at = Date.now();
    mutateOpt((s) => ({ ...s, wTemplates: [...s.wTemplates, ...routines.map((r, i) => ({ ...r, id: `tmp_r${at}_${i}` }))] }), () => api.addRoutines(routines), t('Added to your routines')).catch(() => {});
    if (!state!.profile.fitness?.goal) saveFitness({ goal: p.id === 'ppl' ? 3 : p.days });
    go('wroutines');
  };
  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head title={tData(p.name)} sub={[p.id === 'ppl' ? t('3 or 6 days a week') : tn(p.days, '{n} day a week', '{n} days a week'), planWhere(p)].join(' · ')} />
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text)', lineHeight: 1.5, marginBottom: 8 }}>{p.about()}</div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 20 }}>{t('Pick a weight you could lift two more times than asked. When every set is done, Orpit suggests a little more.')}</div>
      {lists.map((r) => (
        <div key={r.name} style={{ marginBottom: 20 }}>
          <SectionLabel>{tData(r.name)}</SectionLabel>
          <Items items={r.items} onOpen={(key) => go('wexercise', { key })} />
        </div>
      ))}
      <StickySave label={tn(p.routines.length, 'Add its {n} routine', 'Add its {n} routines')} onClick={add} bottom={16} />
    </Page>
  );
}
