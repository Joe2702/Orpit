import React from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { useGym, useGymActions } from '../../lib/useGym';
import { useEntryActions } from '../../lib/entryActions';
import { blocksOf, distText, newRecords, paceText, recordName, recordValue, routineFrom, setText, volume, volumeText, weekCount, weekStreak, workoutMetres, workSets } from '../../lib/gym';
import { exerciseKey, findExercise, setName } from '../../lib/exercises';
import { fmtClock, minutes, relLabel } from '../../lib/format';
import { nightOn } from '../../lib/nights';
import { startOfDay } from '../../lib/period';
import { Pressable, SectionLabel, Stat, StatRow } from '../../ui';
import { UnsyncedDot } from '../../UnsyncedDot';
import { num, t, tData, tn } from '../../i18n';
import { SetBadge, setLabels } from './BlocksEditor';
import { Button, CARD, Check, Dots, ExerciseMark, Head, Nothing, Page, RoundButton, Row, Trophy } from './bits';

/** One workout, whole: what was done, what it added up to, and what to do with it next. */
export function WSession() {
  const { screenData, go, open, mutateOpt, haptic, jump, back } = useStore();
  const { state, f, workouts, custom, history } = useGym();
  const { start } = useGymActions();
  const { remove } = useEntryActions();
  // A workout just saved has a stand-in id until the server names it; its start time finds it then.
  const w = workouts.find((x) => x.id === screenData?.id) ?? workouts.find((x) => x.ts === screenData?.ts);
  const fresh = !!screenData?.fresh;

  if (!w)
    return (
      <Page>
        <Head title={t('Workout')} />
        <Nothing title={t('This workout isn’t here any more')} />
      </Page>
    );

  const cat = state.wCats.find((c) => c.id === w.catId);
  const blocks = blocksOf(w.sets, custom);
  const metres = workoutMetres(w);
  const vol = volume(w.sets);
  const records = newRecords(w, history, custom);
  const at = new Date(w.ts);
  const night = nightOn(state.nights, startOfDay(w.ts));
  const pace = metres && w.dur ? paceText(metres, w.dur * 60, f.dist) : null;
  const week = weekCount(workouts, w.ts);
  const streak = weekStreak(workouts, f.goal);
  const routine = state.wTemplates.find((r) => r.id === w.routineId);

  const saveRoutine = () => {
    haptic();
    const body = { name: w.name, catId: w.catId, dur: w.dur, intensity: w.intensity, items: routineFrom(w.sets, custom), plan: null, days: null, note: null };
    mutateOpt((s) => ({ ...s, wTemplates: [...s.wTemplates, { id: 'tmp_r' + Date.now(), ...body }] }), () => api.addRoutine(body), t('Saved to your routines')).catch(() => {});
  };
  const del = () => {
    remove('workout', w);
    if (fresh) jump('workouts');
    else back();
  };
  const menu = () =>
    open('wmenu', {
      title: tData(w.name),
      items: [
        { label: t('Edit'), onPick: () => go('wlog', { edit: w.id }) },
        ...(blocks.length ? [{ label: t('Save as a routine'), onPick: saveRoutine }] : []),
        ...(routine ? [{ label: t('Open the routine'), onPick: () => go('wroutine', { id: routine.id }) }] : []),
        { label: t('Delete'), danger: true, onPick: del },
      ],
    });

  const stats: { value: string; label: string }[] = [{ value: w.dur ? minutes(w.dur) : '—', label: t('Time') }];
  if (metres) stats.push({ value: distText(metres, f.dist), label: t('Distance') });
  if (blocks.length) stats.push({ value: num(workSets(w.sets)), label: t('Sets') });
  if (vol > 0) stats.push({ value: volumeText(vol, f.unit), label: t('Lifted') });
  if (pace && stats.length < 4) stats.push({ value: pace, label: t('Pace') });
  if (w.kcal && stats.length < 4) stats.push({ value: num(w.kcal), label: t('Calories') });

  return (
    <Page>
      <Head title={tData(w.name)} action={<RoundButton label={t('Options')} onClick={menu}><Dots /></RoundButton>} onBack={fresh ? () => jump('workouts') : undefined} />

      {fresh && (
        <div role="status" style={{ ...CARD, display: 'flex', alignItems: 'center', gap: 16, padding: 16, marginBottom: 12, animation: 'cardIn .5s ease' }}>
          <span aria-hidden style={{ width: 48, height: 48, flex: 'none', borderRadius: '50%', background: 'var(--success)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'badgePop .5s ease' }}><Check size={28} /></span>
          <span style={{ minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: 'var(--t-title3)', fontWeight: 700, color: 'var(--text)' }}>{t('Workout done')}</span>
            <span style={{ display: 'block', fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 }}>
              {week >= f.goal ? t('{n} this week. That’s your goal.', { n: week }) : t('{n} of {goal} this week.', { n: week, goal: f.goal })}
              {streak > 1 && ` ${tn(streak, '{n} week in a row.', '{n} weeks in a row.')}`}
            </span>
          </span>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 16, fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>
        {cat && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--text)', fontWeight: 600 }}>
            <span aria-hidden style={{ width: 12, height: 12, borderRadius: 4, background: `var(--${cat.color})` }} />
            {tData(cat.name)}
          </span>
        )}
        <span>{relLabel(w.ts)}, {fmtClock(at.getHours() + at.getMinutes() / 60)}</span>
        {w.intensity && <span>· {tData(w.intensity)}</span>}
        {w.source && <span>· {w.source}</span>}
        <UnsyncedDot id={w.id} />
      </div>

      <StatRow style={{ marginBottom: 20 }}>
        {stats.slice(0, 4).map((s) => (
          <Stat key={s.label} value={s.value} label={s.label} />
        ))}
      </StatRow>

      {records.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <SectionLabel>{tn(records.length, 'New record', 'New records')}</SectionLabel>
          <div style={CARD}>
            {records.map((r, i) => (
              <Row key={r.key} last={i === records.length - 1} icon={<Trophy size={20} />} label={setName(r, custom)} sub={t('{what}, was {before}', { what: recordName(r.kind), before: recordValue({ kind: r.kind, value: r.was }, f) })} value={<b style={{ color: 'var(--text)', fontWeight: 600 }}>{recordValue(r, f)}</b>} onClick={() => go('wexercise', { key: r.key })} />
            ))}
          </div>
        </div>
      )}

      {blocks.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <SectionLabel>{t('Exercises')}</SectionLabel>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {blocks.map((b, i) => {
              const e = findExercise(b, custom);
              const labels = setLabels(b.sets);
              return (
                <div key={i} style={{ ...CARD, position: 'relative' }}>
                  {b.ss && <span aria-hidden style={{ position: 'absolute', insetInlineStart: 0, top: 0, bottom: 0, width: 4, background: 'var(--purple)' }} />}
                  <Pressable block onClick={() => go('wexercise', { key: exerciseKey(b, custom) })} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: 'pointer' }}>
                    <ExerciseMark equip={e?.equip} kind={b.kind} />
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span dir="auto" className="own-line" style={{ display: 'block', fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{setName(b, custom)}</span>
                      {(b.ss || b.note) && <span dir="auto" className="own-text" style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{[b.ss ? t('Superset {n}', { n: b.ss }) : '', b.note].filter(Boolean).join(' · ')}</span>}
                    </span>
                  </Pressable>
                  <div style={{ padding: '0 16px 12px' }}>
                    {b.sets.map((s, n) => (
                      <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 36 }}>
                        <SetBadge label={labels[n]} k={s.k} size={24} />
                        <span style={{ flex: 1, fontSize: 'var(--t-sub)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', textAlign: 'start' }}><bdi>{setText(s, b.kind, f)}</bdi></span>
                        {s.rpe && <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{t('Effort {n}', { n: s.rpe })}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(w.note || night) && (
        <div style={{ ...CARD, marginBottom: 20 }}>
          {w.note && <div dir="auto" className="own-text" style={{ padding: '12px 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', lineHeight: 1.5, borderBottom: night ? '1px solid var(--hairline)' : 'none' }}>{w.note}</div>}
          {night && <Row last label={t('Sleep the night before')} value={t('{h} h', { h: num(Math.round(night.hours * 10) / 10) })} onClick={() => go('sleep')} />}
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {fresh && <Button label={t('Done')} onClick={() => jump('workouts')} />}
        {!blocks.length && !fresh && <Button kind="plain" label={t('Add exercises to it')} onClick={() => go('wlog', { edit: w.id })} />}
        {!fresh && blocks.length > 0 && <Button label={t('Do it again')} onClick={() => start({ workout: w })} />}
        {blocks.length > 0 && !routine && !fresh && <Button kind="plain" label={t('Save as a routine')} onClick={saveRoutine} />}
      </div>
    </Page>
  );
}
