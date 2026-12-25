import React, { useEffect, useState } from 'react';
import type { Night, SleepPrefs } from '@core/types';
import { dayKey, fmtClock, hm, minutes, parseClock } from '@core/lib/format';
import {
  bandName, bedtimeOf, clockDiff, draftHours, draftOf, draftProblem, feelOf, isMeasured, isNap, newDraft, nightBody, nightOn, nightScore,
  scoreBand, sleepGoal, sleepPrefs, sourceName, usualTimes, vsUsual, type NightDraft,
} from '@core/lib/nights';
import { useUnsaved } from '@core/lib/unsaved';
import { FeelPicker } from '@core/FeelPicker';
import { Hypnogram, ScoreRing, scoreLines, StageBar, StageList } from '@core/SleepParts';
import { api } from '../api';
import { useData } from '../store';
import { date, num, t } from '../i18n';
import { Button, Dialog, Field, FormFoot, Seg, Switch } from '../ui/kit';
import { startOfDay } from '../lib/series';
import { DeleteBtn, useRemove, useSave } from './forms';

// Sleep on the website: the form for a night or a nap, a night seen whole, and
// the goal. The rules are the phone's own (@core/lib/nights).

const clockValue = (h: number): string => {
  const min = Math.round(h * 60) % 1440;
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
};

export function NightForm({ night: opened, onClose }: { night?: Night; onClose: () => void }) {
  const s = useData();
  const { busy, run } = useSave();
  const remove = useRemove();
  const today = dayKey();
  // Logged already, by hand or by a watch: that one opens, rather than
  // counting the night twice or putting guesses over what was measured.
  const savedOn = (day: string, nap: boolean): Night | null => (nap ? null : nightOn(s.nights, startOfDay(new Date(`${day}T12:00`).getTime())) ?? null);
  const start = (day: string, nap: boolean): { night: Night | null; draft: NightDraft } => {
    const night = savedOn(day, nap);
    return { night, draft: night ? draftOf(night) : newDraft(s, day, nap) };
  };
  const [{ night, draft }, setForm] = useState(() => (opened ? { night: opened as Night | null, draft: draftOf(opened) } : start(today, false)));
  const [touched, setTouched] = useState(false);
  const set = (patch: Partial<NightDraft>) => {
    setTouched(true);
    setForm((f) => ({ ...f, draft: { ...f.draft, ...patch } }));
  };
  const move = (day: string, nap: boolean) => {
    if (opened || touched) return setForm((f) => ({ night: opened ?? savedOn(day, nap), draft: { ...f.draft, day, nap } }));
    setForm(start(day, nap));
  };
  const unsaved = useUnsaved([touched, draft.note, draft.feel, touched ? draft.bedH : 0, touched ? draft.wakeH : 0, opened ? draft.day : '', opened ? draft.nap : '']);
  const hours = draftHours(draft, night);
  const problem = draftProblem(draft);
  const save = () => {
    if (problem) return;
    const body = nightBody(draft, night);
    if (night) run(() => api.editNight(night.id, body), t('Saved'), onClose);
    else run(() => api.addNight(body), body.nap ? t('Nap logged') : t('Sleep logged'), onClose);
  };
  const nap = draft.nap;
  return (
    <Dialog
      title={opened ? (isNap(opened) ? t('Edit nap') : t('Edit night')) : t('Log sleep')}
      onClose={onClose}
      unsaved={unsaved}
      onSubmit={save}
      footer={<FormFoot onCancel={onClose} busy={busy || !!problem} saveLabel={night ? t('Save') : nap ? t('Log nap') : t('Log sleep')} left={night && <DeleteBtn onClick={() => remove(isNap(night) ? t('this nap') : t('this night'), () => api.deleteNight(night.id), onClose, (st) => ({ ...st, nights: st.nights.filter((x) => x.id !== night.id) }))} />} />}
    >
      <div className="form-grid">
        <Field label={t('Kind of sleep')}>
          <Seg full value={nap ? 'nap' : 'night'} onChange={(v) => move(draft.day, v === 'nap')} options={[['night', t('Night')], ['nap', t('Nap')]]} />
        </Field>
        <Field label={nap ? t('Day') : t('The morning you woke up')}>
          <input className="input" type="date" max={today} value={draft.day} onChange={(e) => e.target.value && move(e.target.value, nap)} />
        </Field>
        <Field label={nap ? t('Fell asleep') : t('Went to bed')}>
          <input className="input" type="time" value={clockValue(draft.bedH)} onChange={(e) => e.target.value && set({ bedH: parseClock(e.target.value) })} />
        </Field>
        <Field label={t('Woke up')}>
          <input className="input" type="time" value={clockValue(draft.wakeH)} onChange={(e) => e.target.value && set({ wakeH: parseClock(e.target.value) })} />
        </Field>
        <div data-area="sleep" className="full card" style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12, background: 'var(--bg-2)' }}>
          <span className="muted">{night && isMeasured(night) ? t('Time asleep') : t('Time in bed')}</span>
          <span className="spacer" />
          <b className="num" style={{ fontSize: 16 }}>{hm(hours)}</b>
        </div>
        {(problem || hours > 14 || (!opened && night)) && (
          <div className="full muted" role={problem ? 'alert' : 'status'} style={{ fontSize: 14, color: problem ? 'var(--bad)' : undefined }}>
            {problem ?? (hours > 14 ? t('That’s a long one. Is it AM or PM?') : night!.source ? t('Already here from {app}. Change what you like.', { app: sourceName(night!.source) }) : t('You already logged this night. Change what you like.'))}
          </div>
        )}
        <Field label={t('How did it feel? (optional)')} full>
          <div className="core-parts">
            <FeelPicker value={draft.feel} onPick={(feel) => setForm((f) => ({ ...f, draft: { ...f.draft, feel } }))} />
          </div>
        </Field>
        <Field label={t('Note (optional)')} full>
          <input
            className="input"
            value={draft.note}
            maxLength={200}
            onChange={(e) => {
              const note = e.target.value;
              setForm((f) => ({ ...f, draft: { ...f.draft, note } }));
            }}
          />
        </Field>
      </div>
    </Dialog>
  );
}

/** More, or less, than usual for them, in words. */
export const usualWords = (more: number): string => (Math.abs(more) < 5 ? t('About your usual') : more > 0 ? t('{time} more than usual', { time: minutes(more) }) : t('{time} less than usual', { time: minutes(-more) }));

/** One night, whole: its hours, its score and why, and the kinds of sleep in it. */
export function NightView({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (n: Night) => void }) {
  const s = useData();
  const n = s.nights.find((x) => x.id === id);
  const gone = !n;
  useEffect(() => {
    if (gone) onClose();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!n) return null;
  const nap = isNap(n);
  const score = nightScore(s, n);
  const more = nap ? null : vsUsual(s, n);
  const { bedH, wakeH } = draftOf(n);
  const feel = feelOf(n);
  return (
    <Dialog
      title={date(n.ts, { weekday: 'long', day: 'numeric', month: 'long' })}
      onClose={onClose}
      onSubmit={() => onEdit(n)}
      footer={
        <>
          {n.source && <span className="faint" style={{ fontSize: 12 }}>{t('From {app}', { app: sourceName(n.source) })}</span>}
          <span className="spacer" />
          <Button kind="ghost" onClick={onClose}>{t('Close')}</Button>
          <Button kind="primary" type="submit">{t('Edit')}</Button>
        </>
      }
    >
      <div data-area="sleep" className="core-parts">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="num" style={{ fontSize: 28, fontWeight: 700 }}>{hm(n.hours)}</div>
            <div className="muted">{nap ? t('Nap') : isMeasured(n) ? t('Time asleep') : t('Time in bed')} · {fmtClock(bedH)} – {fmtClock(wakeH)}</div>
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
          <div style={{ borderTop: '1px solid var(--line-soft)', marginTop: 16, paddingTop: 16 }}>
            {n.stages.segs?.length ? <Hypnogram night={{ ...n, bedH }} /> : <StageBar stages={n.stages} />}
            <div style={{ height: 16 }} />
            <StageList stages={n.stages} />
          </div>
        )}
        {score && (
          <div style={{ borderTop: '1px solid var(--line-soft)', marginTop: 16, paddingTop: 16, display: 'grid', gap: 12 }}>
            {scoreLines(score, hm(n.hours), hm(sleepGoal(s))).map((x) => (
              <div key={x.key}>
                <div className="row" style={{ gap: 8 }}>
                  <span style={{ fontWeight: 600 }}>{x.name}</span>
                  <span className="muted" style={{ fontSize: 12 }}>{x.why}</span>
                  <span className="spacer" />
                  <span className="num muted">{x.got == null ? '—' : t('{n} of {total}', { n: num(x.got), total: num(x.of) })}</span>
                </div>
                <div className="bar" style={{ marginTop: 8 }}>
                  <span style={{ width: `${((x.got ?? 0) / x.of) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
        {(n.note || feel) && (
          <div style={{ borderTop: '1px solid var(--line-soft)', marginTop: 16, paddingTop: 16 }}>
            {feel && <div className="muted">{t('It felt: {feel}', { feel: feel === 'bad' ? t('Bad') : feel === 'ok' ? t('OK') : t('Good') })}</div>}
            {n.note && <div dir="auto" style={{ marginTop: feel ? 4 : 0, overflowWrap: 'anywhere' }}>{n.note}</div>}
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** The goal every sleep chart, score and badge goes by, the bedtime, and the habit that ticks itself. */
export function SleepPlanForm({ onClose }: { onClose: () => void }) {
  const s = useData();
  const { busy, run } = useSave();
  const p = sleepPrefs(s);
  const usual = usualTimes(s.nights);
  const saved = s.habits.find((h) => h.auto === 'sleep');
  const [goal, setGoal] = useState(p.goal);
  const [bed, setBed] = useState<number | null>(p.bed);
  const [habit, setHabit] = useState(!!saved);
  const unsaved = useUnsaved([goal, bed, habit]);
  const bedBy = usual ? (((usual.wake - goal) % 24) + 24) % 24 : null;
  const now = bed ?? bedtimeOf({ ...s, profile: { ...s.profile, sleep: { ...p, bed: null } } });
  const save = () => {
    const sleep: SleepPrefs = { ...p, goal, bed };
    run(
      async () => {
        const st = await api.updateMe({ sleep });
        if (habit && !saved) return api.addHabit({ name: 'Sleep', color: 'purple', target: 'Daily', days: '1111111', auto: 'sleep' });
        if (!habit && saved) return api.deleteHabit(saved.id);
        return st;
      },
      t('Saved'),
      onClose
    );
  };
  return (
    <Dialog title={t('Sleep goal')} onClose={onClose} unsaved={unsaved} onSubmit={save} footer={<FormFoot onCancel={onClose} busy={busy} />}>
      <div className="form-grid">
        <Field label={t('Hours a night')} full hint={goal < 7 ? t('Most adults need 7 hours or more.') : usual ? t('You usually sleep {time}.', { time: hm(usual.hours) }) : t('Most adults do well on 7 to 9 hours.')}>
          <select className="select" value={goal} onChange={(e) => setGoal(Number(e.target.value))} style={{ maxWidth: 200 }}>
            {Array.from({ length: 33 }, (_, i) => 4 + i / 4).map((h) => (
              <option key={h} value={h}>{hm(h)}</option>
            ))}
          </select>
        </Field>
        <Field label={t('Bedtime')} full hint={bed == null ? (usual ? t('{time}, from your last {n} nights', { time: fmtClock(usual.bed), n: num(usual.count) }) : t('Orpit learns it after 3 nights with times.')) : undefined}>
          <div className="row" style={{ gap: 12 }}>
            <Seg value={bed == null ? 'usual' : 'set'} onChange={(v) => setBed(v === 'usual' ? null : usual?.bed ?? 23)} options={[['usual', t('My usual')], ['set', t('Pick a time')]]} />
            {bed != null && <input className="input" type="time" aria-label={t('In bed by')} value={clockValue(bed)} onChange={(e) => e.target.value && setBed(parseClock(e.target.value))} style={{ width: 140 }} />}
          </div>
        </Field>
        {bedBy != null && now != null && Math.abs(clockDiff(now, bedBy)) * 60 > 10 && (
          <div className="full muted" style={{ fontSize: 14 }}>{t('To get {goal} before your usual {wake} wake-up, be in bed by {time}.', { goal: hm(goal), wake: fmtClock(usual!.wake), time: fmtClock(bedBy) })}</div>
        )}
        <Field label={t('Sleep habit')} full hint={saved && !habit ? t('Its check-ins go with it. Your nights stay, and you can add it back here any time.') : t('Ticks itself on nights that reach your goal.')}>
          <Switch on={habit} onChange={setHabit} label={t('Sleep habit')} />
        </Field>
        <div className="full faint" style={{ fontSize: 12 }}>{t('The wind-down reminder and the morning message are set on your phone.')}</div>
      </div>
    </Dialog>
  );
}
