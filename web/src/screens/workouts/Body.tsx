import React, { useMemo, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { useGym } from '../../lib/useGym';
import { MEASURES, measureKept, measureName, measureShown, measureText, measureUnit, parseNum, plain } from '../../lib/gym';
import { dayKey, fmtDate, moneySign, relLabel } from '../../lib/format';
import { addDays } from '../../lib/period';
import { ScrubChart } from '../../lib/ScrubChart';
import { StickySave } from '../../StickySave';
import { ChartCard, SectionLabel, Segmented } from '../../ui';
import type { BodyLog, BodyMeasure } from '../../types';
import { useSaved, useUnsaved } from '../../lib/unsaved';
import { date, t } from '../../i18n';
import { Button, CARD, FieldLabel, Head, INPUT, Nothing, Page, Plus, RoundButton, Row } from './bits';

const tsOf = (day: string): number => new Date(`${day}T12:00:00`).getTime();

/** Body weight and measurements over time. */
export function WBody() {
  const { state, go, screenData } = useStore();
  const { f } = useGym();
  const logs = useMemo(() => [...(state!.body ?? [])].sort((a, b) => (a.day < b.day ? 1 : -1)), [state]);
  const has = MEASURES.filter((m) => logs.some((l) => l.m[m] != null));
  const [picked, setPicked] = useState<BodyMeasure | null>(screenData?.m ?? null);
  const m = picked && has.includes(picked) ? picked : has[0] ?? 'weight';
  const [range, setRange] = useState<'3m' | 'year' | 'all'>('3m');
  const [scrub, setScrub] = useState<{ value: number; title: string } | null>(null);
  const [all, setAll] = useState(false);
  const from = range === '3m' ? addDays(Date.now(), -92) : range === 'year' ? addDays(Date.now(), -366) : 0;
  const of = (x: BodyMeasure) => logs.filter((l) => l.m[x] != null);
  const points = [...of(m)].reverse().filter((l) => tsOf(l.day) >= from).map((l) => ({ ts: tsOf(l.day), value: measureShown(m, l.m[m]!, f.unit), label: fmtDate(tsOf(l.day)), title: date(tsOf(l.day), { day: 'numeric', month: 'long', year: 'numeric' }) }));
  const say = (v: number) => `${plain(v, 1)}${m === 'fat' ? '%' : ` ${measureUnit(m, f.unit)}`}`;
  const change = (x: BodyMeasure): string | null => {
    const l = of(x);
    if (l.length < 2) return null;
    const by = measureShown(x, l[0].m[x]!, f.unit) - measureShown(x, l[1].m[x]!, f.unit);
    if (Math.abs(by) < 0.05) return t('no change');
    return `${moneySign(by > 0 ? '+' : '−')}${plain(Math.abs(by), 1)}`;
  };
  const last = points[points.length - 1];
  const first = points[0];

  return (
    <Page>
      <Head title={t('Body')} action={<RoundButton label={t('Add a measurement')} onClick={() => go('wbodyLog')}><Plus /></RoundButton>} />
      {!logs.length ? (
        <Nothing title={t('Nothing measured yet')} body={t('Weigh in once a week, at the same time of day, and the line tells you more than any single number.')}>
          <Button label={t('Add a measurement')} onClick={() => go('wbodyLog')} />
        </Nothing>
      ) : (
        <>
          {last ? (
            <ChartCard title={scrub?.title ?? measureName(m)} value={say(scrub?.value ?? last.value)} note={!scrub && points.length > 1 && last.value !== first.value ? t('{change} since {date}', { change: `${moneySign(last.value > first.value ? '+' : '−')}${say(Math.abs(last.value - first.value))}`, date: fmtDate(first.ts) }) : undefined}>
              {points.length > 1 ? <ScrubChart points={points} colorKey="area-workouts" height={150} label={t('{what}: {from} to {to}', { what: measureName(m), from: say(first.value), to: say(last.value) })} onScrub={(p) => setScrub(p)} /> : <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{t('Measure once more to see a line.')}</div>}
            </ChartCard>
          ) : (
            <Nothing title={t('Nothing in this time')} />
          )}
          <Segmented style={{ margin: '12px 0 20px' }} options={[{ value: '3m', label: t('3 months') }, { value: 'year', label: t('Year') }, { value: 'all', label: t('All time') }]} value={range} onChange={setRange} label={t('How far back')} />

          <SectionLabel>{t('Latest')}</SectionLabel>
          <div style={{ ...CARD, marginBottom: 20 }}>
            {has.map((x, i) => (
              <Row key={x} last={i === has.length - 1} label={measureName(x)} sub={relLabel(tsOf(of(x)[0].day))} value={<span><b style={{ color: 'var(--text)', fontWeight: 600 }}>{measureText(x, of(x)[0].m[x]!, f.unit)}</b>{change(x) ? <span style={{ marginInlineStart: 8 }}>{change(x)}</span> : null}</span>} onClick={() => setPicked(x)} chevron={false} />
            ))}
          </div>

          <SectionLabel>{t('Days')}</SectionLabel>
          <div style={CARD}>
            {(all ? logs : logs.slice(0, 10)).map((l, i, list) => (
              <Row key={l.day} last={i === list.length - 1} label={relLabel(tsOf(l.day))} sub={MEASURES.filter((x) => l.m[x] != null).map((x) => `${measureName(x)} ${measureText(x, l.m[x]!, f.unit)}`).join(' · ')} onClick={() => go('wbodyLog', { day: l.day })} />
            ))}
          </div>
          {!all && logs.length > 10 && <Button kind="plain" style={{ marginTop: 12 }} label={t('Show all {n}', { n: logs.length })} onClick={() => setAll(true)} />}
        </>
      )}
    </Page>
  );
}

/** A day's weight and measurements. Only what's filled in is kept. */
export function WBodyLog() {
  const { state, screenData, back, mutateOpt, haptic, showToast, confirm } = useStore();
  const { f } = useGym();
  const [day, setDay] = useState<string>(screenData?.day ?? dayKey());
  const logs = state!.body ?? [];
  const typed = (d: string) => {
    const l = logs.find((x) => x.day === d);
    return Object.fromEntries(MEASURES.map((m) => [m, l?.m[m] != null ? String(measureShown(m, l.m[m]!, f.unit)) : ''])) as Record<BodyMeasure, string>;
  };
  const [v, setV] = useState(() => typed(day));
  /** What was filled in here, and isn't kept yet. */
  const mine = () => {
    const kept = typed(day);
    return Object.fromEntries(MEASURES.filter((m) => v[m].trim() !== kept[m]).map((m) => [m, v[m]]));
  };
  useUnsaved([mine()]);
  const saved = useSaved();
  const [more, setMore] = useState(() => MEASURES.slice(2).some((m) => logs.some((l) => l.m[m] != null)));
  const before = (m: BodyMeasure): string => {
    const l = logs.filter((x) => x.m[m] != null && x.day < day).sort((a, b) => (a.day < b.day ? 1 : -1))[0];
    return l ? plain(measureShown(m, l.m[m]!, f.unit), 1) : '–';
  };
  const had = logs.find((l) => l.day === day);
  const filled = MEASURES.some((m) => parseNum(v[m]) != null);
  const RANGE: Record<BodyMeasure, [number, number]> = { weight: [1, 700], fat: [1, 80], neck: [5, 150], shoulders: [20, 300], chest: [20, 300], waist: [20, 300], hips: [20, 300], arm: [5, 150], thigh: [10, 200], calf: [5, 150] };
  const save = () => {
    const m: BodyLog['m'] = {};
    const old = typed(day);
    for (const x of MEASURES) {
      const n = parseNum(v[x]);
      if (n == null || n === 0) continue;
      // Left as it was: the exact figure stays, not one rounded for show.
      const kept = had?.m[x] != null && v[x] === old[x] ? had.m[x]! : measureKept(x, n, f.unit);
      if (kept < RANGE[x][0] || kept > RANGE[x][1]) return showToast(t('Check {what}: that number looks wrong', { what: measureName(x) }));
      m[x] = kept;
    }
    haptic();
    mutateOpt((s) => ({ ...s, body: [...(s.body ?? []).filter((l) => l.day !== day), { day, m }] }), () => api.saveBody(day, m), t('Saved')).catch(() => {});
    saved();
    back();
  };
  const del = async () => {
    if (!(await confirm({ title: t('Delete this day’s measurements?'), confirmLabel: t('Delete'), danger: true }))) return;
    mutateOpt((s) => ({ ...s, body: (s.body ?? []).filter((l) => l.day !== day) }), () => api.deleteBody(day), t('Deleted')).catch(() => {});
    saved();
    back();
  };
  const field = (m: BodyMeasure) => (
    <div key={m} style={{ minWidth: 0 }}>
      <FieldLabel htmlFor={`b-${m}`}>{measureName(m)}, {measureUnit(m, f.unit)}</FieldLabel>
      <input id={`b-${m}`} value={v[m]} onChange={(e) => setV({ ...v, [m]: e.target.value })} onFocus={(e) => e.target.select()} inputMode="decimal" maxLength={6} placeholder={before(m)} style={INPUT} />
    </div>
  );
  return (
    <Page style={{ paddingBottom: 0 }}>
      <Head title={t('Measurements')} />
      <FieldLabel htmlFor="b-day">{t('Day')}</FieldLabel>
      <input
        id="b-day"
        type="date"
        value={day}
        max={dayKey()}
        onChange={(e) => {
          if (!e.target.value) return;
          setDay(e.target.value);
          // Picking the day last keeps the figures already typed.
          setV({ ...typed(e.target.value), ...mine() });
        }}
        style={{ ...INPUT, marginBottom: 20 }}
      />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '20px 12px', marginBottom: 20 }}>
        {MEASURES.slice(0, more ? undefined : 2).map(field)}
      </div>
      {!more && <Button kind="plain" icon={<Plus />} label={t('Waist, arms and the rest')} onClick={() => setMore(true)} style={{ marginBottom: 20 }} />}
      {had && <Button kind="danger" label={t('Delete this day')} onClick={del} style={{ marginBottom: 12 }} />}
      <StickySave label={t('Save')} onClick={save} enabled={filled} bottom={16} />
    </Page>
  );
}
