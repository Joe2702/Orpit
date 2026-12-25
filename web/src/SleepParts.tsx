import React from 'react';
import { bandName, scoreBand, sourceName, type SleepScore } from './lib/nights';
import { fmtClock, minutes } from './lib/format';
import type { Night, NightStages } from './types';
import { num, t, tk } from './i18n';

// The pictures of a night: its score, and what kind of sleep it was. Drawn in
// Sleep's own violet, deeper for deeper sleep, on the phone and the website
// (there inside .core-parts, which gives the phone's names the website's values).

const text2 = 'var(--text2)';
const mix = (pct: number) => `color-mix(in srgb, var(--area-sleep) ${pct}%, var(--surface))`;

export type StageKey = 'awake' | 'rem' | 'light' | 'deep';
/** Shallowest first, as every sleep chart stacks them. */
export const STAGES: { key: StageKey; code: 'a' | 'r' | 'l' | 'd'; name: string; fill: string }[] = [
  { key: 'awake', code: 'a', name: tk('Awake'), fill: 'var(--amber)' },
  { key: 'rem', code: 'r', name: tk('REM'), fill: mix(62) },
  { key: 'light', code: 'l', name: tk('Core'), fill: mix(36) },
  { key: 'deep', code: 'd', name: tk('Deep'), fill: 'var(--area-sleep)' },
];

/** Where a night came from, small enough to sit beside its day: a watch, or this phone. The night's own page says it in words. */
export function SourceMark({ source }: { source: string }) {
  return (
    <svg role="img" aria-label={t('From {app}', { app: sourceName(source) })} width={15} height={15} viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: text2, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      {source === 'Phone' ? (
        <><rect x="6.5" y="2.5" width="11" height="19" rx="2.6" /><path d="M11 18h2" /></>
      ) : (
        <><rect x="5.5" y="6.5" width="13" height="11" rx="3" /><path d="M8.5 6.5l.7-4h5.6l.7 4M8.5 17.5l.7 4h5.6l.7-4" /></>
      )}
    </svg>
  );
}

/** A score out of 100 in its ring. */
export function ScoreRing({ score, size = 64 }: { score: SleepScore; size?: number }) {
  const w = Math.max(5, size * 0.09);
  const r = (size - w) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span role="img" aria-label={t('Sleep score {n} out of 100, {band}', { n: num(score.total), band: bandName(scoreBand(score.total)) })} style={{ position: 'relative', width: size, height: size, flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width={size} height={size} aria-hidden style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)', fill: 'none', strokeWidth: w }}>
        <circle cx={size / 2} cy={size / 2} r={r} style={{ stroke: mix(16) }} />
        <circle cx={size / 2} cy={size / 2} r={r} style={{ stroke: 'var(--area-sleep)', strokeLinecap: 'round', strokeDasharray: `${(c * score.total) / 100} ${c}`, transition: 'stroke-dasharray .8s cubic-bezier(.2,.8,.2,1)' }} />
      </svg>
      <span aria-hidden style={{ fontSize: size >= 90 ? 'var(--t-large)' : 'var(--t-title3)', fontWeight: 700, letterSpacing: '-.03em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{num(score.total)}</span>
    </span>
  );
}

const total = (s: NightStages) => s.awake + s.rem + s.light + s.deep;

/** How much of the night was each kind, as one bar. */
export function StageBar({ stages, height = 10 }: { stages: NightStages; height?: number }) {
  const all = total(stages);
  const order = [...STAGES].reverse();
  return (
    <div role="img" aria-label={order.map((x) => `${t(x.name)} ${minutes(stages[x.key])}`).join(', ')} style={{ display: 'flex', gap: 2, height, borderRadius: 'var(--r-pill)', overflow: 'hidden' }}>
      {order.filter((x) => stages[x.key] > 0).map((x) => (
        <span key={x.key} style={{ flex: `${stages[x.key] / all} 1 0`, minWidth: 3, background: x.fill }} />
      ))}
    </div>
  );
}

/** What each kind came to, under the bar or the chart. */
export function StageList({ stages }: { stages: NightStages }) {
  const all = total(stages);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px 16px' }}>
      {[...STAGES].reverse().map((x) => (
        <div key={x.key} style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span aria-hidden style={{ width: 10, height: 10, borderRadius: 3, flex: 'none', background: x.fill }} />
          <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', color: text2 }}>{t(x.name)}</span>
          <span style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
            {minutes(stages[x.key])}
            <span style={{ fontWeight: 400, color: text2 }}> {t('{n}%', { n: num(Math.round((stages[x.key] / all) * 100)) })}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** The night hour by hour: which kind of sleep it was at each moment. Only the last month's nights have it. */
export function Hypnogram({ night, height = 132 }: { night: Pick<Night, 'bedH' | 'wakeH' | 'stages'>; height?: number }) {
  const segs = night.stages?.segs;
  if (!segs?.length || night.bedH == null) return null;
  const end = Math.max(...segs.map(([at, len]) => at + len));
  const row = 100 / STAGES.length;
  // On the hour, two or three apart, clear of both ends.
  const first = Math.ceil(night.bedH) * 60 - Math.round(night.bedH * 60);
  const every = end > 420 ? 180 : 120;
  const ticks: number[] = [];
  for (let m = first; m < end - 45; m += every) if (m > 45) ticks.push(m);
  const pct = (m: number) => `${(m / end) * 100}%`;
  const said = STAGES.map((x) => `${t(x.name)} ${minutes(night.stages![x.key])}`).join(', ');
  return (
    <div style={{ display: 'flex', gap: 8 }}>
      <div aria-hidden style={{ position: 'relative', height, flex: 'none', display: 'flex', flexDirection: 'column' }}>
        {STAGES.map((x) => (
          <span key={x.key} style={{ flex: 1, display: 'flex', alignItems: 'center', fontSize: 'var(--t-cap2)', color: text2 }}>{t(x.name)}</span>
        ))}
      </div>
      {/* Time runs left to right in Arabic too, as on a watch's own chart. */}
      <div dir="ltr" style={{ flex: 1, minWidth: 0 }}>
        <div role="img" aria-label={said} style={{ position: 'relative', height }}>
          {STAGES.map((x, i) => (
            <div key={x.key} style={{ position: 'absolute', insetInline: 0, top: `${row * (i + 0.5)}%`, borderTop: '1px dashed var(--hairline)' }} />
          ))}
          {segs.map(([at, len, code], i) => {
            const at2 = STAGES.findIndex((x) => x.code === code);
            return <div key={i} style={{ position: 'absolute', left: pct(at), width: `max(2px, ${pct(len)})`, top: `${row * at2 + row * 0.18}%`, height: `${row * 0.64}%`, borderRadius: 3, background: STAGES[at2].fill }} />;
          })}
        </div>
        <div aria-hidden style={{ position: 'relative', height: 18, marginTop: 4, fontSize: 'var(--t-cap2)', color: text2, whiteSpace: 'nowrap' }}>
          <span style={{ position: 'absolute', left: 0 }}>{fmtClock(night.bedH)}</span>
          {ticks.filter((m) => m > end * 0.24 && m < end * 0.76).map((m) => (
            <span key={m} style={{ position: 'absolute', left: pct(m), transform: 'translateX(-50%)' }}>{fmtClock(night.bedH! + m / 60)}</span>
          ))}
          <span style={{ position: 'absolute', right: 0 }}>{fmtClock(night.bedH + end / 60)}</span>
        </div>
      </div>
    </div>
  );
}

/** The three parts of a score and what each was, in words. */
export function scoreLines(s: SleepScore, hours: string, goal: string): { key: string; name: string; got: number | null; of: number; why: string }[] {
  const off = s.bedtime?.off ?? 0;
  return [
    { key: 'length', name: t('How long'), got: s.length.got, of: 50, why: t('{time} of your {goal} goal', { time: hours, goal }) },
    {
      key: 'bedtime',
      name: t('Bedtime'),
      got: s.bedtime?.got ?? null,
      of: 30,
      why: !s.bedtime ? t('Counts after 3 nights with times') : Math.abs(off) <= 15 ? t('On time') : off > 0 ? t('{time} later than your bedtime', { time: minutes(off) }) : t('{time} earlier than your bedtime', { time: minutes(-off) }),
    },
    {
      key: 'rest',
      name: t('Interruptions'),
      got: s.rest?.got ?? null,
      of: 20,
      why: !s.rest ? t('Needs a watch that reads sleep stages') : t('{time} awake', { time: minutes(s.rest.awake) }),
    },
  ];
}
