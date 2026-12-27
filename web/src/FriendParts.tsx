import React from 'react';
import { date, num, t } from './i18n';
import { weekDays } from './lib/friends';

// What the phone app and the website both draw for friends. Apart from ui.tsx
// so the website can use it without the phone app's store.

/** A ring that fills with how much of their plan someone kept, round their photo. */
export function Ring({ pct, color = 'var(--indigo)', size = 52, children }: { pct: number | null; color?: string; size?: number; children: React.ReactNode }) {
  const w = 3;
  const r = (size - w) / 2;
  const round = 2 * Math.PI * r;
  return (
    <span style={{ position: 'relative', width: size, height: size, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width={size} height={size} aria-hidden style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="color-mix(in srgb, var(--text2) 18%, transparent)" strokeWidth={w} />
        {!!pct && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeDasharray={`${(round * Math.min(100, pct)) / 100} ${round}`} style={{ transition: 'stroke-dasharray .6s cubic-bezier(.2,.8,.2,1)' }} />}
      </svg>
      {children}
    </span>
  );
}

/** The last seven days as bars, with their letters: which day was missed says more than how many. */
export function WeekBars({ week, color, height = 28 }: { week: (number | boolean | null)[]; color: string; height?: number }) {
  const days = weekDays();
  const said = week.map((v, i) => `${date(days[i], { weekday: 'long' })}: ${v == null ? t('nothing planned') : `${num(Math.round(Number(v) * 100))}%`}`).join(', ');
  return (
    <div role="img" aria-label={said} style={{ display: 'flex', gap: 8 }}>
      {week.map((v, i) => {
        const n = v == null ? 0 : Math.min(1, Number(v));
        return (
          <span key={i} style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'flex', alignItems: 'flex-end', height, borderRadius: 'calc(var(--r-sm) * var(--sq))', overflow: 'hidden', background: `color-mix(in srgb, var(--text2) ${v == null ? 6 : 14}%, transparent)` }}>
              <span style={{ width: '100%', height: `${n ? Math.max(12, n * 100) : 0}%`, background: color, borderRadius: 'inherit' }} />
            </span>
            <span style={{ display: 'block', textAlign: 'center', marginTop: 4, fontSize: 'var(--t-cap2)', fontWeight: 600, color: i === 6 ? 'var(--text)' : 'var(--text2)' }}>{date(days[i], { weekday: 'narrow' })}</span>
          </span>
        );
      })}
    </div>
  );
}
