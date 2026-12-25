import React, { useMemo, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useData, useStore } from '../store';
import { api } from '../api';
import { useOpen } from '../forms/host';
import type { Night, Workout } from '@core/types';
import { enabled } from '@core/lib/modules';
import { fmtClock, hm, minutes } from '@core/lib/format';
import { bandName, bedtimeOf, feelName, feelOf, isMeasured, isNap, lastNight, metGoal, nightScore, scoreBand, sleepGoal, sourceName, STEADY, suggestNight, usualTimes, vsUsual } from '@core/lib/nights';
import { buildInsights, SLEEP_INSIGHTS } from '@core/lib/insights';
import { ScoreRing, StageBar, StageList } from '@core/SleepParts';
import { MoodFace } from '@core/MoodFace';
import { FEEL_MOOD } from '@core/FeelPicker';
import { fitnessOf, parseDist, distText, volumeText } from '@core/lib/training';
import { t, tn, tData, date, num } from '../i18n';
import { Button, Empty, paint } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { BarChart, RankBars, SleepSchedule } from '../charts/charts';
import { addDays, sleepNights, startOfDay, trainingWeeks } from '../lib/series';
import { ColorDot } from '../forms/forms';
import { usualWords } from '../forms/sleep';
import { PageTabs } from '../layout/Shell';

export function Fitness() {
  const s = useData();
  const open = useOpen();
  const on = (m: string) => enabled(s, m);
  const tabs = [on('workouts') && { to: '/fitness', label: t('Workouts'), end: true }, on('sleep') && { to: '/fitness/sleep', label: t('Sleep') }].filter(Boolean) as { to: string; label: string; end?: boolean }[];
  return (
    <div className="page">
      <div className="page-head">
        <div style={{ flex: 1 }}>
          <h1 className="page-title">{t('Fitness')}</h1>
          <div className="page-sub">{t('Workouts and sleep, side by side.')}</div>
        </div>
        <Routes>
          <Route path="sleep" element={<Button tip="log" kind="primary" icon="plus" onClick={() => open({ kind: 'night' })}>{t('Log sleep')}</Button>} />
          <Route path="*" element={on('workouts') ? <Button tip="log" kind="primary" icon="plus" onClick={() => open({ kind: 'workout' })}>{t('Log workout')}</Button> : null} />
        </Routes>
      </div>
      {tabs.length > 1 && <PageTabs tabs={tabs} />}
      <Routes>
        <Route path="sleep" element={<div data-area="sleep"><Sleep /></div>} />
        <Route path="*" element={on('workouts') ? <div data-area="workouts"><Workouts /></div> : <div data-area="sleep"><Sleep /></div>} />
      </Routes>
    </div>
  );
}

function Stat({ label, value, sub, tip }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tip?: string }) {
  return (
    <div data-tip={tip} className="card card-pad">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {sub && <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function Workouts() {
  const s = useData();
  const open = useOpen();
  const [type, setType] = useState('all');
  const [shown, setShown] = useState(40);
  const now = Date.now();
  const day = new Date().toDateString();
  const weeks = useMemo(() => trainingWeeks(s, 12, now), [s, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const cat = (id: string | null) => s.wCats.find((c) => c.id === id);
  const since30 = addDays(startOfDay(now), -29);
  const since90 = addDays(startOfDay(now), -89);
  const m30 = s.workouts.filter((w) => w.ts >= since30);
  const byType = new Map<string, number>();
  s.workouts.filter((w) => w.ts >= since90).forEach((w) => byType.set(w.catId || '', (byType.get(w.catId || '') || 0) + w.dur));
  const types = [...byType.entries()].sort((a, b) => b[1] - a[1]);
  const avgWeek = weeks.slice(0, -1).reduce((a, w) => a + w.minutes, 0) / Math.max(1, weeks.length - 1);
  const list = [...s.workouts].filter((w) => type === 'all' || w.catId === type).sort((a, b) => b.ts - a.ts);
  const wk = weeks[weeks.length - 1];
  const f = fitnessOf(s.profile);
  const far = (dist: string | null) => {
    const m = parseDist(dist);
    return m ? distText(m, f.dist) : dist || '';
  };
  /** "5 exercises · 16 sets · 6,679 kg" */
  const lifted = (w: Workout) => {
    const sets = (w.sets || []).filter((x) => x.k !== 'w');
    if (!w.sets?.length) return '';
    const kg = sets.reduce((a, x) => a + (x.weight || 0) * (x.reps || 0), 0);
    const ex = new Set(w.sets.map((x) => x.id || x.ex.toLowerCase())).size;
    return [tn(ex, '{n} exercise', '{n} exercises'), tn(sets.length, '{n} set', '{n} sets'), kg > 0 ? volumeText(kg, f.unit) : ''].filter(Boolean).join(' · ');
  };

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 16, marginBottom: 16 }}>
        <Stat label={t('This week')} value={minutes(wk.minutes)} sub={tn(wk.count, '{n} workout', '{n} workouts')} />
        <Stat label={t('Last 30 days')} value={minutes(m30.reduce((a, w) => a + w.dur, 0))} sub={tn(m30.length, '{n} workout', '{n} workouts')} />
        <Stat label={t('Weekly average')} value={minutes(avgWeek)} sub={t('over the last 11 weeks')} />
        <Stat label={t('Most done')} value={types[0] ? tData(cat(types[0][0])?.name || t('Other')) : '—'} sub={types[0] ? t('{time} in 90 days', { time: minutes(types[0][1]) }) : undefined} />
      </div>
      <div className="grid" style={{ marginBottom: 16 }}>
        <div className="card c8">
          <div className="card-head">
            <span className="card-title">{t('Minutes per week')}</span>
          </div>
          <div className="card-body">
            <BarChart height={240} data={weeks.map((w, i) => ({ label: i === weeks.length - 1 ? t('This week') : date(w.start, { month: 'short', day: 'numeric' }), value: w.minutes, title: t('Week of {date}', { date: date(w.start, { month: 'short', day: 'numeric' }) }), now: i === weeks.length - 1 }))} tipFmt={(v) => minutes(v || 0)} refLine={avgWeek ? { value: avgWeek, label: t('avg {time}', { time: minutes(avgWeek) }) } : undefined} />
          </div>
        </div>
        <div className="card c4">
          <div className="card-head">
            <span className="card-title">{t('By type, last 90 days')}</span>
            <span className="spacer" />
            <Button size="sm" kind="ghost" icon="plus" onClick={() => open({ kind: 'wcat' })}>
              {t('Type')}
            </Button>
          </div>
          <div className="card-body">
            {types.length ? (
              <div data-tip="types">
                <RankBars
                  fmt={minutes}
                  rows={types.slice(0, 7).map(([id, m]) => ({
                    key: id,
                    label: (
                      <span className="row">
                        <ColorDot c={cat(id)?.color} />
                        {tData(cat(id)?.name || t('Other'))}
                      </span>
                    ),
                    value: m,
                    onClick: () => setType(id || 'all'),
                  }))}
                />
              </div>
            ) : (
              <div className="faint">{t('Nothing in the last 90 days.')}</div>
            )}
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
              {s.wCats.map((c) => (
                <button key={c.id} className="badge" style={{ cursor: 'pointer' }} onClick={() => open({ kind: 'wcat', cat: c })} title={t('Edit')}>
                  <ColorDot c={c.color} size={6} />
                  {tData(c.name)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-head">
          <span className="card-title">{t('All workouts')}</span>
          <span className="card-sub">{tn(list.length, '{n} workout', '{n} workouts')}</span>
          <span className="spacer" />
          <select className="select" style={{ width: 200, height: 30 }} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="all">{t('Every type')}</option>
            {s.wCats.map((c) => (
              <option key={c.id} value={c.id}>
                {tData(c.name)}
              </option>
            ))}
          </select>
        </div>
        {list.length === 0 ? (
          <Empty icon="fitness" title={t('No workouts yet')} action={<Button kind="primary" icon="plus" onClick={() => open({ kind: 'workout' })}>{t('Log workout')}</Button>} />
        ) : (
          <table className="t">
            <thead>
              <tr>
                <th>{t('Date')}</th>
                <th>{t('Workout')}</th>
                <th>{t('Exercises')}</th>
                <th className="r">{t('Time')}</th>
                <th className="r">{t('Distance')}</th>
                <th className="r">{t('Calories')}</th>
                <th>{t('Intensity')}</th>
                <th>{t('Note')}</th>
              </tr>
            </thead>
            <tbody>
              {list.slice(0, shown).map((w) => (
                <tr key={w.id} data-tip="workout" className="click" onClick={() => open({ kind: 'workout', workout: w })}>
                  <td className="num" style={{ whiteSpace: 'nowrap' }}>
                    {date(w.ts, { weekday: 'short', month: 'short', day: 'numeric' })}
                    <span className="faint" style={{ marginInlineStart: 8 }}>{date(w.ts, { hour: 'numeric', minute: '2-digit' })}</span>
                  </td>
                  <td>
                    <span className="row">
                      <ColorDot c={cat(w.catId)?.color} />
                      <span style={{ fontWeight: 500 }} dir="auto">{tData(w.name)}</span>
                      {cat(w.catId) && cat(w.catId)!.name !== w.name && <span className="faint">{tData(cat(w.catId)!.name)}</span>}
                      {w.source && <span className="badge">{w.source}</span>}
                    </span>
                  </td>
                  <td className="muted num">{lifted(w) || '—'}</td>
                  <td className="r">{minutes(w.dur)}</td>
                  <td className="r muted">{far(w.dist) || '—'}</td>
                  <td className="r muted">{w.kcal ? num(w.kcal) : '—'}</td>
                  <td className="muted">{w.intensity ? tData(w.intensity) : '—'}</td>
                  <td className="muted truncate" style={{ maxWidth: 260 }}>{w.note || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list.length > shown && (
          <div style={{ padding: 12, textAlign: 'center', borderTop: '1px solid var(--line-soft)' }}>
            <Button size="sm" onClick={() => setShown(shown + 40)}>{t('Show more')}</Button>
          </div>
        )}
      </div>
    </>
  );
}

/** Last night at the top: how it went, or the quickest way to log it. */
function LastNight() {
  const s = useData();
  const open = useOpen();
  const { mutate } = useStore();
  const n = lastNight(s);
  if (!n) {
    const guess = suggestNight(s);
    return (
      <div className="card c5">
        <div className="card-head">
          <span className="card-title">{t('Last night')}</span>
        </div>
        <div className="card-body">
          <div style={{ fontSize: 20, fontWeight: 700 }}>{guess ? `${fmtClock(guess.bedH)} – ${fmtClock(guess.wakeH)}` : t('Not logged yet')}</div>
          <div className="muted" style={{ marginTop: 4, marginBottom: 16 }}>{guess ? t('Your usual times. Was it a usual night?') : t('It takes two times and a click.')}</div>
          <div className="row" style={{ gap: 8 }}>
            {guess && (
              <Button kind="primary" onClick={() => mutate(null, () => api.addNight({ hours: guess.hours, bedH: guess.bedH, wakeH: guess.wakeH, ts: guess.ts, nap: false, asleep: false, quality: 0, rated: false, note: null, quick: true }), t('Sleep logged'))}>
                {t('Yes, log it')}
              </Button>
            )}
            <Button kind={guess ? undefined : 'primary'} onClick={() => open({ kind: 'night' })}>{guess ? t('Change') : t('Log last night')}</Button>
          </div>
        </div>
      </div>
    );
  }
  const score = nightScore(s, n);
  const more = vsUsual(s, n);
  return (
    <div className="card c5">
      <div className="card-head">
        <span className="card-title">{isMeasured(n) ? t('Last night, asleep') : t('Last night, in bed')}</span>
        <span className="spacer" />
        <Button size="sm" kind="ghost" onClick={() => open({ kind: 'nightView', id: n.id })}>{t('See the night')}</Button>
      </div>
      <div className="card-body core-parts">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="num" style={{ fontSize: 40, fontWeight: 700, lineHeight: 1.1 }}>{hm(n.hours)}</div>
            {n.bedH != null && n.wakeH != null && <div className="muted" style={{ marginTop: 8 }}>{fmtClock(n.bedH)} – {fmtClock(n.wakeH)}</div>}
            {more != null && <div className="muted" style={{ marginTop: 4 }}>{usualWords(more)}</div>}
          </div>
          {score && (
            <div style={{ textAlign: 'center' }}>
              <ScoreRing score={score} size={92} />
              <div className="muted" style={{ fontSize: 12, fontWeight: 600, marginTop: 4 }}>{bandName(scoreBand(score.total))}</div>
            </div>
          )}
        </div>
        {n.stages && (
          <div style={{ display: 'grid', gap: 16, marginTop: 20 }}>
            <StageBar stages={n.stages} />
            <StageList stages={n.stages} />
          </div>
        )}
      </div>
    </div>
  );
}

function Sleep() {
  const s = useData();
  const open = useOpen();
  const [shown, setShown] = useState(30);
  const now = Date.now();
  const day = new Date().toDateString();
  const n30 = useMemo(() => sleepNights(s, 30, now), [s, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const avg = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const goal = sleepGoal(s);
  const bed = bedtimeOf(s);
  const logged = n30.map((x) => x.night).filter((x): x is Night => !!x);
  const a7 = avg(n30.slice(-7).map((n) => n.hours));
  const a30 = avg(n30.map((n) => n.hours));
  const score = useMemo(() => avg(logged.map((n) => nightScore(s, n)!.total)), [s, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const usual = usualTimes(s.nights);
  const list = useMemo(() => [...s.nights].sort((a, b) => b.ts - a.ts), [s.nights]);
  const noticed = useMemo(() => buildInsights(s).filter((x) => SLEEP_INSIGHTS.includes(x.id)).slice(0, 3), [s]);
  if (!s.nights.length)
    return (
      <div className="card">
        <Empty icon="sleep" title={t('No nights logged yet')} action={<Button kind="primary" icon="plus" onClick={() => open({ kind: 'night' })}>{t('Log sleep')}</Button>}>
          {t('Log when you went to bed and woke up, or connect Apple Health or Health Connect in the phone app and nights come in by themselves.')}
        </Empty>
      </div>
    );
  return (
    <>
      <div className="grid" style={{ marginBottom: 16 }}>
        <LastNight />
        <div className="card c7">
          <div className="card-head">
            <span className="card-title">{t('When you slept, last 30 nights')}</span>
            <span className="spacer" />
            <span className="card-sub">{t('Brighter bars reached your goal')}</span>
          </div>
          <div className="card-body">
            <SleepSchedule height={240} nights={n30} clock={fmtClock} goal={goal} label={t('When you slept, last 30 nights')} />
          </div>
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0,1fr))', gap: 16, marginBottom: 16 }}>
        <Stat label={t('Average night')} value={a30 != null ? hm(a30) : '—'} sub={a7 != null ? t('{time} over the last 7', { time: hm(a7) }) : t('last 30 nights')} />
        <Stat label={t('Average score')} value={score != null ? num(Math.round(score)) : '—'} sub={t('out of 100, last 30 nights')} />
        <Stat tip={usual ? 'usual' : undefined} label={t('Usual night')} value={usual ? `${fmtClock(usual.bed)} – ${fmtClock(usual.wake)}` : '—'} sub={usual ? (usual.varies <= STEADY ? t('Steady: within about {n} min', { n: num(Math.max(5, Math.round(usual.varies / 5) * 5)) }) : t('Moves by about {time}', { time: minutes(Math.round(usual.varies / 5) * 5) })) : t('after 3 nights with times')} />
        <button type="button" data-tip="goal" className="card card-pad hover-row" onClick={() => open({ kind: 'sleepPlan' })} style={{ textAlign: 'start', cursor: 'pointer' }}>
          <div className="stat-label">{t('Your goal')}</div>
          <div className="stat-value">{hm(goal)}</div>
          <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{t('Reached {n} of {total}', { n: num(logged.filter((n) => metGoal(n.hours, goal)).length), total: num(logged.length) })}{bed != null ? ` · ${t('in bed by {time}', { time: fmtClock(bed) })}` : ''}</div>
        </button>
      </div>
      {noticed.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-head">
            <span className="card-title">{t('What Orpit noticed')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${noticed.length}, minmax(0, 1fr))` }}>
            {noticed.map((x) => (
              <div key={x.id} style={{ padding: 16 }}>
                <div style={{ fontWeight: 600, lineHeight: 1.45 }}>{x.title}</div>
                <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>{x.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="card">
        <div className="card-head">
          <span className="card-title">{t('Every night')}</span>
          <span className="card-sub">{tn(list.length, '{n} entry', '{n} entries')}</span>
        </div>
        <table className="t">
          <thead>
            <tr>
              <th>{t('Morning of')}</th>
              <th>{t('Went to bed')}</th>
              <th>{t('Woke up')}</th>
              <th className="r">{t('Slept')}</th>
              <th className="r">{t('Score')}</th>
              <th>{t('Felt')}</th>
              <th>{t('Note')}</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, shown).map((n) => {
              const sc = nightScore(s, n);
              const feel = feelOf(n);
              return (
                <tr key={n.id} className="click" onClick={() => open({ kind: 'nightView', id: n.id })}>
                  <td className="num">
                    {date(n.ts, { weekday: 'short', month: 'short', day: 'numeric' })}
                    {isNap(n) && <span className="badge" style={{ marginInlineStart: 8 }}>{t('Nap')}</span>}
                    {n.source && <span className="badge" style={{ marginInlineStart: 8 }}>{sourceName(n.source)}</span>}
                  </td>
                  <td className="muted num">{n.bedH != null ? fmtClock(n.bedH) : '—'}</td>
                  <td className="muted num">{n.wakeH != null ? fmtClock(n.wakeH) : '—'}</td>
                  <td className="r" style={{ fontWeight: 600 }}>{hm(n.hours)}</td>
                  <td className="r num">{sc ? num(sc.total) : '—'}</td>
                  <td>{feel ? <span className="row" style={{ gap: 8 }}><MoodFace mood={FEEL_MOOD[feel]} size={20} paint={paint} /><span className="muted">{feelName(feel)}</span></span> : <span className="faint">—</span>}</td>
                  <td dir="auto" className="muted truncate" style={{ maxWidth: 280 }}>{n.note || ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {list.length > shown && (
          <div style={{ padding: 12, textAlign: 'center', borderTop: '1px solid var(--line-soft)' }}>
            <Button size="sm" onClick={() => setShown(shown + 30)}>{t('Show more')}</Button>
          </div>
        )}
      </div>
      <div className="faint row" style={{ marginTop: 12, fontSize: 12, gap: 8 }}>
        <Icon name="info" size={14} />
        {t('Nights from Apple Health and Health Connect come in through the phone app.')}
      </div>
    </>
  );
}
