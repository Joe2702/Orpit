import React from 'react';
import { useStore } from './store';
import { Pressable, SectionLabel } from './ui';
import { SlideButton } from './ForYou';
import { Glyph } from './lib/appIcons';
import { Ring } from './lib/charts';
import { useDraft } from './lib/gymStore';
import { fitnessOf, isRoutine, nextRoutine, routineMinutes, weekCount, weekStreak } from './lib/training';
import { minutes } from './lib/format';
import { startOfDay } from './lib/period';
import { t, tData, tn } from './i18n';

// Workouts on Today: what to train next with a button that starts it, or what
// was done today, and the week against its goal. It loads with the app, so it
// keeps to the light half of the gym code (no exercise library).

const card: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' };
const cell: React.CSSProperties = { width: 24, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' };
const line: React.CSSProperties = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };

export function TodayWorkout() {
  const { state, go } = useStore();
  const live = useDraft('live');
  const s = state!;
  const f = fitnessOf(s.profile);
  const now = Date.now();
  const today = startOfDay(now);
  const done = s.workouts.filter((w) => w.ts >= today && w.ts <= now + 60_000).sort((a, b) => b.ts - a.ts)[0];
  const next = nextRoutine(s, now);
  const n = weekCount(s.workouts, now);
  const streak = weekStreak(s.workouts, f.goal, now);
  const start = (id: string | null) => go('wlive', { start: { id, at: Date.now() } });

  const row = (title: string, sub: string, onOpen: () => void, end?: React.ReactNode, ticked = false) => (
    <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--hairline)' }}>
      <Pressable block onClick={onOpen} className="pressRow" style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: 'pointer' }}>
        <span style={cell}><Glyph name={ticked ? 'check' : 'dumbbell'} size={20} color="var(--area-workouts)" /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)', ...line }}>{title}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1, ...line }}>{sub}</div>
        </div>
      </Pressable>
      {end && <div style={{ flex: 'none', paddingInlineEnd: 16 }}>{end}</div>}
    </div>
  );

  let first: React.ReactNode;
  if (live) {
    const sets = live.blocks.flatMap((b) => b.sets);
    first = row(live.name ? tData(live.name) : t('Workout'), `${t('Going now')} · ${tn(sets.length, '{done} of {n} set', '{done} of {n} sets', { done: sets.filter((x) => x.done).length })}`, () => go('wlive'), <SlideButton onClick={() => go('wlive')}>{t('Carry on')}</SlideButton>);
  } else if (done && !next?.planned) {
    first = row(tData(done.name), `${t('Done today')} · ${minutes(done.dur)}`, () => go('wsession', { id: done.id, ts: done.ts }), undefined, true);
  } else if (next) {
    const r = next.routine;
    first = row(
      tData(r.name),
      [next.planned ? t('Planned for today') : t('Next up'), tn(r.items!.length, '{n} exercise', '{n} exercises'), minutes(routineMinutes(r, s.workouts, f.rest))].join(' · '),
      () => go('wroutine', { id: r.id }),
      <SlideButton onClick={() => start(r.id)} label={t('Start {name}', { name: tData(r.name) })}>{t('Start')}</SlideButton>
    );
  } else if (s.workouts.length) {
    first = row(t('Workout'), t('Tick each set as you do it'), () => go('workouts'), <SlideButton onClick={() => start(null)} label={t('Start a workout')}>{t('Start')}</SlideButton>);
  } else {
    first = (
      <Pressable block onClick={() => go(s.wTemplates.some(isRoutine) ? 'wroutines' : 'workouts')} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16, cursor: 'pointer' }}>
        <span style={cell}><svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Start a workout')}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('Or pick a ready-made plan')}</div>
        </div>
      </Pressable>
    );
  }

  return (
    <>
      <SectionLabel action={{ label: t('See all'), onClick: () => go('workouts') }}>{t('Workouts')}</SectionLabel>
      <div style={card}>
        {first}
        {(s.workouts.length > 0 || !!next) && (
          <Pressable block onClick={() => go('workouts')} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', minHeight: 44, cursor: 'pointer' }}>
            <span style={cell}><Ring pct={Math.min(100, (n / f.goal) * 100)} colorKey="area-workouts" size={20} stroke={3} /></span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', color: 'var(--text)', ...line }}>{n >= f.goal ? t('Goal met, {n} this week', { n }) : t('{n} of {goal} this week', { n, goal: f.goal })}</span>
            {streak > 0 && <span style={{ flex: 'none', fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{tn(streak, '{n} week in a row', '{n} weeks in a row')}</span>}
          </Pressable>
        )}
      </div>
    </>
  );
}
