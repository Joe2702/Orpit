import React, { useMemo, useState } from 'react';
import { useStore } from '../../store';
import { useGym } from '../../lib/useGym';
import { MUSCLES, muscleName, muscleSets, recordName, recordsOf, recordValue, weekDays, WEEKLY_SETS, type GymRecord } from '../../lib/gym';
import { exerciseName, findExercise } from '../../lib/exercises';
import { fmtDate, minutes } from '../../lib/format';
import { addDays, dayLetter, rangeCaption, startOfDay, startOfMonth, startOfWeek, WEEK_STARTS_ON } from '../../lib/period';
import { chip, Pressable, SectionLabel } from '../../ui';
import { date, num, t, tData, tn } from '../../i18n';
import { BodyMap } from './BodyMap';
import { Button, CARD, ExerciseMark, Head, Nothing, Page, Row, WorkoutRow } from './bits';

const Arrow = ({ dir, on, label, onClick }: { dir: 'back' | 'next'; on: boolean; label: string; onClick: () => void }) => (
  <Pressable onClick={on ? onClick : undefined} aria-label={label} aria-disabled={!on} className="press92" style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', color: on ? 'var(--text)' : 'var(--border)', cursor: on ? 'pointer' : 'default' }}>
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path className="flip-rtl" d={dir === 'back' ? 'M11 4L6 9l5 5' : 'M7 4l5 5-5 5'} /></svg>
  </Pressable>
);

/** Every workout there is: a month at a time on a calendar, and as a list. */
export function WHistory() {
  const { state, go } = useStore();
  const { f, workouts, custom } = useGym();
  const [back, setBack] = useState(0);
  const [day, setDay] = useState<number | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const now = Date.now();
  const from = startOfMonth(now, -back);
  const to = startOfMonth(now, -back + 1);
  const kept = useMemo(() => workouts.filter((w) => !cat || w.catId === cat), [workouts, cat]);
  const month = useMemo(() => kept.filter((w) => w.ts >= from && w.ts < to).sort((a, b) => b.ts - a.ts), [kept, from, to]);
  const oldest = useMemo(() => workouts.reduce((a, w) => Math.min(a, w.ts), now), [workouts, now]);
  const by = new Map<number, typeof month>();
  for (const w of month) by.set(startOfDay(w.ts), [...(by.get(startOfDay(w.ts)) || []), w]);
  const lead = (new Date(from).getDay() - WEEK_STARTS_ON + 7) % 7;
  const days = new Date(new Date(to).getTime() - 1).getDate();
  const list = day != null ? by.get(day) ?? [] : month;
  const mins = month.reduce((a, w) => a + w.dur, 0);
  const color = (id: string | null) => `var(--${state!.wCats.find((c) => c.id === id)?.color || 'coral'})`;
  const turn = (n: number) => {
    setBack(back + n);
    setDay(null);
  };

  return (
    <Page>
      <Head title={t('History')} />
      {!workouts.length ? (
        <Nothing title={t('No workouts yet')} body={t('They show here on a calendar once you’ve done one.')}>
          <Button label={t('Log a workout')} onClick={() => go('wlog')} />
        </Nothing>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '0 -20px 12px', padding: '0 20px', scrollbarWidth: 'none' }}>
            <Pressable aria-pressed={!cat} onClick={() => setCat(null)} style={{ ...chip(!cat, 'var(--indigo)'), flex: 'none' }}>{t('All types')}</Pressable>
            {state!.wCats.map((c) => (
              <Pressable key={c.id} aria-pressed={cat === c.id} onClick={() => (setCat(cat === c.id ? null : c.id), setDay(null))} style={{ ...chip(cat === c.id, `var(--${c.color})`), flex: 'none' }}>{tData(c.name)}</Pressable>
            ))}
          </div>
          <div style={{ ...CARD, padding: '4px 8px 12px', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <Arrow dir="back" label={t('Month before')} on={from > oldest} onClick={() => turn(1)} />
              <div role="status" style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{date(from, { month: 'long', year: 'numeric' })}</div>
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{month.length ? `${tn(month.length, '{n} workout', '{n} workouts')} · ${minutes(mins)}` : t('No workouts')}</div>
              </div>
              <Arrow dir="next" label={t('Month after')} on={back > 0} onClick={() => turn(-1)} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0,1fr))', marginTop: 8 }}>
              {Array.from({ length: 7 }, (_, i) => (
                <span key={i} aria-hidden style={{ textAlign: 'center', fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)', paddingBottom: 4 }}>{dayLetter((WEEK_STARTS_ON + i) % 7)}</span>
              ))}
              {Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}
              {Array.from({ length: days }, (_, i) => {
                const ts = addDays(from, i);
                const done = by.get(ts) ?? [];
                const on = day === ts;
                const today = ts === startOfDay(now);
                return (
                  <Pressable
                    key={ts}
                    onClick={done.length ? () => setDay(on ? null : ts) : undefined}
                    aria-pressed={done.length ? on : undefined}
                    aria-label={`${fmtDate(ts)}: ${done.length ? tn(done.length, '{n} workout', '{n} workouts') : t('No workouts')}`}
                    style={{ height: 44, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, cursor: done.length ? 'pointer' : 'default' }}
                  >
                    <span style={{ width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-foot)', fontWeight: done.length || today ? 700 : 400, fontVariantNumeric: 'tabular-nums', color: on ? 'var(--on-accent)' : done.length ? 'var(--text)' : ts > now ? 'var(--text3)' : 'var(--text2)', background: on ? 'var(--indigo)' : done.length ? 'color-mix(in srgb, var(--area-workouts) 18%, transparent)' : 'transparent', boxShadow: today && !on ? 'inset 0 0 0 1.5px var(--indigo)' : 'none' }}>{num(i + 1)}</span>
                    <span aria-hidden style={{ display: 'flex', gap: 2, height: 4 }}>{done.slice(0, 3).map((w) => <span key={w.id} style={{ width: 4, height: 4, borderRadius: '50%', background: color(w.catId) }} />)}</span>
                  </Pressable>
                );
              })}
            </div>
          </div>
          {list.length > 0 && (
            <>
              <SectionLabel action={day != null ? { label: t('Whole month'), onClick: () => setDay(null) } : undefined}>{day != null ? date(day, { weekday: 'long', day: 'numeric', month: 'long' }) : date(from, { month: 'long' })}</SectionLabel>
              <div style={CARD}>{list.map((w, i) => <WorkoutRow key={w.id} w={w} f={f} custom={custom} last={i === list.length - 1} />)}</div>
            </>
          )}
        </>
      )}
    </Page>
  );
}

/** The best of everything, newest first, or by exercise. */
export function WRecords() {
  const { go } = useStore();
  const { f, custom, history } = useGym();
  const rows = useMemo(() => {
    const out: { key: string; name: string; equip?: string; kind: string; top: GymRecord }[] = [];
    for (const [key, sessions] of history) {
      const s = sessions[0].sets[0];
      const e = findExercise(s, custom);
      const kind = e?.kind ?? (s.m ? 'cardio' : s.s && !s.reps ? 'time' : sessions.some((x) => x.heaviest) ? 'weight' : 'body');
      const all = recordsOf(sessions, kind, key);
      if (all.length) out.push({ key, name: e ? exerciseName(e) : s.ex, equip: e?.equip, kind, top: all[0] });
    }
    return out.sort((a, b) => b.top.workout.ts - a.top.workout.ts);
  }, [history, custom]);
  const recent = rows.filter((r) => r.top.workout.ts > addDays(Date.now(), -30) && (history.get(r.key)?.length ?? 0) > 1);
  const rest = rows.filter((r) => !recent.includes(r)).sort((a, b) => a.name.localeCompare(b.name));
  const list = (x: typeof rows) => (
    <div style={{ ...CARD, marginBottom: 20 }}>
      {x.map((r, i) => (
        <Row key={r.key} last={i === x.length - 1} icon={<ExerciseMark equip={r.equip} kind={r.kind} />} label={r.name} sub={`${recordName(r.top.kind)} · ${fmtDate(r.top.workout.ts)}`} value={<b style={{ color: 'var(--text)', fontWeight: 600 }}>{recordValue(r.top, f)}</b>} onClick={() => go('wexercise', { key: r.key })} />
      ))}
    </div>
  );
  return (
    <Page>
      <Head title={t('Records')} />
      {!rows.length && (
        <Nothing title={t('No records yet')} body={t('Log exercises with their weights and your best of each is kept here.')}>
          <Button label={t('Log a workout')} onClick={() => go('wlog')} />
        </Nothing>
      )}
      {recent.length > 0 && (
        <>
          <SectionLabel>{t('In the last 30 days')}</SectionLabel>
          {list(recent)}
        </>
      )}
      {rest.length > 0 && (
        <>
          {recent.length > 0 && <SectionLabel>{t('The rest')}</SectionLabel>}
          {list(rest)}
        </>
      )}
    </Page>
  );
}

/** How filled a muscle is on the body: the whole colour at the top of the range that builds. */
export const fillOf = (sets: Record<string, number>, over = WEEKLY_SETS[0]): Record<string, number> => Object.fromEntries(Object.entries(sets).map(([m, n]) => [m, Math.min(1, n / over)]));

/** Working sets for each muscle in a week, against what builds it. */
export function WMuscles() {
  const { go } = useStore();
  const { workouts, custom } = useGym();
  const [back, setBack] = useState(0);
  const from = addDays(startOfWeek(Date.now()), -7 * back);
  const to = addDays(from, 7);
  const week = workouts.filter((w) => w.ts >= from && w.ts < to);
  const sets = muscleSets(week, custom);
  const oldest = workouts.reduce((a, w) => Math.min(a, w.ts), Date.now());
  const [low, high] = WEEKLY_SETS;
  const list = [...MUSCLES].sort((a, b) => (sets[b] || 0) - (sets[a] || 0));
  const said = list.filter((m) => sets[m]).map((m) => `${muscleName(m)} ${num(Math.round(sets[m] * 2) / 2)}`).join(t(', '));
  return (
    <Page>
      <Head title={t('Muscles')} />
      <div style={{ ...CARD, padding: '4px 8px 20px', marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <Arrow dir="back" label={t('Week before')} on={from > oldest} onClick={() => setBack(back + 1)} />
          <div role="status" style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{back === 0 ? t('This week') : back === 1 ? t('Last week') : rangeCaption(from, to)}</div>
            <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{tn(weekDays(week, from).length, '{n} day trained', '{n} days trained')}</div>
          </div>
          <Arrow dir="next" label={t('Week after')} on={back > 0} onClick={() => setBack(back - 1)} />
        </div>
        <div style={{ marginTop: 12 }}><BodyMap height={260} level={fillOf(sets)} label={said || t('No sets this week')} /></div>
      </div>
      <SectionLabel>{t('Sets for each muscle')}</SectionLabel>
      <div style={{ ...CARD, padding: '8px 16px' }}>
        {list.map((m) => {
          const n = sets[m] || 0;
          return (
            <div key={m} style={{ padding: '8px 0' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, fontSize: 'var(--t-sub)' }}>
                <span style={{ flex: 1, color: 'var(--text)' }}>{muscleName(m)}</span>
                <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{n === 0 ? '' : n < low ? t('light') : n <= high ? t('enough to grow') : t('a lot')}</span>
                <span style={{ minWidth: 32, textAlign: 'end', fontWeight: 600, color: n ? 'var(--text)' : 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{num(Math.round(n * 2) / 2)}</span>
              </div>
              <div aria-hidden style={{ position: 'relative', height: 8, borderRadius: 'var(--r-pill)', background: 'var(--surface2)', overflow: 'hidden', marginTop: 8 }}>
                <span style={{ position: 'absolute', insetBlock: 0, insetInlineStart: `${(low / 25) * 100}%`, width: `${((high - low) / 25) * 100}%`, background: 'color-mix(in srgb, var(--area-workouts) 16%, transparent)' }} />
                <span style={{ position: 'absolute', insetBlock: 0, insetInlineStart: 0, width: `${Math.min(100, (n / 25) * 100)}%`, borderRadius: 'inherit', background: 'var(--area-workouts)' }} />
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, margin: '12px 4px 20px' }}>{t('The shaded part is {low} to {high} sets a week, where most people build muscle. Warm-ups aren’t counted, and a muscle that only helps gets half a set.', { low, high })}</div>
      {!workouts.some((w) => w.sets?.length) && <Button label={t('Start a workout')} onClick={() => go('workouts')} />}
    </Page>
  );
}
