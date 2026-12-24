import React, { useMemo, useState } from 'react';
import { useStore, type Screen } from '../../store';
import { useData } from '../../hooks';
import { useGym, useGymActions } from '../../lib/useGym';
import { useDraft } from '../../lib/gymStore';
import { tally } from '../../lib/gymDraft';
import { clock, isRoutine, lastDone, measureText, MUSCLES, muscleName, muscleSets, nextRoutine, routineLine, routineMinutes, sleepStrength, volume, volumeText, weekCount, weekDays, weekStreak, workSets } from '../../lib/gym';
import { BarChart, Donut } from '../../lib/charts';
import { areaKey } from '../../lib/areas';
import { signedPct, vsPrevious } from '../../lib/chartMath';
import { listSep, minutes, relInline } from '../../lib/format';
import { addDays, bucketOf, dayLetter, daysBetween, startOfDay, startOfWeek, WEEK_STARTS_ON } from '../../lib/period';
import { ChartCard, Pressable, RangeSeg, SectionLabel, Segmented, Stat, StatRow } from '../../ui';
import { num, t, tData, tn } from '../../i18n';
import { BodyMap } from './BodyMap';
import { fillOf } from './History';
import { Button, CARD, Check, Chevron, Head, LINE, LineIcon, Page, Row, useNow, WorkoutRow } from './bits';

/** Workouts, whole: what to do next, how the week is going, and the way to everything else. */
export function Workouts() {
  const { go, open } = useStore();
  const { state, f, workouts, custom, history } = useGym();
  const { d } = useData();
  const P = d.period;
  const [metric, setMetric] = useState<'time' | 'weight' | 'sets'>('time');
  const inPeriod = useMemo(() => workouts.filter((w) => w.ts >= P.start && w.ts < P.end), [workouts, P.start, P.end]);
  const lifts = inPeriod.some((w) => w.sets?.length);
  const shown = lifts ? metric : 'time';
  const bars = useMemo(() => {
    if (shown === 'time') return d.wMinBuckets;
    const out: number[] = d.buckets.map(() => 0);
    for (const w of inPeriod) {
      const i = bucketOf(d.buckets, w.ts);
      if (i >= 0) out[i] += shown === 'weight' ? volume(w.sets) : workSets(w.sets);
    }
    return out.map((v, i) => (d.wMinBuckets[i] == null ? null : v));
  }, [shown, inPeriod, d.buckets, d.wMinBuckets]);
  const lifted = useMemo(() => inPeriod.reduce((a, w) => a + volume(w.sets), 0), [inPeriod]);
  const setCount = useMemo(() => inPeriod.reduce((a, w) => a + workSets(w.sets), 0), [inPeriod]);
  const weekSets = useMemo(() => {
    const from = addDays(Date.now(), -7);
    return muscleSets(workouts.filter((w) => w.ts >= from), custom);
  }, [workouts, custom]);
  const top = MUSCLES.filter((m) => weekSets[m]).sort((a, b) => weekSets[b] - weekSets[a]);
  const missed = MUSCLES.filter((m) => ['chest', 'lats', 'upperback', 'shoulders', 'quads', 'hamstrings', 'glutes'].includes(m) && !weekSets[m]);
  const sleep = useMemo(() => sleepStrength(state), [state]);
  const recent = useMemo(() => [...workouts].sort((a, b) => b.ts - a.ts).slice(0, 5), [workouts]);
  const weight = useMemo(() => [...(state.body ?? [])].filter((b) => b.m.weight != null).sort((a, b) => (a.day < b.day ? 1 : -1))[0], [state.body]);
  const routines = state.wTemplates.filter(isRoutine).length;

  const links: { label: string; icon: string; screen: Screen; value?: string }[] = [
    { label: t('Routines'), icon: 'M4 5h12M4 10h12M4 15h7', screen: 'wroutines', value: routines ? num(routines) : t('Make one') },
    { label: t('Exercises'), icon: 'M2.5 10h15M5 6v8M15 6v8M7.6 7.6v4.8M12.4 7.6v4.8', screen: 'wexercises' },
    { label: t('History'), icon: 'M4 5h12v11H4zM4 8.5h12M7.5 3v3M12.5 3v3', screen: 'whistory', value: workouts.length ? num(workouts.length + (workouts.length === state.workouts.length ? state.archive?.workouts ?? 0 : 0)) : undefined },
    { label: t('Records'), icon: 'M6 3h8v5a4 4 0 0 1-8 0V3ZM6 5H3.5c0 2.6 1 4 2.8 4.2M14 5h2.5c0 2.6-1 4-2.8 4.2M10 12v3M7 17h6', screen: 'wrecords', value: history.size ? tn(history.size, '{n} exercise', '{n} exercises') : undefined },
    { label: t('Muscles'), icon: 'M10 3v14M10 6c-2.5-1.5-5 0-5 3 0 2 1.5 3 1.5 5M10 6c2.5-1.5 5 0 5 3 0 2-1.5 3-1.5 5', screen: 'wmuscles' },
    { label: t('Body'), icon: 'M4 4h12v12H4zM7 8.5a3.6 3.6 0 0 1 6 0M10 9.5l1.2-1.6', screen: 'wbody', value: weight ? measureText('weight', weight.m.weight!, f.unit) : undefined },
    { label: t('Plans'), icon: 'M5 3h10v14l-5-3-5 3z', screen: 'wplans' },
    { label: t('Calculators'), icon: 'M5 3h10v14H5zM8 6.5h4M8 10h.1M12 10h.1M8 13.5h.1M12 13.5h.1', screen: 'wtools' },
    { label: t('Settings'), icon: 'M4 6h7M15 6h1M4 14h1M9 14h7M13 4v4M7 12v4', screen: 'wsettings', value: `${f.unit === 'lb' ? t('lb') : t('kg')} · ${f.dist === 'mi' ? t('mi') : t('km')}` },
  ];

  return (
    <Page>
      <Head title={t('Workouts')} />
      <StartCard />
      <WeekCard />

      <div data-tip="more" style={{ ...CARD, marginBottom: 24 }}>
        {links.map((l, i) => (
          <Row key={l.screen} last={i === links.length - 1} icon={<LineIcon d={l.icon} color="var(--area-workouts)" />} label={l.label} value={l.value} onClick={() => go(l.screen)} />
        ))}
      </div>

      {workouts.length > 0 && (
        <>
          <RangeSeg period={P} />
          <StatRow>
            <Stat value={d.wCount} label={tn(d.wCount, 'Session', 'Sessions')} />
            <Stat value={d.wAvg ? minutes(d.wAvg) : '—'} label={t('Avg session')} />
            {lifted > 0 ? <Stat value={volumeText(lifted, f.unit)} label={t('Lifted')} /> : <Stat value={d.wLongest ? minutes(d.wLongest) : '—'} label={t('Longest')} />}
          </StatRow>
          <ChartCard
            title={shown === 'time' ? t('Workout time') : shown === 'weight' ? t('Weight lifted') : t('Sets done')}
            value={shown === 'time' ? minutes(d.wTotalMin) : shown === 'weight' ? volumeText(lifted, f.unit) : num(setCount)}
            note={shown !== 'time' || d.compare.workouts == null ? P.caption : `${P.caption} · ${vsPrevious(P.range, P.offset, signedPct(d.compare.workouts))}`}
          >
            <BarChart buckets={d.buckets} values={bars} color={areaKey('workouts')} avg ghost={shown === 'time' ? d.ghost?.wMin : undefined} ghostLabel={d.ghost?.label} format={(v) => (shown === 'time' ? minutes(v) : shown === 'weight' ? volumeText(v, f.unit) : num(Math.round(v)))} />
            {lifts && <Segmented style={{ marginTop: 16 }} options={[{ value: 'time', label: t('Time') }, { value: 'weight', label: t('Weight') }, { value: 'sets', label: t('Sets') }]} value={shown} onChange={setMetric} label={t('What the chart shows')} />}
          </ChartCard>
        </>
      )}

      {top.length > 0 && (
        <ChartCard title={t('Muscles, last 7 days')} action={{ label: t('See all'), onClick: () => go('wmuscles') }}>
          <Pressable block onClick={() => go('wmuscles')} aria-label={t('Muscles, last 7 days')} style={{ display: 'flex', alignItems: 'center', gap: 16, textAlign: 'start', cursor: 'pointer' }}>
            <span style={{ width: 148, flex: 'none' }}><BodyMap height={140} level={fillOf(weekSets)} label={top.map((m) => muscleName(m)).join(listSep())} /></span>
            <span style={{ flex: 1, minWidth: 0 }}>
              {top.slice(0, 4).map((m) => (
                <span key={m} style={{ display: 'flex', gap: 8, padding: '4px 0', fontSize: 'var(--t-sub)' }}>
                  <span style={{ flex: 1, minWidth: 0, color: 'var(--text)', ...LINE }}>{muscleName(m)}</span>
                  <span style={{ color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>{num(Math.round(weekSets[m] * 2) / 2)}</span>
                </span>
              ))}
              {missed.length > 0 && missed.length < 5 && <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.4 }}>{t('Not trained: {muscles}', { muscles: missed.slice(0, 3).map((m) => muscleName(m)).join(listSep()) })}</span>}
            </span>
          </Pressable>
        </ChartCard>
      )}

      {sleep && (
        <div style={{ ...CARD, display: 'flex', alignItems: 'center', gap: 16, padding: 16, marginBottom: 12 }}>
          <span aria-hidden style={{ width: 44, height: 44, flex: 'none', borderRadius: '50%', background: 'color-mix(in srgb, var(--area-sleep) 14%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="22" height="22" viewBox="0 0 22 22" style={{ fill: 'none', stroke: 'var(--area-sleep)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M19 12.3A8 8 0 1 1 9.7 3a6.3 6.3 0 0 0 9.3 9.3Z" /></svg>
          </span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.3 }}>
              {Math.abs(sleep.pct) < 1 ? t('Sleep isn’t changing how much you lift') : sleep.pct > 0 ? t('You lift {pct}% more after 7 hours of sleep', { pct: num(Math.round(sleep.pct)) }) : t('You lift {pct}% less after 7 hours of sleep', { pct: num(Math.round(-sleep.pct)) })}
            </span>
            <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4 }}>{t('From {n} workouts with the night before logged.', { n: num(sleep.good + sleep.short) })}</span>
          </span>
        </div>
      )}

      {d.wTypeSegs.length > 0 && (
        <ChartCard title={t('By type')} action={{ label: t('Manage'), onClick: () => open('wcats') }}>
          {/* Wraps: with a large text size the legend drops under the ring
              instead of being squeezed to a sliver beside it. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            <div style={{ position: 'relative', width: 128, height: 128, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Donut segs={d.wTypeSegs} size={128} stroke={16} label={d.wTypeSegs.map((s) => `${tData(s.label)} ${tn(s.value, '{n} session', '{n} sessions')}`).join(listSep())} />
              <div style={{ position: 'absolute', textAlign: 'center' }}>
                <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.03em', color: 'var(--text)' }}>{d.wCount}</div>
                <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: -1 }}>{t('sessions')}</div>
              </div>
            </div>
            <div style={{ flex: '1 1 150px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {d.wTypeSegs.map((s) => (
                <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 3, flex: 'none', background: s.color }} />
                  <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 500, color: 'var(--text)' }}>{tData(s.label)}</span>
                  <span style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)' }}>{s.value}</span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      )}

      {recent.length > 0 && (
        <>
          <SectionLabel style={{ marginTop: 16 }} action={{ label: t('See all'), onClick: () => go('whistory') }}>{t('Latest')}</SectionLabel>
          <div style={CARD}>{recent.map((w, i) => <WorkoutRow key={w.id} w={w} f={f} custom={custom} last={i === recent.length - 1} />)}</div>
        </>
      )}
    </Page>
  );
}

/** What to do now: carry on, the next routine, or start from nothing. */
function StartCard() {
  const { state, go } = useStore();
  const { f, workouts, custom } = useGym();
  const { start } = useGymActions();
  const live = useDraft('live');
  const now = useNow(1000, !!live);
  const next = nextRoutine({ wTemplates: state!.wTemplates, workouts });
  const small = (label: string, onClick: () => void) => (
    <Pressable onClick={onClick} className="press99" style={{ flex: 1, minHeight: 44, padding: '8px 12px', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'var(--surface2)', color: 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer' }}>{label}</Pressable>
  );
  const box = (over: string, title: string, line: string, more: React.ReactNode, open?: () => void) => {
    const text = (
      <>
        <span style={{ display: 'block', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{over}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{title}</span>
          {open && <Chevron />}
        </span>
        {line && <span style={{ display: 'block', fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.4, whiteSpace: 'pre-line' }}>{line}</span>}
      </>
    );
    return (
      <div data-tip="start" style={{ ...CARD, padding: 16, marginBottom: 12 }}>
        {open ? <Pressable block onClick={open} style={{ textAlign: 'start', cursor: 'pointer', marginBottom: 16 }}>{text}</Pressable> : <div style={{ marginBottom: 16 }}>{text}</div>}
        {more}
      </div>
    );
  };
  if (live) {
    const sum = tally(live, f);
    return box(t('Going now, {time}', { time: clock(Math.max(0, Math.floor((now - live.startedAt) / 1000))) }), live.name ? tData(live.name) : t('Workout'), tn(sum.total, '{done} of {n} set', '{done} of {n} sets', { done: sum.done }), <Button label={t('Carry on')} onClick={() => go('wlive')} />);
  }
  if (next) {
    const { routine: r, planned } = next;
    const last = lastDone(r, workouts);
    return box(
      planned ? t('Planned for today') : t('Next up'),
      tData(r.name),
      [routineLine(r, custom), [minutes(routineMinutes(r, workouts, f.rest)), last ? t('last done {when}', { when: relInline(last.ts) }) : ''].filter(Boolean).join(' · ')].filter(Boolean).join('\n'),
      <>
        <Button label={t('Start')} onClick={() => start({ routine: r })} />
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          {small(t('Empty workout'), () => start(null))}
          {small(t('Log a past one'), () => go('wlog'))}
        </div>
      </>,
      () => go('wroutine', { id: r.id })
    );
  }
  return box(
    t('Ready when you are'),
    t('Start a workout'),
    t('Tick each set as you do it, with last time’s numbers beside it and a rest timer in between.'),
    <>
      <Button label={t('Start an empty workout')} onClick={() => start(null)} />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        {small(t('Choose a plan'), () => go('wplans'))}
        {small(t('Log a past one'), () => go('wlog'))}
      </div>
    </>
  );
}

/** The week against its goal: a mark for each day trained, and the weeks kept up. */
function WeekCard() {
  const { go } = useStore();
  const { f, workouts } = useGym();
  const now = Date.now();
  const from = startOfWeek(now);
  const trained = new Set(weekDays(workouts, now));
  const n = weekCount(workouts, now);
  const streak = weekStreak(workouts, f.goal, now);
  const at = daysBetween(from, startOfDay(now));
  return (
    <Pressable block data-tip="week" onClick={() => go('whistory')} className="press99" aria-label={`${t('{n} of {goal} this week.', { n, goal: f.goal })} ${streak ? tn(streak, '{n} week in a row.', '{n} weeks in a row.') : ''}`} style={{ ...CARD, padding: 16, marginBottom: 24, cursor: 'pointer' }}>
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ flex: 1, textAlign: 'start', fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{n >= f.goal ? t('Goal met, {n} this week', { n }) : t('{n} of {goal} this week', { n, goal: f.goal })}</span>
        {streak > 0 && <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{tn(streak, '{n} week in a row', '{n} weeks in a row')}</span>}
      </span>
      <span style={{ display: 'flex', justifyContent: 'space-between', marginTop: 16 }}>
        {Array.from({ length: 7 }, (_, i) => {
          const day = addDays(from, i);
          const on = trained.has(day);
          return (
            <span key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: i === at ? 'var(--text)' : 'var(--text2)' }}>{dayLetter((WEEK_STARTS_ON + i) % 7)}</span>
              <span style={{ width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: on ? 'var(--area-workouts)' : 'var(--surface2)', color: 'var(--on-accent)', boxShadow: i === at && !on ? 'inset 0 0 0 1.5px var(--area-workouts)' : 'none' }}>{on && <Check size={16} />}</span>
            </span>
          );
        })}
      </span>
    </Pressable>
  );
}
