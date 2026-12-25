import React from 'react';
import { num, t, tData } from './i18n';
import { hm } from './lib/format';
import { Glyph } from './lib/appIcons';
import { Pressable } from './ui';

/**
 * A habit Orpit ticks itself (Steps, Sleep), in Home's list for today. Instead
 * of a checkbox it shows how far along the goal is: the circle fills and turns
 * into the tick when it's reached. Tapping opens what it's counted from.
 */
function AutoHabitRow({ name, label, line, icon, done, total, share, onOpen }: { name: string; label: string; line: string; icon: (color: string) => React.ReactNode; done: boolean; total: number; share: number; onOpen: () => void }) {
  const pct = Math.min(1, Math.max(0, share));
  const S = 26;
  const W = 2.5;
  const R = (S - W) / 2;
  const C = 2 * Math.PI * R;
  return (
    <Pressable block
      onClick={onOpen}
      aria-label={label}
      style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 16px', borderBottom: '1px solid var(--hairline)', cursor: 'pointer' }}
    >
      <div style={{ position: 'relative', width: S, height: S, flex: 'none' }}>
        <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} aria-hidden style={{ position: 'absolute', inset: 0 }}>
          <circle cx={S / 2} cy={S / 2} r={R} style={{ fill: done ? 'var(--indigo)' : 'none', stroke: done ? 'var(--indigo)' : 'var(--text3)', strokeWidth: done ? W : 1.5, opacity: done ? 1 : 0.6, transition: 'fill .25s' }} />
          {!done && pct > 0 && (
            <circle
              cx={S / 2}
              cy={S / 2}
              r={R}
              transform={`rotate(-90 ${S / 2} ${S / 2})`}
              style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: W, strokeLinecap: 'round', strokeDasharray: `${C * pct} ${C}`, transition: 'stroke-dasharray .6s cubic-bezier(.2,.8,.2,1)' }}
            />
          )}
        </svg>
        {/* What it counts in the middle, so a part-filled circle doesn't read as loading. */}
        {!done && (
          <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {icon(pct > 0 ? 'var(--indigo)' : 'var(--text3)')}
          </span>
        )}
        {done && (
          <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ position: 'absolute', left: 6, top: 6, fill: 'none', stroke: 'var(--surface)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d="M4 9l3.2 3.2L13.5 5.5" />
          </svg>
        )}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: done ? 'var(--text3)' : 'var(--text)', transition: 'color .2s' }}>{name}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {line}
        </div>
        {/* How far along the goal, under the count: the bar most of the row is about. */}
        {!done && (
          <div style={{ height: 4, borderRadius: 'var(--r-pill)', background: 'var(--hairline)', marginTop: 8, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${pct * 100}%`, borderRadius: 'var(--r-pill)', background: 'var(--indigo)', transition: 'width .6s cubic-bezier(.2,.8,.2,1)' }} />
          </div>
        )}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', flex: 'none', fontVariantNumeric: 'tabular-nums' }}>{total}</div>
    </Pressable>
  );
}

export function StepsHabitRow({ done, total, goal, count, onOpen }: { done: boolean; total: number; goal: number; count: number; onOpen: () => void }) {
  return (
    <AutoHabitRow
      name={tData('Steps')}
      label={t('Steps: {n} of {goal}', { n: num(count), goal: num(goal) })}
      line={t('{n} of {goal} steps', { n: num(count), goal: num(goal) })}
      icon={(c) => <StepsIcon size={12} color={c} />}
      done={done}
      total={total}
      share={goal ? count / goal : 0}
      onOpen={onOpen}
    />
  );
}

/** Last night against the goal; `hours` is null until it's logged. */
export function SleepHabitRow({ done, total, goal, hours, onOpen }: { done: boolean; total: number; goal: number; hours: number | null; onOpen: () => void }) {
  const line = hours == null ? t('Ticks itself once last night is in') : t('{time} of {goal}', { time: hm(hours), goal: hm(goal) });
  return (
    <AutoHabitRow
      name={tData('Sleep')}
      label={`${tData('Sleep')}. ${line}`}
      line={line}
      icon={(c) => <Glyph name="moon" size={12} color={c} />}
      done={done}
      total={total}
      share={hours == null ? 0 : hours / goal}
      onOpen={onOpen}
    />
  );
}

/** A pair of footprints. */
export function StepsIcon({ size = 20, color = 'var(--indigo)' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden style={{ fill: color }}>
      <path d="M8.2 3c1.9 0 3.1 1.9 3 4.4-.1 2.2-1 4-1.2 5.3l-4.6.8C5 12 4.4 10.4 4.6 8 4.8 5.2 6.3 3 8.2 3zM5.7 15l4.5-.8c.3 2.1-.4 4-2.1 4.3-1.6.3-2.3-1.3-2.4-3.5zM15.8 6c1.9 0 3.4 2.2 3.6 5 .2 2.4-.4 4-.8 5.5l-4.6-.8c-.2-1.3-1.1-3.1-1.2-5.3-.1-2.5 1.1-4.4 3-4.4zM13.8 17.2l4.5.8c-.1 2.2-.8 3.8-2.4 3.5-1.7-.3-2.4-2.2-2.1-4.3z" />
    </svg>
  );
}
