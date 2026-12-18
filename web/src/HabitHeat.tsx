import React, { useEffect, useMemo, useRef } from 'react';
import type { AppState } from './types';
import { Pressable } from './ui';
import { HEAT_OPS } from './lib/charts';
import { dayShares, heatLevel, heatWeeks } from './lib/habitDay';
import { dayLetter, startOfDay, WEEK_STARTS_ON } from './lib/period';
import { date, num, t } from './i18n';

/**
 * The habits heatmap over whatever History shows: a week or a month as a
 * calendar, a year or all time as a column per week that slides sideways. Each
 * day is shaded by how much of its plan got done, and tapping one picks it.
 */
export function HabitHeat({ state, from, until, calendar, picked, onPick, now = Date.now() }: {
  state: Pick<AppState, 'habits' | 'checkins'>;
  from: number;
  /** Up to, not including: the period's end, which may be days from now. */
  until: number;
  calendar: boolean;
  picked: number | null;
  onPick: (day: number) => void;
  now?: number;
}) {
  const share = useMemo(() => dayShares(state), [state.habits, state.checkins]);
  const weeks = useMemo(() => heatWeeks(from, until), [from, until]);
  const today = startOfDay(now);

  // A long stretch opens at its newest end: today, or the year's last week.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const at = el.querySelector<HTMLElement>('[data-today]') ?? el.querySelector<HTMLElement>('[data-last]');
    if (!at) return;
    const box = el.getBoundingClientRect();
    const cell = at.getBoundingClientRect();
    el.scrollLeft += getComputedStyle(el).direction === 'rtl' ? cell.left - box.left - 4 : cell.right - box.right + 4;
  }, [from, until, calendar]);

  const cell = (day: number | null, key: number, last: boolean) => {
    const size: React.CSSProperties = calendar ? { width: '100%', aspectRatio: '1' } : { width: 22, height: 22 };
    if (day == null) return <span key={key} aria-hidden style={size} />;
    if (day > today)
      return <span key={key} aria-hidden style={{ ...size, borderRadius: calendar ? 'calc(var(--r-sm) * var(--sq))' : 'calc(4px * var(--sq))', border: '1px solid var(--hairline)' }} />;
    const s = share(day);
    const level = heatLevel(s);
    return (
      <Pressable
        key={key}
        onClick={() => onPick(day)}
        aria-pressed={picked === day}
        aria-label={`${date(day, { weekday: 'long', day: 'numeric', month: 'long' })}. ${s.planned ? t('{n} of {total} habits done', { n: num(s.done), total: num(s.planned) }) : t('Nothing scheduled')}`}
        data-today={day === today ? '' : undefined}
        data-last={last ? '' : undefined}
        style={{
          ...size,
          flex: 'none',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          borderRadius: calendar ? 'calc(var(--r-sm) * var(--sq))' : 'calc(4px * var(--sq))',
          outline: picked === day ? '2px solid var(--text)' : undefined,
          outlineOffset: 1,
          background: level ? `color-mix(in srgb, var(--area-habits) ${Math.round(HEAT_OPS[level] * 100)}%, transparent)` : 'color-mix(in srgb, var(--text2) 12%, transparent)',
          // The strongest two shades are nearly the full colour: the page's
          // own background reads on them in both themes.
          color: level >= 3 ? 'var(--bg)' : 'var(--text)',
          fontSize: 'var(--t-foot)',
          fontWeight: day === today ? 700 : 500,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {calendar ? date(day, { day: 'numeric' }) : null}
      </Pressable>
    );
  };

  const label: React.CSSProperties = { fontSize: 'var(--t-cap2)', lineHeight: 'var(--lh-cap2)', color: 'var(--text3)', whiteSpace: 'nowrap' };
  const letter = (d: number) => dayLetter((d + WEEK_STARTS_ON) % 7);

  if (calendar)
    return (
      <div role="group" aria-label={t('Habits, day by day')} style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 4 }}>
        {weeks[0].map((_, d) => (
          <span key={d} aria-hidden style={{ ...label, textAlign: 'center', paddingBottom: 4 }}>{letter(d)}</span>
        ))}
        {weeks.flatMap((w, i) => w.map((day, d) => cell(day, i * 7 + d, false)))}
      </div>
    );

  // The first week that holds a month's 1st carries its name.
  const monthOf = (w: (number | null)[], i: number) => {
    const first = w.find((day) => day != null && new Date(day).getDate() === 1);
    const day = first ?? (i === 0 ? w.find((x) => x != null) : null);
    // The opening week's month is dropped when the next one's name follows too close.
    if (day == null || (first == null && weeks.slice(1, 3).some((x) => x.some((y) => y != null && new Date(y).getDate() === 1)))) return '';
    return date(day, { month: 'short' });
  };
  const lastDay = weeks[weeks.length - 1].filter((d): d is number => d != null).pop();
  return (
    <div role="group" aria-label={t('Habits, day by day')} style={{ display: 'flex', gap: 8 }}>
      <div aria-hidden style={{ display: 'grid', gridTemplateRows: '16px repeat(7, 22px)', rowGap: 4, flex: 'none' }}>
        <span />
        {weeks[0].map((_, d) => (
          <span key={d} style={{ ...label, alignSelf: 'center' }}>{d % 2 ? letter(d) : ''}</span>
        ))}
      </div>
      <div ref={scroller} style={{ flex: 1, minWidth: 0, overflowX: 'auto', overscrollBehaviorX: 'contain', display: 'flex', gap: 4, padding: 2, margin: -2 }}>
        {weeks.map((w, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateRows: '16px repeat(7, 22px)', rowGap: 4, flex: 'none', width: 22 }}>
            <span aria-hidden style={{ ...label, overflow: 'visible' }}>{monthOf(w, i)}</span>
            {w.map((day, d) => cell(day, d, day === lastDay))}
          </div>
        ))}
      </div>
    </div>
  );
}
