import React, { useMemo, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { useGym } from '../../lib/useGym';
import { changeDraft, useDraft, type Slot } from '../../lib/gymStore';
import { blockOf, uid, withLast } from '../../lib/gymDraft';
import { equipName, MUSCLES, muscleName, recordName, recordsOf, recordValue, setText, type RecordKind, type Session, fromKg, fromMetres, clock, plain, unitName, distName, recordKinds } from '../../lib/gym';
import { allExercises, exerciseName, exerciseTip, findExercise, normName, searchExercises, type Equipment, type Exercise, type ExKind } from '../../lib/exercises';
import { addDays } from '../../lib/period';
import { fmtDate, moneySign, relLabel } from '../../lib/format';
import { ScrubChart } from '../../lib/ScrubChart';
import { chip, ChartCard, Pressable, SectionLabel, Segmented } from '../../ui';
import { StickySave } from '../../StickySave';
import type { CustomExercise } from '../../types';
import { date, num, t, tn } from '../../i18n';
import { useSaved, useUnsaved } from '../../lib/unsaved';
import { BodyMap } from './BodyMap';
import { Button, CARD, ExerciseMark, FieldLabel, Head, INPUT, Nothing, Page, Plus, RoundButton, Row, Trophy } from './bits';

const EQUIPS: Equipment[] = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'kettlebell', 'band', 'other'];

/** One line in the library: a known exercise, or a name typed before there was one. */
interface Item {
  key: string;
  name: string;
  kind: ExKind;
  e?: Exercise;
  times: number;
}

function useItems(): { items: Item[]; recent: Item[] } {
  const { custom, history } = useGym();
  return useMemo(() => {
    const items: Item[] = allExercises(custom).map((e) => ({ key: e.id, name: exerciseName(e), kind: e.kind, e, times: history.get(e.id)?.length ?? 0 }));
    const known = new Set(items.map((i) => i.key));
    for (const [key, list] of history) {
      if (known.has(key)) continue;
      const s = list[0].sets[0];
      items.push({ key, name: s.ex, kind: s.m ? 'cardio' : s.s && !s.reps ? 'time' : list[0].heaviest ? 'weight' : 'body', times: list.length });
    }
    items.sort((a, b) => a.name.localeCompare(b.name));
    const by = new Map(items.map((i) => [i.key, i]));
    // The history map is in order of last done, newest first.
    const recent = [...history.keys()].slice(0, 8).flatMap((k) => by.get(k) ?? []);
    return { items, recent };
  }, [custom, history]);
}

const words = (e: Exercise): string => `${muscleName(e.muscle)} ${equipName(e.equip)}`;
const under = (i: Item): string => (i.e ? `${muscleName(i.e.muscle)} · ${i.e.kind === 'cardio' ? t('Cardio') : equipName(i.e.equip)}` : t('Typed before'));

function Library({ onPick, onInfo, chosen, onNew }: { onPick: (i: Item) => void; onInfo?: (i: Item) => void; chosen?: string[]; onNew: (name: string) => void }) {
  const { open } = useStore();
  const { items, recent } = useItems();
  const [q, setQ] = useState('');
  const [muscle, setMuscle] = useState<string | null>(null);
  const [equip, setEquip] = useState<Equipment | null>(null);
  const found = useMemo(() => {
    const fits = items.filter((i) => (!muscle || i.e?.muscle === muscle || i.e?.also.includes(muscle as never)) && (!equip || i.e?.equip === equip));
    if (muscle) fits.sort((a, b) => Number(b.e?.muscle === muscle) - Number(a.e?.muscle === muscle));
    if (!normName(q)) return fits;
    const typed = fits.filter((i) => !i.e && normName(i.name).includes(normName(q)));
    const by = new Map(fits.map((i) => [i.key, i]));
    return [...typed, ...searchExercises(fits.flatMap((i) => i.e ?? []), q, words).flatMap((e) => by.get(e.id) ?? [])];
  }, [items, q, muscle, equip]);
  const plainList = !normName(q) && !muscle && !equip;

  const row = (i: Item, last: boolean) => {
    const on = chosen?.includes(i.key);
    return (
      <div key={i.key} style={{ display: 'flex', alignItems: 'stretch', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
        <Pressable onClick={() => onPick(i)} aria-pressed={chosen ? !!on : undefined} className="pressRow" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', minHeight: 56, cursor: 'pointer' }}>
          <ExerciseMark equip={i.e?.equip} kind={i.kind} on={on} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span dir="auto" className="own-line" style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{i.name}</span>
            <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{under(i)}</span>
          </span>
          {i.times > 0 && <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', flex: 'none' }}>{tn(i.times, '{n} time', '{n} times')}</span>}
        </Pressable>
        {onInfo && (
          <Pressable onClick={() => onInfo(i)} aria-label={t('About {name}', { name: i.name })} className="press92" style={{ width: 48, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text3)', cursor: 'pointer' }}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }}><circle cx="10" cy="10" r="7.5" /><path d="M10 9.4v4.2M10 6.6v.1" /></svg>
          </Pressable>
        )}
      </div>
    );
  };
  const card = (list: Item[]) => <div style={CARD}>{list.map((i, n) => row(i, n === list.length - 1))}</div>;
  const filter = (label: string, on: boolean, onClick: () => void) => (
    <Pressable onClick={onClick} aria-pressed={on} style={{ ...chip(on, 'var(--indigo)'), display: 'flex', alignItems: 'center', gap: 4 }}>
      {label}
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M3 4.5l3 3 3-3" /></svg>
    </Pressable>
  );

  return (
    <>
      <label style={{ display: 'flex', alignItems: 'center', gap: 12, height: 48, padding: '0 16px', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', marginBottom: 12 }}>
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', flex: 'none' }}><circle cx="9" cy="9" r="5.5" /><path d="M13.5 13.5L17 17" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search exercises')} aria-label={t('Search exercises')} dir="auto" type="search" enterKeyHint="search" autoComplete="off" style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: 'var(--t-body)', color: 'var(--text)', fontFamily: 'inherit' }} />
      </label>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        {filter(muscle ? muscleName(muscle) : t('Any muscle'), !!muscle, () =>
          open('wmenu', { title: t('Muscle'), items: [{ label: t('Any muscle'), on: !muscle, onPick: () => setMuscle(null) }, ...[...MUSCLES, 'cardio'].map((m) => ({ label: muscleName(m), on: muscle === m, onPick: () => setMuscle(m) }))] })
        )}
        {filter(equip ? equipName(equip) : t('Any equipment'), !!equip, () =>
          open('wmenu', { title: t('Equipment'), items: [{ label: t('Any equipment'), on: !equip, onPick: () => setEquip(null) }, ...EQUIPS.map((m) => ({ label: equipName(m), on: equip === m, onPick: () => setEquip(m) }))] })
        )}
      </div>
      {plainList && recent.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <SectionLabel>{t('Recent')}</SectionLabel>
          {card(recent)}
        </div>
      )}
      {found.length > 0 && (
        <>
          {plainList && <SectionLabel>{t('All exercises')}</SectionLabel>}
          {card(found)}
        </>
      )}
      {!found.length && <Nothing title={t('No exercise like that')} body={t('Add it as your own and it keeps its history like the rest.')} />}
      <div style={{ marginTop: 16 }}>
        <Button kind="plain" icon={<Plus />} label={q.trim() ? t('Add “{name}” as your own', { name: q.trim() }) : t('Add your own exercise')} onClick={() => onNew(q.trim())} />
      </div>
    </>
  );
}

/** The library: every exercise, its history a tap away. */
export function WExercises() {
  const { go } = useStore();
  return (
    <Page>
      <Head title={t('Exercises')} action={<RoundButton label={t('Add your own exercise')} onClick={() => go('wexerciseEdit')}><Plus /></RoundButton>} />
      <Library onPick={(i) => go('wexercise', { key: i.key })} onNew={(name) => go('wexerciseEdit', { name })} />
    </Page>
  );
}

// What's ticked in the picker while a new exercise is being made, or one is
// being looked at, so coming back finds it as it was.
let held: string[] | null = null;

/** Choosing exercises for a workout or a routine: as many as wanted, in the order they're tapped. */
export function WPick() {
  const { go, back, screenData, haptic } = useStore();
  const { custom, history, f } = useGym();
  const { items } = useItems();
  const into = (screenData?.into ?? 'live') as Slot;
  const replace = screenData?.replace as string | undefined;
  const [chosen, setChosen] = useState<string[]>(() => {
    const was = held ?? [];
    held = null;
    return was;
  });
  const by = useMemo(() => new Map(items.map((i) => [i.key, i])), [items]);
  const blockFor = (key: string) => {
    const i = by.get(key);
    return blockOf(i?.e ? { id: i.e.id, name: exerciseName(i.e), kind: i.e.kind } : { name: i?.name ?? key, kind: i?.kind ?? 'weight' }, history, custom);
  };
  const add = (keys: string[]) => {
    haptic();
    changeDraft(into, (d) => {
      if (!replace) return { ...d, blocks: [...d.blocks, ...keys.map(blockFor)] };
      return {
        ...d,
        blocks: d.blocks.map((b) => {
          if (b.uid !== replace) return b;
          const next = blockFor(keys[0]);
          // As many sets as were planned, warm-ups included; the numbers are the new exercise's.
          return withLast({ ...next, uid: b.uid, rest: b.rest, ...(b.ss ? { ss: b.ss } : {}), sets: b.sets.map((s) => ({ uid: uid(), w: '', r: next.kind === b.kind ? s.r : '', s: '', m: '', ...(s.k ? { k: s.k } : {}) })) }, history, custom);
        }),
      };
    });
    back();
  };
  const pick = (i: Item) => {
    if (replace) return add([i.key]);
    haptic(8);
    setChosen((c) => (c.includes(i.key) ? c.filter((k) => k !== i.key) : [...c, i.key]));
  };
  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head title={replace ? t('Replace exercise') : t('Add exercises')} />
      <Library
        onPick={pick}
        chosen={replace ? undefined : chosen}
        onInfo={(i) => {
          held = chosen;
          go('wexercise', { key: i.key });
        }}
        onNew={(name) => {
          held = chosen;
          go('wexerciseEdit', { name, pick: true });
        }}
      />
      {!replace && <StickySave label={chosen.length ? tn(chosen.length, 'Add {n} exercise', 'Add {n} exercises') : t('Tap the ones you want')} onClick={() => add(chosen)} enabled={chosen.length > 0} bottom={16} />}
    </Page>
  );
}

// ---- One exercise ---------------------------------------------------------------------

type Metric = RecordKind;
const METRIC_LABEL = (k: Metric): string => (k === '1rm' ? t('One-rep max') : k === 'weight' ? t('Heaviest') : k === 'volume' ? t('Volume') : k === 'reps' ? t('Reps') : k === 'secs' ? t('Time') : t('Distance'));
const valueIn = (s: Session, k: Metric): number => (k === 'weight' ? s.heaviest : k === '1rm' ? s.best1rm : k === 'volume' ? s.volume : k === 'reps' ? s.maxReps : k === 'secs' ? s.secs : s.metres);

export function WExercise() {
  const { go, screenData, showToast } = useStore();
  const { f, custom, history } = useGym();
  const live = useDraft('live');
  const key: string = screenData?.key ?? '';
  const sessions = history.get(key) ?? [];
  const e = findExercise({ id: key, ex: '' }, custom) ?? (key.startsWith('n:') ? findExercise({ ex: key.slice(2) }, custom) : null);
  const name = e ? exerciseName(e) : sessions[0]?.sets[0]?.ex ?? t('Exercise');
  const kind: ExKind = e?.kind ?? (sessions.some((s) => s.metres) ? 'cardio' : sessions.some((s) => s.secs) ? 'time' : sessions.some((s) => s.heaviest) ? 'weight' : 'body');
  const kinds = recordKinds(kind, key).filter((k) => sessions.some((s) => valueIn(s, k) > 0));
  const [metric, setMetric] = useState<Metric | null>(null);
  const m: Metric = metric && kinds.includes(metric) ? metric : kinds.includes('1rm') ? '1rm' : kinds[0] ?? 'weight';
  const [range, setRange] = useState<'3m' | 'year' | 'all'>('3m');
  const [scrub, setScrub] = useState<{ value: number; title: string } | null>(null);
  const [all, setAll] = useState(false);
  const from = range === '3m' ? addDays(Date.now(), -92) : range === 'year' ? addDays(Date.now(), -366) : 0;
  const points = useMemo(
    () =>
      [...sessions]
        .reverse()
        .filter((s) => s.workout.ts >= from && valueIn(s, m) > 0)
        .map((s) => ({ ts: s.workout.ts, value: m === 'weight' || m === '1rm' || m === 'volume' ? fromKg(valueIn(s, m), f.unit) : m === 'metres' ? fromMetres(valueIn(s, m), f.dist) : valueIn(s, m), label: fmtDate(s.workout.ts), title: date(s.workout.ts, { day: 'numeric', month: 'long', year: 'numeric' }) })),
    [sessions, from, m, f]
  );
  const shown = (v: number): string => (m === 'secs' ? clock(v) : m === 'reps' ? tn(v, '{n} rep', '{n} reps') : m === 'metres' ? `${plain(v)} ${distName(f.dist)}` : m === 'volume' ? `${num(Math.round(v))} ${unitName(f.unit)}` : `${plain(v, 1)} ${unitName(f.unit)}`);
  const records = recordsOf(sessions, kind, key);
  const tip = e ? exerciseTip(e) : '';
  const last = points[points.length - 1];
  const first = points[0];

  return (
    <Page>
      <Head
        title={name}
        sub={e ? `${muscleName(e.muscle)}${e.kind === 'cardio' ? '' : ` · ${equipName(e.equip)}`}` : undefined}
        action={e?.custom ? <RoundButton label={t('Edit exercise')} onClick={() => go('wexerciseEdit', { id: e.id })}><svg width="18" height="18" viewBox="0 0 16 16" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M11 3l2.5 2.5L6 13l-3 .8.8-3L11 3Z" /></svg></RoundButton> : undefined}
      />

      {live && !live.blocks.some((b) => b.id === key) && (
        <Button
          style={{ marginBottom: 16 }}
          label={t('Add to your workout')}
          onClick={() => {
            changeDraft('live', (d) => ({ ...d, blocks: [...d.blocks, blockOf(e ? { id: e.id, name, kind: e.kind } : { name, kind }, history, custom)] }));
            showToast(t('Added'));
            go('wlive');
          }}
        />
      )}

      {points.length > 1 ? (
        <ChartCard title={scrub?.title ?? (kinds.length > 1 ? METRIC_LABEL(m) : recordName(m))} value={shown(scrub?.value ?? last.value)} note={!scrub && last.value !== first.value ? t('{change} since {date}', { change: `${moneySign(last.value > first.value ? '+' : '−')}${shown(Math.abs(last.value - first.value))}`, date: fmtDate(first.ts) }) : undefined}>
          <ScrubChart points={points} colorKey="area-workouts" height={140} label={t('{what} of {name}: {from} to {to}', { what: METRIC_LABEL(m), name, from: shown(first.value), to: shown(last.value) })} onScrub={(p) => setScrub(p)} />
        </ChartCard>
      ) : (
        points.length === 1 && <ChartCard title={METRIC_LABEL(m)} value={shown(last.value)} note={relLabel(last.ts)}><div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{t('Do it once more to see a line.')}</div></ChartCard>
      )}
      {sessions.length > 0 && !points.length && <Nothing title={t('Nothing in this time')} />}
      {sessions.length > 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, margin: '0 0 20px' }}>
          {kinds.length > 1 && <Segmented options={kinds.map((k) => ({ value: k, label: k === '1rm' ? t('Max') : METRIC_LABEL(k) }))} value={m} onChange={setMetric} label={t('What the chart shows')} />}
          <Segmented options={[{ value: '3m', label: t('3 months') }, { value: 'year', label: t('Year') }, { value: 'all', label: t('All time') }]} value={range} onChange={setRange} label={t('How far back')} />
        </div>
      )}

      {records.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <SectionLabel>{t('Records')}</SectionLabel>
          <div style={CARD}>
            {records.map((r, i) => (
              <Row key={r.kind} last={i === records.length - 1} icon={<Trophy size={20} />} label={recordName(r.kind)} sub={fmtDate(r.workout.ts)} value={<b style={{ color: 'var(--text)', fontWeight: 600 }}>{r.kind === '1rm' || !r.set ? recordValue(r, f) : setText(r.set, kind, f)}</b>} onClick={() => go('wsession', { id: r.workout.id, ts: r.workout.ts })} />
            ))}
          </div>
        </div>
      )}

      {(tip || e) && (
        <div style={{ marginBottom: 20 }}>
          <SectionLabel>{e?.custom ? t('Your note') : t('How to do it')}</SectionLabel>
          <div style={{ ...CARD, padding: 16 }}>
            {tip && <div dir="auto" className="own-text" style={{ fontSize: 'var(--t-sub)', color: 'var(--text)', lineHeight: 1.5 }}>{tip}</div>}
            {e && e.muscle !== 'cardio' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginTop: tip ? 16 : 0 }}>
                <div style={{ width: 132, flex: 'none' }}><BodyMap height={120} level={{ ...Object.fromEntries(e.also.map((x) => [x, 0.35])), [e.muscle]: 1 }} label={t('Muscles it works')} /></div>
                <div style={{ minWidth: 0, fontSize: 'var(--t-sub)', lineHeight: 1.5 }}>
                  <div style={{ fontWeight: 600, color: 'var(--text)' }}>{muscleName(e.muscle)}</div>
                  {e.also.length > 0 && <div style={{ color: 'var(--text2)' }}>{t('Also {muscles}', { muscles: e.also.map((x) => muscleName(x)).join(t(', ')) })}</div>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {sessions.length > 0 ? (
        <>
          <SectionLabel>{t('History')}</SectionLabel>
          <div style={CARD}>
            {(all ? sessions : sessions.slice(0, 8)).map((s, i, list) => (
              <Pressable block key={s.workout.id} onClick={() => go('wsession', { id: s.workout.id, ts: s.workout.ts })} className="pressRow" style={{ padding: '12px 16px', borderBottom: i === list.length - 1 ? 'none' : '1px solid var(--hairline)', cursor: 'pointer' }}>
                <span style={{ display: 'block', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', textAlign: 'start' }}>{relLabel(s.workout.ts)}</span>
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginTop: 4, fontSize: 'var(--t-foot)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>
                  {s.sets.map((x, n) => (
                    <bdi key={n} style={{ opacity: x.k === 'w' ? 0.6 : 1 }}>{setText(x, kind, f)}</bdi>
                  ))}
                </span>
              </Pressable>
            ))}
          </div>
          {!all && sessions.length > 8 && <Button kind="plain" style={{ marginTop: 12 }} label={t('Show all {n}', { n: sessions.length })} onClick={() => setAll(true)} />}
        </>
      ) : (
        <Nothing title={t('Not done yet')} body={t('Once you log it, its chart, records and every past set show here.')} />
      )}
    </Page>
  );
}

// ---- The person's own exercise ---------------------------------------------------------------

export function WExerciseEdit() {
  const { state, screenData, go, back, mutateOpt, haptic, confirm, showToast } = useStore();
  const editing: CustomExercise | undefined = state!.exercises?.find((x) => x.id === screenData?.id);
  const [name, setName] = useState<string>(editing?.name ?? screenData?.name ?? '');
  const [muscle, setMuscle] = useState<string>(editing?.muscle ?? 'chest');
  const [also, setAlso] = useState<string[]>(editing?.also ?? []);
  const [equip, setEquip] = useState<string>(editing?.equip ?? 'dumbbell');
  const [kind, setKind] = useState<string>(editing?.kind ?? 'weight');
  const [note, setNote] = useState(editing?.note ?? '');
  useUnsaved([name, note, muscle, also, equip, kind]);
  const saved = useSaved();
  const twin = findExercise({ ex: name }, state!.exercises);
  const taken = !!twin && twin.id !== editing?.id && !!name.trim();

  const save = () => {
    if (!name.trim() || taken) return;
    haptic();
    const e: CustomExercise = { id: editing?.id ?? `c_${uid()}`, name: name.trim(), muscle, also: also.filter((m) => m !== muscle), equip, kind, note: note.trim() || null };
    mutateOpt((s) => ({ ...s, exercises: [...(s.exercises ?? []).filter((x) => x.id !== e.id), e] }), () => api.saveExercise(e), editing ? t('Exercise saved') : t('Exercise added')).catch(() => {});
    saved();
    if (screenData?.pick) {
      held = [...(held ?? []), e.id];
      back();
    } else if (editing) back();
    else go('wexercise', { key: e.id });
  };
  const del = async () => {
    if (!editing || !(await confirm({ title: t('Delete this exercise?'), message: t('Sets you logged with it stay in your workouts.'), confirmLabel: t('Delete'), danger: true }))) return;
    mutateOpt((s) => ({ ...s, exercises: (s.exercises ?? []).filter((x) => x.id !== editing.id) }), () => api.deleteExercise(editing.id)).catch(() => {});
    showToast(t('Exercise deleted'));
    saved();
    go('wexercises');
  };
  const chips = (list: string[], on: (x: string) => boolean, label: (x: string) => string, pick: (x: string) => void) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
      {list.map((x) => (
        <Pressable key={x} aria-pressed={on(x)} onClick={() => pick(x)} style={chip(on(x), 'var(--indigo)')}>{label(x)}</Pressable>
      ))}
    </div>
  );
  const KINDS: [string, string][] = [['weight', t('Weight and reps')], ['body', t('Reps only')], ['time', t('Time')], ['cardio', t('Distance and time')]];

  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head title={editing ? t('Edit exercise') : t('New exercise')} />
      <FieldLabel htmlFor="ex-name">{t('Name')}</FieldLabel>
      <input id="ex-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Landmine press')} maxLength={60} dir="auto" aria-invalid={taken} style={INPUT} />
      <div role="alert" style={{ minHeight: 20, margin: '4px 0 12px', fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{taken ? t('That one is already in the library.') : ''}</div>
      <FieldLabel>{t('What you log for each set')}</FieldLabel>
      {chips(KINDS.map((k) => k[0]), (x) => kind === x, (x) => KINDS.find((k) => k[0] === x)![1], setKind)}
      <FieldLabel>{t('Main muscle')}</FieldLabel>
      {chips([...MUSCLES, 'cardio'], (x) => muscle === x, muscleName, setMuscle)}
      {muscle !== 'cardio' && (
        <>
          <FieldLabel>{t('Also works (optional)')}</FieldLabel>
          {chips(MUSCLES.filter((x) => x !== muscle), (x) => also.includes(x), muscleName, (x) => setAlso((a) => (a.includes(x) ? a.filter((y) => y !== x) : [...a, x].slice(-6))))}
        </>
      )}
      <FieldLabel>{t('Equipment')}</FieldLabel>
      {chips(EQUIPS, (x) => equip === x, equipName, setEquip)}
      <FieldLabel htmlFor="ex-note">{t('Note (optional)')}</FieldLabel>
      <input id="ex-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. seat on 4, elbows in')} maxLength={300} dir="auto" style={{ ...INPUT, marginBottom: 20 }} />
      {editing && <Button kind="danger" label={t('Delete exercise')} onClick={del} style={{ marginBottom: 12 }} />}
      <StickySave label={t('Save')} onClick={save} enabled={!!name.trim() && !taken} bottom={16} />
    </Page>
  );
}
