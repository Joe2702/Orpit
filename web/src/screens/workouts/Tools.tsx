import React, { useRef, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { useGym, useGymActions } from '../../lib/useGym';
import { barSizes, guessCategory, myBar, oneRepMax, parseNum, plain, repTable, toKg, unitName, warmups } from '../../lib/gym';
import { readExport, type Imported } from '../../lib/gymImport';
import { forgetPast } from '../../lib/pastWorkouts';
import { chip, Pressable, SectionLabel, Segmented, toggleKnob, toggleTrack } from '../../ui';
import { date, num, t, tData, tn } from '../../i18n';
import { restText } from './BlocksEditor';
import { PlateView } from './Plates';
import { Button, CARD, FieldLabel, Head, INPUT, Page, Row, Trophy } from './bits';

type Tool = 'plates' | 'warm' | 'max';

/** The sums people do in their head between sets. */
export function WTools() {
  const { screenData } = useStore();
  const { f } = useGym();
  const [tool, setTool] = useState<Tool>(screenData?.tool ?? 'plates');
  const [w, setW] = useState(f.unit === 'lb' ? '225' : '100');
  const [reps, setReps] = useState('5');
  const heavy = parseNum(w) ?? 0;
  const count = Math.round(parseNum(reps) ?? 0);
  const bar = myBar(f);
  const max = oneRepMax(heavy, count);
  const table = (rows: { a: string; b: string }[]) => (
    <div style={{ ...CARD, marginTop: 16 }}>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', minHeight: 44, padding: '8px 16px', borderBottom: i === rows.length - 1 ? 'none' : '1px solid var(--hairline)', fontSize: 'var(--t-body)', fontVariantNumeric: 'tabular-nums' }}>
          <span style={{ flex: 1, color: 'var(--text2)' }}>{r.a}</span>
          <b style={{ fontWeight: 600, color: 'var(--text)' }}>{r.b}</b>
        </div>
      ))}
    </div>
  );
  const kg = (v: number) => `${plain(v, 1)} ${unitName(f.unit)}`;
  return (
    <Page>
      <Head title={t('Calculators')} />
      <Segmented options={[{ value: 'plates', label: t('Plates') }, { value: 'warm', label: t('Warm-up') }, { value: 'max', label: t('One-rep max') }]} value={tool} onChange={setTool} label={t('Calculator')} style={{ marginBottom: 20 }} />
      {tool === 'plates' && <PlateView />}
      {tool === 'warm' && (
        <>
          <FieldLabel htmlFor="t-w">{t('The weight you’re working up to, {unit}', { unit: unitName(f.unit) })}</FieldLabel>
          <input id="t-w" value={w} onChange={(e) => setW(e.target.value)} onFocus={(e) => e.target.select()} inputMode="decimal" maxLength={7} style={INPUT} />
          {heavy > bar ? table(warmups(heavy, bar, f.unit).map((s, i) => ({ a: t('Set {n}', { n: num(i + 1) }), b: `${kg(s.weight)} × ${num(s.reps)}` }))) : <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 16 }}>{t('That’s light enough to start with.')}</div>}
        </>
      )}
      {tool === 'max' && (
        <>
          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <FieldLabel htmlFor="t-m">{t('Weight')}, {unitName(f.unit)}</FieldLabel>
              <input id="t-m" value={w} onChange={(e) => setW(e.target.value)} onFocus={(e) => e.target.select()} inputMode="decimal" maxLength={7} style={INPUT} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <FieldLabel htmlFor="t-r">{t('Reps')}</FieldLabel>
              <input id="t-r" value={reps} onChange={(e) => setReps(e.target.value)} onFocus={(e) => e.target.select()} inputMode="numeric" maxLength={2} style={INPUT} />
            </div>
          </div>
          {max > 0 ? table(repTable(max).map((r) => ({ a: tn(r.reps, '{n} rep', '{n} reps'), b: kg(r.weight) }))) : <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 16 }}>{t('Type a weight and 1 to 12 reps. Past 12 the guess isn’t worth much.')}</div>}
          {max > 0 && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, margin: '12px 4px 0' }}>{t('An estimate from the set you typed. Work up to it with someone watching.')}</div>}
        </>
      )}
    </Page>
  );
}

/** How the person trains: their units, goal, rest, bar, and the habit a workout ticks. */
export function WSettings() {
  const { state, go, open, haptic } = useStore();
  const { f } = useGym();
  const { saveFitness } = useGymActions();
  const habit = state!.habits.find((h) => h.id === f.habitId);
  const flip = (label: string, sub: string, key: 'sound' | 'awake', last: boolean) => (
    <Pressable block role="switch" aria-checked={f[key]} onClick={() => (haptic(8), saveFitness({ [key]: !f[key] }))} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: last ? 'none' : '1px solid var(--hairline)', cursor: 'pointer' }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{label}</span>
        <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 }}>{sub}</span>
      </span>
      <span style={toggleTrack(f[key])}><span style={toggleKnob(f[key])} /></span>
    </Pressable>
  );
  return (
    <Page>
      <Head title={t('Workout settings')} />
      <FieldLabel>{t('Weights in')}</FieldLabel>
      <Segmented options={[{ value: 'kg', label: t('Kilograms') }, { value: 'lb', label: t('Pounds') }]} value={f.unit} onChange={(unit) => saveFitness({ unit, bar: unit === 'lb' ? toKg(45, 'lb') : 20 })} label={t('Weights in')} style={{ marginBottom: 20 }} />
      <FieldLabel>{t('Distances in')}</FieldLabel>
      <Segmented options={[{ value: 'km', label: t('Kilometres') }, { value: 'mi', label: t('Miles') }]} value={f.dist} onChange={(dist) => saveFitness({ dist })} label={t('Distances in')} style={{ marginBottom: 20 }} />
      <FieldLabel>{t('Workouts a week you’re aiming for')}</FieldLabel>
      <Segmented options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: n, label: num(n) }))} value={f.goal} onChange={(goal) => saveFitness({ goal })} label={t('Workouts a week you’re aiming for')} style={{ marginBottom: 20 }} />

      <div style={{ ...CARD, marginBottom: 20 }}>
        <Row label={t('Rest after each set')} value={restText(f.rest)} onClick={() => open('wmenu', { title: t('Rest after each set'), sub: t('A set of heavy squats wants three minutes. A curl wants one.'), items: [0, 30, 45, 60, 90, 120, 150, 180, 240, 300].map((n) => ({ label: restText(n), on: f.rest === n, onPick: () => saveFitness({ rest: n }) })) })} />
        <Row label={t('Your bar')} value={`${plain(myBar(f))} ${unitName(f.unit)}`} onClick={() => open('wmenu', { title: t('Your bar'), sub: t('What the empty bar weighs, for plates and warm-ups.'), items: barSizes(f.unit).map((b) => ({ label: `${plain(b)} ${unitName(f.unit)}`, on: myBar(f) === b, onPick: () => saveFitness({ bar: toKg(b, f.unit) }) })) })} />
        {flip(t('Sound when a rest ends'), t('Two soft notes, and a buzz.'), 'sound', false)}
        {flip(t('Keep the screen on'), t('Only while a workout is open.'), 'awake', true)}
      </div>

      <div style={{ ...CARD, marginBottom: 20 }}>
        <Row
          label={t('Tick a habit when I train')}
          sub={t('Finishing one checks it off')}
          value={habit ? tData(habit.name) : t('None')}
          onClick={() => open('wmenu', { title: t('Tick a habit when I train'), items: [{ label: t('None'), on: !habit, onPick: () => saveFitness({ habitId: null }) }, ...state!.habits.map((h) => ({ label: tData(h.name), on: h.id === f.habitId, onPick: () => saveFitness({ habitId: h.id }) }))] })}
        />
        <Row label={t('Workout types')} value={num(state!.wCats.length)} onClick={() => open('wcats')} />
        <Row last label={t('Import from Hevy or Strong')} onClick={() => go('wimport')} />
      </div>
    </Page>
  );
}

const BATCH = 200;

/** Years of training from another app, read on the phone from the file it exports. */
export function WImport() {
  const { go, applyState, haptic } = useStore();
  const { f, custom, state } = useGym();
  const [unit, setUnit] = useState(f.unit);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<number | null>(null);
  const [done, setDone] = useState<{ added: number; skipped: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const found: Imported | null = React.useMemo(() => (file ? readExport(file.text, { unit, dist: f.dist }, custom) : null), [file, unit, f.dist, custom]);
  // Only an old Strong file leaves the units out.
  const asks = !!file && !!found && found.from === 'Strong' && !/weight unit|weight \((kg|lb)/i.test(file.text.slice(0, 400));

  const choose = async (x: File | undefined) => {
    setError('');
    setDone(null);
    if (!x) return;
    if (x.size > 30 * 1024 * 1024) return setError(t('That file is too big to be a workout export.'));
    const text = await x.text().catch(() => '');
    if (!readExport(text, { unit, dist: f.dist }, custom)) {
      setFile(null);
      return setError(t('That doesn’t look like a file from Hevy or Strong. It ends in .csv.'));
    }
    setFile({ name: x.name, text });
  };

  const bring = async () => {
    if (!found || sent != null) return;
    haptic();
    const known = [...(custom ?? []), ...found.exercises];
    const all = found.workouts.map((w) => ({ ...w, catId: guessCategory(w.sets ?? [], state.wCats, known) }));
    let added = 0;
    let skipped = 0;
    setSent(0);
    try {
      for (let i = 0; i < all.length; i += BATCH) {
        const r = await api.importWorkouts({ workouts: all.slice(i, i + BATCH), exercises: i === 0 ? found.exercises : [] });
        added += r.added;
        skipped += r.skipped;
        applyState(r.state);
        setSent(Math.min(all.length, i + BATCH));
      }
      forgetPast();
      haptic([14, 70, 28]);
      setDone({ added, skipped });
      setFile(null);
    } catch (e) {
      setError(added ? t('{n} came in, then the connection dropped. Try again and it carries on from there.', { n: num(added) }) : e instanceof Error && e.message ? e.message : t('Couldn’t reach Orpit just now. Try again in a moment.'));
    } finally {
      setSent(null);
    }
  };

  const step = (n: number, text: React.ReactNode) => (
    <div style={{ display: 'flex', gap: 12, padding: '8px 0', fontSize: 'var(--t-sub)', color: 'var(--text)', lineHeight: 1.45 }}>
      <span aria-hidden style={{ width: 24, height: 24, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface2)', fontSize: 'var(--t-foot)', fontWeight: 700, color: 'var(--text2)' }}>{num(n)}</span>
      <span style={{ minWidth: 0 }}>{text}</span>
    </div>
  );

  return (
    <Page>
      <Head title={t('Bring in workouts')} sub={t('From Hevy or Strong')} />
      {done ? (
        <div role="status" style={{ ...CARD, padding: '28px 20px', textAlign: 'center' }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}><Trophy size={36} /></div>
          <div style={{ fontSize: 'var(--t-title3)', fontWeight: 700, color: 'var(--text)' }}>{tn(done.added, '{n} workout came in', '{n} workouts came in')}</div>
          {done.skipped > 0 && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8 }}>{tn(done.skipped, '{n} was already here and was left alone.', '{n} were already here and were left alone.')}</div>}
          <Button style={{ marginTop: 20 }} label={t('See them')} onClick={() => go('whistory')} />
        </div>
      ) : (
        <>
          <div style={{ ...CARD, padding: '8px 16px', marginBottom: 20 }}>
            {step(1, t('In Hevy: Profile, Settings, Export & Import Data, Export workouts. In Strong: Settings, Export Strong Data.'))}
            {step(2, t('Save the file to your phone.'))}
            {step(3, t('Choose it here. Sets, weights, reps and dates all come in, and nothing is added twice.'))}
          </div>
          <input ref={input} type="file" accept=".csv,text/csv,text/comma-separated-values,text/plain,application/csv,application/vnd.ms-excel" onChange={(e) => (void choose(e.target.files?.[0]), (e.target.value = ''))} aria-label={t('Choose the file')} style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }} tabIndex={-1} />
          {error && <div role="alert" style={{ ...CARD, padding: '12px 16px', marginBottom: 20, fontSize: 'var(--t-sub)', color: 'var(--danger)', lineHeight: 1.45 }}>{error}</div>}
          {found && file && (
            <>
              <SectionLabel>{t('From {app}', { app: found.from })}</SectionLabel>
              <div style={{ ...CARD, marginBottom: 20 }}>
                <Row label={t('Workouts')} value={num(found.workouts.length)} />
                <Row label={t('When')} value={[...new Set([found.workouts[0], found.workouts[found.workouts.length - 1]].map((w) => date(w.ts, { month: 'short', year: 'numeric' })))].join(' – ')} />
                <Row label={t('Sets')} value={num(found.workouts.reduce((a, w) => a + (w.sets?.length ?? 0), 0))} last={!found.exercises.length} />
                {found.exercises.length > 0 && <Row last label={t('Exercises added as your own')} sub={t('Orpit guesses their muscles. You can edit each one.')} value={num(found.exercises.length)} />}
              </div>
              {asks && (
                <>
                  <FieldLabel>{t('The weights in this file are in')}</FieldLabel>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
                    {(['kg', 'lb'] as const).map((u) => <Pressable key={u} aria-pressed={unit === u} onClick={() => setUnit(u)} style={{ ...chip(unit === u, 'var(--indigo)'), flex: 1, textAlign: 'center' }}>{u === 'kg' ? t('Kilograms') : t('Pounds')}</Pressable>)}
                  </div>
                </>
              )}
              <Button label={sent != null ? t('Bringing them in: {n} of {all}', { n: num(sent), all: num(found.workouts.length) }) : tn(found.workouts.length, 'Bring in {n} workout', 'Bring in {n} workouts')} onClick={bring} disabled={sent != null} style={{ marginBottom: 12 }} />
            </>
          )}
          <Button kind={found ? 'plain' : 'solid'} label={found ? t('Choose another file') : t('Choose the file')} onClick={() => input.current?.click()} disabled={sent != null} />
        </>
      )}
    </Page>
  );
}
