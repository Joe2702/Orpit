import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { dayKey } from '../lib/format';
import { date, t } from '../i18n';
import { tickBlocked } from '../lib/sections';
import { Pressable } from '../ui';
import { dayLetter } from '../lib/period';

const pad = (n: number) => String(n).padStart(2, '0');

// A month-by-month calendar of a single habit's check-ins, opened from Analytics.
// Tap any past day to fill in (or clear) a missed check-in.
export function HabitCalendarSheet() {
  const { state, sheetData, mutateOpt, haptic, showToast } = useStore();
  const habitId: string = sheetData?.habitId;
  const habit = state!.habits.find((h) => h.id === habitId);
  const col = `var(--${habit?.color || 'teal'})`;
  const doneDays = new Set(state!.checkins.filter((c) => c.habitId === habitId).map((c) => c.day));
  const [offset, setOffset] = useState(0); // months back from the current month

  const now = new Date();
  const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const year = month.getFullYear();
  const mo = month.getMonth();
  const daysInMonth = new Date(year, mo + 1, 0).getDate();
  const firstWd = new Date(year, mo, 1).getDay();
  const cells: (number | null)[] = [...Array(firstWd).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const monthLabel = date(month, { month: 'long', year: 'numeric' });
  const todayStr = dayKey();

  let count = 0;
  for (let d = 1; d <= daysInMonth; d++) if (doneDays.has(`${year}-${pad(mo + 1)}-${pad(d)}`)) count++;

  // Tap a past (or today's) day to toggle its check-in — lets users backfill days
  // they missed. Optimistic so it flips instantly.
  const toggle = (ds: string) => {
    if (ds > todayStr) return; // can't check off the future
    if (tickBlocked(state!, habitId, ds)) {
      haptic([8, 40, 8]);
      showToast(t('This habit’s time has passed'), undefined, 'lock');
      return;
    }
    haptic();
    mutateOpt(
      (s) => {
        const has = s.checkins.some((c) => c.habitId === habitId && c.day === ds);
        return {
          ...s,
          checkins: has
            ? s.checkins.filter((c) => !(c.habitId === habitId && c.day === ds))
            : [...s.checkins, { habitId, day: ds }],
        };
      },
      () => api.toggleHabit(habitId, ds)
    ).catch(() => {});
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '8px 0 16px' }}>
        <span style={{ width: 12, height: 12, borderRadius: '50%', background: col, flex: 'none' }} />
        <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{habit?.name || t('Habit')}</div>
      </div>

      <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
        <div style={{ flex: 1, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px' }}>
          <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, color: col }}>{count}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{t('this month')}</div>
        </div>
        <div style={{ flex: 1, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px' }}>
          <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, color: 'var(--text)' }}>{doneDays.size}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{t('all time')}</div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <Pressable aria-label={t('Previous month')} onClick={() => setOffset(offset + 1)} className="press92 hit" style={{ width: 36, height: 36, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
          <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path className="flip-rtl" d="M11 4l-5 5 5 5" /></svg>
        </Pressable>
        <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)' }}>{monthLabel}</div>
        <Pressable aria-label={t('Next month')} aria-disabled={offset === 0} onClick={() => offset > 0 && setOffset(offset - 1)} className="press92 hit" style={{ width: 36, height: 36, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: offset > 0 ? 'pointer' : 'default', opacity: offset > 0 ? 1 : 0.4 }}>
          <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path className="flip-rtl" d="M7 4l5 5-5 5" /></svg>
        </Pressable>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 8, marginBottom: 8 }}>
        {[0, 1, 2, 3, 4, 5, 6].map(dayLetter).map((d, i) => (
          <div key={i} style={{ textAlign: 'center', fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)' }}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 8 }}>
        {cells.map((day, i) => {
          if (day == null) return <div key={i} />;
          const ds = `${year}-${pad(mo + 1)}-${pad(day)}`;
          const done = doneDays.has(ds);
          const isToday = ds === todayStr;
          const scheduled = (habit?.days || '1111111')[new Date(year, mo, day).getDay()] === '1';
          const future = ds > todayStr;
          const locked = !future && tickBlocked(state!, habitId, ds);
          return (
            <Pressable tabIndex={future ? -1 : 0} aria-label={`${monthLabel.split(' ')[0]} ${day}`} aria-pressed={done} aria-disabled={future}
              key={i}
              onClick={() => toggle(ds)}
              className={future ? undefined : 'press92'}
              style={{
                aspectRatio: '1',
                borderRadius: 'calc(var(--r-sm) * var(--sq))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 'var(--t-foot)',
                fontWeight: 600,
                cursor: future ? 'default' : 'pointer',
                background: done ? col : 'var(--bg)',
                color: done ? '#fff' : 'var(--text)',
                border: isToday && !done ? `1.5px solid ${col}` : '1px solid var(--border)',
                opacity: future || locked ? 0.35 : done || scheduled ? 1 : 0.55,
              }}
            >
              {done ? (
                <svg width="15" height="15" style={{ fill: 'none', stroke: '#fff', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M3 8l3.2 3.2L13 4.5" /></svg>
              ) : (
                day
              )}
            </Pressable>
          );
        })}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 16, textAlign: 'center', lineHeight: 1.5 }}>
        {t('Tap a day to check it off or clear it, including days you forgot to log.')}
      </div>
    </div>
  );
}
