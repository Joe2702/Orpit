import React, { useState } from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { BarChart, Legend, SleepClock, sleepColor } from '../lib/charts';
import { hm, fmtClock, minutes, relLabel } from '../lib/format';
import { Card, ChartCard, DetailHeader, RangeSeg, SectionLabel, Stat, StatRow, TrackerAction, Pressable } from '../ui';
import { IconSleep } from '../icons';
import { SwipeRow } from '../SwipeRow';
import { Hold } from '../HoldMenu';
import { useItemMenus } from '../lib/itemMenus';
import { useEntryActions } from '../lib/entryActions';
import { UnsyncedDot } from '../UnsyncedDot';
import { areaKey } from '../lib/areas';
import { vsPrevious } from '../lib/chartMath';
import { t, tn } from '../i18n';

export function Sleep() {
  const { state, open } = useStore();
  const menus = useItemMenus();
  const { remove } = useEntryActions();
  const { d } = useData();
  const P = d.period;
  // Render a page at a time so hundreds of nights don't stall the screen.
  const [shown, setShown] = useState(50);
  const list = React.useMemo(
    () => state!.nights.filter((n) => n.ts >= P.start && n.ts < P.end).sort((a, b) => b.ts - a.ts),
    [state, P.start, P.end]
  );
  const none = d.slNights === 0;
  const m = d.compare.sleepMin;
  // "+24 min vs last week", where there is a fair comparison.
  const vs = m == null ? '' : ` · ${vsPrevious(P.range, P.offset, `${m > 0 ? '+' : m < 0 ? '−' : ''}${minutes(Math.abs(m))}`)}`;

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <DetailHeader title={t('Sleep')} />
      <TrackerAction label={t('Log sleep')} onClick={() => open('sleep')} />
      <RangeSeg period={P} />

      <StatRow tip="usual">
        <Stat value={none ? '—' : hm(d.slAvg)} label={t('Average night')} />
        <Stat value={fmtClock(d.avgBed)} label={t('Usual bedtime')} />
        <Stat value={fmtClock(d.avgWake)} label={t('Usual wake-up')} />
      </StatRow>

      {d.sleepByDay ? (
        <ChartCard title={t('When you slept')} note={none ? P.caption : t('{caption} · quality {v}/10', { caption: P.caption, v: d.slAvgQ.toFixed(1) }) + vs}>
          <SleepClock buckets={d.buckets} slots={d.sleepSlots} />
          <Legend items={[{ color: sleepColor(8), label: t('7 to 9 hours') }, { color: sleepColor(6), label: t('Shorter or longer') }]} />
        </ChartCard>
      ) : (
        <ChartCard title={t('Average night')} value={none ? '—' : hm(d.slAvg)} note={P.caption + vs}>
          <BarChart buckets={d.buckets} values={d.slSeries} color={areaKey('sleep')} max={10} band={[7, 9]} bandLabel={t('7–9 h goal')} dots={P.range === 'Year'} min={P.range === 'Year' ? 4 : 0} avg summary="average" summaryValue={d.slNights ? d.slAvg : null} format={(v) => hm(v)} />
          <Legend items={[{ color: 'color-mix(in srgb, var(--area-sleep) 12%, transparent)', label: t('7 to 9 hours, the healthy range') }]} />
        </ChartCard>
      )}

      <Card tip="steady" style={{ padding: '16px 16px', marginBottom: 24, display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={{ width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
          <svg width="20" height="20" viewBox="0 0 22 22" aria-hidden style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d={d.slConsistGood ? 'M5 12l4 4 8-9' : d.bedDevMin == null ? 'M11 6v5l3 2' : 'M11 5v7M11 16v.5'} />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>
            {d.bedDevMin == null ? t('Consistency') : d.slConsistGood ? t('Steady bedtime') : t('Bedtime moves around')}
          </div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 }}>
            {d.bedDevMin == null
              ? t('Log three nights with bed and wake times to see how regular your sleep is')
              : d.slConsistGood
              ? t('You usually go to bed within {n} min of {v}', { n: Math.round(d.bedDevMin), v: fmtClock(d.avgBed) })
              : t('Your bedtime varies by about {n} min around {v}', { n: Math.round(d.bedDevMin), v: fmtClock(d.avgBed) })}
          </div>
        </div>
      </Card>

      <SectionLabel>{list.length ? `${P.title} · ${tn(list.length, '{n} night', '{n} nights')}` : P.title}</SectionLabel>
      {list.length === 0 && (
        <Card style={{ padding: '24px 16px', textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>{t('No nights logged {phrase}', { phrase: P.phrase })}</Card>
      )}
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', display: list.length ? undefined : 'none' }}>
        {list.slice(0, shown).map((n) => (
          <SwipeRow key={n.id} onEdit={() => open('edit', { kind: 'sleep', item: n })} onDelete={() => remove('sleep', n)}>
            <Hold items={() => menus.night(n)}>
            <Pressable block
              onClick={() => open('edit', { kind: 'sleep', item: n })}
              className="pressRow"
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer' }}
            >
              <span style={{ width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', flex: 'none', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <IconSleep c="var(--area-sleep)" size={20} />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{relLabel(n.ts)}</span>
                  {n.source && <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)', padding: '1px 8px', flex: 'none' }}>{n.source}</span>}
                  <UnsyncedDot id={n.id} />
                </div>
                <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2 }}>
                  {n.bedH != null && n.wakeH != null ? `${fmtClock(n.bedH)} – ${fmtClock(n.wakeH)} · ` : ''}
                  {t('Quality {q}/10', { q: n.quality })}
                </div>
              </div>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>{hm(n.hours)}</div>
            </Pressable>
            </Hold>
          </SwipeRow>
        ))}
      </div>
      {list.length > shown && (
        <Pressable block onClick={() => setShown(shown + 50)} className="press99" style={{ marginTop: 12, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer' }}>
          {t('Show {v} more', { v: Math.min(50, list.length - shown) })}</Pressable>
      )}
    </div>
  );
}
