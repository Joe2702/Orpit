import React, { useEffect, useRef } from 'react';
import { useStore } from './store';
import { api } from './api';
import { changeDraft, restLeft, useDraft } from './lib/gymStore';
import { clock, fitnessOf } from './lib/training';
import { onLive, syncLive } from './lib/liveSync';
import { cancelRest, scheduleRest } from './lib/notify';
import { playRestOver } from './lib/restSound';
import { dayKey } from './lib/format';
import { addDays, startOfDay } from './lib/period';
import { useNow } from './screens/workouts/clock';
import { Pressable } from './Pressable';
import { num, t, tData } from './i18n';
import type { Checkin } from './types';

/**
 * Renders nothing. Ends the rest wherever in the app someone is (a sound, a
 * buzz, and a notification when the phone is in a pocket), and ticks the
 * habit linked to working out when a workout lands.
 */
export function GymWatcher() {
  const { state, haptic, showToast, screen, mutateOpt } = useStore();
  const live = useDraft('live');
  const f = fitnessOf(state?.profile);
  const until = live?.rest?.until ?? 0;
  const on = useRef({ sound: f.sound, screen });
  on.current = { sound: f.sound, screen };

  useEffect(() => {
    if (!until) {
      void cancelRest();
      return;
    }
    void scheduleRest(until, t('Rest is over'), t('Time for your next set.'));
    const end = () => {
      const late = Date.now() - until;
      changeDraft('live', (d) => (d.rest?.until === until ? { ...d, rest: null } : d));
      // Reopened well after it ended: the notification already said so.
      if (late > 4000 || document.visibilityState !== 'visible') return;
      void cancelRest();
      haptic([14, 70, 28]);
      if (on.current.sound) playRestOver();
      if (on.current.screen !== 'wlive') showToast(t('Rest is over'));
    };
    const id = setTimeout(end, Math.max(0, until - Date.now()));
    // A phone asleep stops its timers; look again the moment it wakes.
    const wake = () => {
      if (document.visibilityState === 'visible' && Date.now() >= until) end();
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [until, haptic, showToast]);

  // ---- The Lock Screen, the Dynamic Island and the watch ----
  const custom = state?.exercises;
  const outside = useRef(() => {});
  outside.current = () => void syncLive(f, custom);
  useEffect(() => {
    // Typing changes the draft with every key; the Lock Screen can wait for the end of it.
    const id = setTimeout(() => outside.current(), 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, custom, f.unit, f.dist, f.rest]);
  useEffect(() => {
    const look = () => document.visibilityState === 'visible' && outside.current();
    document.addEventListener('visibilitychange', look);
    const off = onLive(look);
    return () => {
      document.removeEventListener('visibilitychange', look);
      off();
    };
  }, []);

  // ---- The linked habit ----
  const habitId = f.habitId;
  const workouts = state?.workouts;
  const habit = state?.habits.find((h) => h.id === habitId);
  const checkins = state?.checkins;
  useEffect(() => {
    if (!habit || !workouts?.length) return;
    const from = addDays(startOfDay(Date.now()), -1);
    const days = new Set(workouts.filter((w) => w.ts >= from).map((w) => dayKey(w.ts)));
    if (!days.size) return;
    const done = readTicked();
    for (const day of days) {
      const key = `${habit.id}|${day}`;
      // Once a day: unticked by hand, it stays unticked.
      if (done.includes(key)) continue;
      done.push(key);
      saveTicked(done);
      const has = (list: Checkin[]) => list.some((c) => c.habitId === habit.id && c.day === day);
      if (has(checkins ?? [])) continue;
      mutateOpt((s) => (has(s.checkins) ? s : { ...s, checkins: [...s.checkins, { habitId: habit.id, day }] }), () => api.setHabit(habit.id, day, true)).catch(() => {});
    }
  }, [habit, workouts, checkins, mutateOpt]);

  return null;
}

const TICKED = 'orbit_gym_ticked';
function readTicked(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(TICKED) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function saveTicked(v: string[]): void {
  try {
    localStorage.setItem(TICKED, JSON.stringify(v.slice(-20)));
  } catch {
    /* at worst it ticks once more */
  }
}

/** A workout going on behind the other screens: its clock, the rest left, and a tap back to it. */
export function GymBar() {
  const { go } = useStore();
  const live = useDraft('live');
  const now = useNow(1000, !!live);
  if (!live) return null;
  const rest = restLeft(live, now);
  return (
    <div style={{ position: 'absolute', insetInline: 0, bottom: 'calc(88px + var(--tab-lift, 0px))', zIndex: 39, padding: '0 16px', pointerEvents: 'none' }}>
      <Pressable
        block
        onClick={() => go('wlive')}
        className="press99"
        aria-label={t('Back to your workout')}
        style={{ pointerEvents: 'auto', position: 'relative', minHeight: 48, display: 'flex', alignItems: 'center', gap: 12, padding: '8px 20px', borderRadius: 'var(--r-pill)', cursor: 'pointer', animation: 'fadeUp .3s ease', boxShadow: 'var(--glass-shadow)' }}
      >
        <span aria-hidden className="glass-strong" style={{ position: 'absolute', inset: 0, borderRadius: 'inherit' }} />
        <span aria-hidden style={{ position: 'relative', width: 8, height: 8, borderRadius: '50%', background: 'var(--area-workouts)', animation: 'orbitPulse 1.6s ease-in-out infinite', flex: 'none' }} />
        <span dir="auto" className="own-line" style={{ position: 'relative', flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{live.name ? tData(live.name) : t('Workout')}</span>
        <span style={{ position: 'relative', fontSize: 'var(--t-sub)', fontWeight: 600, color: rest ? 'var(--indigo)' : 'var(--text2)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>
          {rest ? t('Rest {time}', { time: clock(rest) }) : clock(Math.max(0, Math.floor((now - live.startedAt) / 1000)))}
        </span>
      </Pressable>
    </div>
  );
}

/** The rest running, at the bottom where the thumb is. */
export function RestBar() {
  const { haptic } = useStore();
  const running = useDraft('live')?.rest;
  const now = useNow(250, !!running);
  if (!running) return null;
  const { until, total } = running;
  const left = restLeft({ rest: running }, now);
  const add = (secs: number) => {
    haptic(8);
    changeDraft('live', (d) => (d.rest ? { ...d, rest: { ...d.rest, until: Math.max(Date.now(), d.rest.until + secs * 1000), total: Math.max(d.rest.total + secs, 1) } } : d));
  };
  const side = (label: string, secs: number) => (
    <Pressable onClick={() => add(secs)} aria-label={label} className="press92" style={{ width: 52, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb, var(--text) 10%, transparent)', color: 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer', fontVariantNumeric: 'tabular-nums' }}>
      <bdi dir="ltr">{secs > 0 ? `+${num(secs)}` : `−${num(-secs)}`}</bdi>
    </Pressable>
  );
  return (
    <div style={{ position: 'absolute', insetInline: 0, bottom: 0, zIndex: 30, padding: '0 16px calc(12px + env(safe-area-inset-bottom))', pointerEvents: 'none' }}>
      <div className="glass-strong" style={{ position: 'relative', pointerEvents: 'auto', maxWidth: 480, margin: '0 auto', borderRadius: 'calc(var(--r-xl) * var(--sq))', animation: 'fadeUp .3s ease' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px 8px' }}>
          {side(t('15 seconds less'), -15)}
          <div role="timer" style={{ flex: 1, textAlign: 'center' }}>
            <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, lineHeight: 1.1, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{clock(left)}</div>
            <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)' }}>{t('Rest')}</div>
          </div>
          {side(t('15 seconds more'), 15)}
          <Pressable
            onClick={() => {
              haptic(8);
              changeDraft('live', (d) => ({ ...d, rest: null }));
            }}
            className="press92"
            style={{ height: 44, padding: '0 16px', borderRadius: 'var(--r-pill)', background: 'var(--indigo)', color: 'var(--on-accent)', fontSize: 'var(--t-foot)', fontWeight: 700, cursor: 'pointer' }}
          >
            {t('Skip')}
          </Pressable>
        </div>
        <div aria-hidden style={{ height: 4, margin: '0 20px 12px', borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb, var(--text) 12%, transparent)', overflow: 'hidden' }}>
          <div style={{ height: '100%', borderRadius: 'var(--r-pill)', width: `${Math.min(100, ((until - now) / 1000 / total) * 100)}%`, background: 'var(--area-workouts)', transition: 'width .25s linear' }} />
        </div>
      </div>
    </div>
  );
}
