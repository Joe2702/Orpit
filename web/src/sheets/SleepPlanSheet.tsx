import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { fmtClock, hm, parseClock } from '../lib/format';
import { bedtimeOf, clockDiff, LEADS, sleepPrefs, usualTimes } from '../lib/nights';
import { healthHub, healthPrefs, healthSupported } from '../lib/health';
import { ensureNotificationPermission, isNative } from '../lib/notify';
import { setPhoneSleep, usePhoneSleep } from '../lib/phoneSleep';
import { backgroundStatus, requestBackground } from '../lib/steps';
import { IconChevron } from '../icons';
import type { SleepPrefs } from '../types';
import { num, t } from '../i18n';
import { Pressable, Segmented, toggleKnob, toggleTrack } from '../ui';

const card: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: 16, marginBottom: 12 };
const head: React.CSSProperties = { fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' };
const note: React.CSSProperties = { fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5 };

const GOAL_MIN = 4;
const GOAL_MAX = 12;
const STEP = 0.25;

/**
 * What someone aims for and how Orpit helps them get there, in one place: the
 * goal every sleep chart, score and badge goes by, the bedtime, and what
 * happens by itself. Each choice saves as it's made.
 */
export function SleepPlanSheet() {
  const { state, open, mutateOpt, haptic, showToast, confirm } = useStore();
  const s = state!;
  const p = sleepPrefs(s);
  const usual = usualTimes(s.nights);
  const bed = bedtimeOf(s);
  const habit = s.habits.find((h) => h.auto === 'sleep');
  const native = isNative();
  const [busy, setBusy] = useState(false);

  const save = (patch: Partial<SleepPrefs>) => {
    haptic(8);
    const sleep = { ...p, ...patch };
    mutateOpt((st) => ({ ...st, profile: { ...st.profile, sleep } }), () => api.updateMe({ sleep })).catch(() => {});
  };

  // A reminder nobody can see is worse than none, so turning one on asks the
  // phone first and says so when the answer is no.
  const allowed = async () => {
    if (!native || (await ensureNotificationPermission())) return true;
    showToast(t('Allow notifications for Orpit in your phone’s settings first'));
    return false;
  };
  const setWind = async (on: boolean) => {
    if (on && !(await allowed())) return;
    haptic(8);
    mutateOpt((st) => ({ ...st, profile: { ...st.profile, windDown: on } }), () => api.updateMe({ windDown: on })).catch(() => {});
  };
  const setMorning = async (on: boolean) => {
    if (on && !(await allowed())) return;
    save({ morning: on });
    // Android asks once more before an app may read health data while closed.
    if (on && healthPrefs().on) {
      const bg = await backgroundStatus();
      if (bg.available && !bg.granted) await requestBackground();
    }
  };
  // Android's own noticing, for anyone without a watch.
  const phone = usePhoneSleep();
  const setPhone = async (on: boolean) => {
    haptic(8);
    if (!(await setPhoneSleep(on))) showToast(t('Allow Physical activity for Orpit in your phone’s settings first'));
  };

  const setHabit = async () => {
    if (busy) return;
    if (!habit) {
      haptic();
      setBusy(true);
      mutateOpt((st) => st, () => api.addHabit({ name: 'Sleep', color: 'purple', target: 'Daily', days: '1111111', auto: 'sleep' }), t('Sleep is in your habits')).catch(() => {}).finally(() => setBusy(false));
      return;
    }
    if (!(await confirm({ title: t('Remove the Sleep habit?'), message: t('Its check-ins go with it. Your nights stay, and you can add it back here any time.'), confirmLabel: t('Remove'), danger: true }))) return;
    mutateOpt((st) => ({ ...st, habits: st.habits.filter((h) => h.id !== habit.id), checkins: st.checkins.filter((c) => c.habitId !== habit.id) }), () => api.deleteHabit(habit.id), t('Sleep habit removed')).catch(() => {});
  };

  const step = (by: number) => {
    const goal = Math.min(GOAL_MAX, Math.max(GOAL_MIN, p.goal + by));
    if (goal !== p.goal) save({ goal });
  };
  const stepBtn = (by: number, label: string, off: boolean) => (
    <Pressable
      onClick={off ? undefined : () => step(by)}
      aria-label={label}
      aria-disabled={off}
      className={off ? undefined : 'press92'}
      style={{ width: 48, height: 48, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb, var(--area-sleep) 14%, var(--surface))', color: 'color-mix(in srgb, var(--area-sleep) 80%, var(--text))', opacity: off ? 0.4 : 1, cursor: off ? 'default' : 'pointer' }}
    >
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' }}>
        <path d={by > 0 ? 'M10 4v12M4 10h12' : 'M4 10h12'} />
      </svg>
    </Pressable>
  );

  const toggleRow = (title: string, sub: string, on: boolean, onToggle: () => void, first = false) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, ...(first ? {} : { borderTop: '1px solid var(--hairline)', marginTop: 12, paddingTop: 12 }) }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{title}</div>
        <div style={{ ...note, marginTop: 2 }}>{sub}</div>
      </div>
      <Pressable className="hit" role="switch" aria-checked={on} aria-label={title} onClick={onToggle} style={toggleTrack(on)}>
        <div style={toggleKnob(on)} />
      </Pressable>
    </div>
  );

  // Bed by then for the goal, before their usual waking time. Only said when
  // it isn't roughly what they do already.
  const bedBy = usual ? (((usual.wake - p.goal) % 24) + 24) % 24 : null;
  const bedByOff = bedBy != null && bed != null ? Math.abs(clockDiff(bed, bedBy)) * 60 : 0;
  const connected = healthPrefs().on;

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 16px' }}>{t('Sleep goal')}</div>

      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          {stepBtn(-STEP, t('15 minutes less'), p.goal <= GOAL_MIN)}
          <div style={{ textAlign: 'center', minWidth: 0 }}>
            <div aria-live="polite" style={{ fontSize: 'var(--t-large)', fontWeight: 700, letterSpacing: '-.03em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }}>{hm(p.goal)}</div>
            <div style={{ ...head, marginTop: 2 }}>{t('a night')}</div>
          </div>
          {stepBtn(STEP, t('15 minutes more'), p.goal >= GOAL_MAX)}
        </div>
        <div style={{ ...note, textAlign: 'center', marginTop: 12 }}>
          {p.goal < 7 ? t('Most adults need 7 hours or more.') : usual ? t('You usually sleep {time}.', { time: hm(usual.hours) }) : t('Most adults do well on 7 to 9 hours.')}
        </div>
      </div>

      <div style={card}>
        <div style={{ ...head, marginBottom: 12 }}>{t('Bedtime')}</div>
        <Segmented
          label={t('Bedtime')}
          options={[{ value: 'usual', label: t('My usual') }, { value: 'set', label: t('Pick a time') }]}
          value={p.bed == null ? 'usual' : 'set'}
          onChange={(v) => save({ bed: v === 'usual' ? null : (usual ? Math.round(usual.bed * 12) / 12 % 24 : 23) })}
        />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12, minHeight: 44 }}>
          {p.bed == null ? (
            <span style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5 }}>
              {usual ? t('{time}, from your last {n} nights', { time: fmtClock(usual.bed), n: num(usual.count) }) : t('Orpit learns it after 3 nights with times.')}
            </span>
          ) : (
            <>
              <span style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{t('In bed by')}</span>
              <input
                type="time"
                aria-label={t('In bed by')}
                value={`${String(Math.floor(Math.round(p.bed * 60) / 60) % 24).padStart(2, '0')}:${String(Math.round(p.bed * 60) % 60).padStart(2, '0')}`}
                onChange={(e) => e.target.value && save({ bed: parseClock(e.target.value) })}
                style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-sm) * var(--sq))', padding: '8px 12px', minHeight: 44, outline: 'none', fontVariantNumeric: 'tabular-nums' }}
              />
            </>
          )}
        </div>
        {bedBy != null && bedByOff > 10 && (
          <div style={{ ...note, marginTop: 8 }}>{t('To get {goal} before your usual {wake} wake-up, be in bed by {time}.', { goal: hm(p.goal), wake: fmtClock(usual!.wake), time: fmtClock(bedBy) })}</div>
        )}
      </div>

      <div style={card}>
        <div style={{ ...head, marginBottom: 12 }}>{t('By itself')}</div>
        {toggleRow(t('Wind-down reminder'), bed == null ? t('Starts once Orpit knows your bedtime.') : t('At {time}, {n} minutes before bed.', { time: fmtClock(bed - p.lead / 60), n: num(p.lead) }), !!s.profile.windDown, () => void setWind(!s.profile.windDown), true)}
        {s.profile.windDown && (
          <Segmented label={t('Minutes before bed')} options={LEADS.map((n) => ({ value: n, label: t('{n} min', { n: num(n) }) }))} value={p.lead} onChange={(lead) => save({ lead })} style={{ marginTop: 12 }} />
        )}
        {phone.available && toggleRow(t('Notice when I sleep'), t('This phone works it out from its movement and light. No watch needed.'), phone.on, () => void setPhone(!phone.on))}
        {native && toggleRow(t('Morning message'), connected || phone.on ? t('How you slept, once your night is in.') : t('Asks if you slept at your usual times, so logging is one tap.'), p.morning, () => void setMorning(!p.morning))}
        {toggleRow(t('Sleep habit'), t('Ticks itself on nights that reach your goal.'), !!habit, () => void setHabit())}
      </div>

      {healthSupported() && (
        <Pressable block onClick={() => open('health')} className="pressRow" style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{healthHub()}</div>
            <div style={{ ...note, marginTop: 2 }}>{connected ? t('Your nights come in from here.') : t('Connect it and your nights log themselves.')}</div>
          </div>
          <IconChevron />
        </Pressable>
      )}
    </div>
  );
}
