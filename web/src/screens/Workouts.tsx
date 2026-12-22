import React, { useState } from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { BarChart, Donut } from '../lib/charts';
import { listSep, minutes, relLabel } from '../lib/format';
import { Card, ChartCard, DetailHeader, RangeSeg, SectionLabel, Stat, StatRow, TrackerAction, Pressable } from '../ui';
import { SwipeRow } from '../SwipeRow';
import { volume } from '../SetsEditor';
import { useEntryActions } from '../lib/entryActions';
import { UnsyncedDot } from '../UnsyncedDot';
import { areaKey } from '../lib/areas';
import { signedPct, vsPrevious } from '../lib/chartMath';
import { t, tData, tn } from '../i18n';

export function Workouts() {
  const { state, open } = useStore();
  const { remove } = useEntryActions();
  const { d } = useData();
  const P = d.period;
  // Render a page at a time so hundreds of entries don't stall the screen.
  const [shown, setShown] = useState(50);
  const cat = (id: string | null) => (id ? d.catById[id] : undefined);
  // The list follows the period above it, so stepping back to March shows
  // March's sessions rather than the same recent ones under a March chart.
  const list = React.useMemo(
    () => state!.workouts.filter((w) => w.ts >= P.start && w.ts < P.end).sort((a, b) => b.ts - a.ts),
    [state, P.start, P.end]
  );

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <DetailHeader title={t('Workouts')} />
      <TrackerAction label={t('Log workout')} onClick={() => open('workout')} />
      <RangeSeg period={P} />

      {/* One row of figures. The total lives in the chart below, so it isn't
          repeated here; a streak shows only while there is one to protect. */}
      <StatRow>
        <Stat value={d.wCount} label={tn(d.wCount, 'Session', 'Sessions')} />
        <Stat value={d.wAvg ? minutes(d.wAvg) : '—'} label={t('Avg session')} />
        {d.wStreak >= 2 ? <Stat value={tn(d.wStreak, '{n} day', '{n} days')} label={t('In a row')} /> : <Stat value={d.wLongest ? minutes(d.wLongest) : '—'} label={t('Longest')} />}
      </StatRow>

      <ChartCard
        title={t('Workout time')}
        value={d.wTotalMin ? minutes(d.wTotalMin) : '0 min'}
        note={d.compare.workouts == null ? P.caption : `${P.caption} · ${vsPrevious(P.range, P.offset, signedPct(d.compare.workouts))}`}
      >
        <BarChart buckets={d.buckets} values={d.wMinBuckets} color={areaKey('workouts')} avg ghost={d.ghost?.wMin} ghostLabel={d.ghost?.label} format={(v) => minutes(v)} />
      </ChartCard>

      {d.wTypeSegs.length > 0 && (
        <ChartCard title={t('By type')} action={{ label: t('Manage'), onClick: () => open('wcats') }}>
          {/* Wraps: with a large text size the legend drops under the ring
              instead of being squeezed to a sliver beside it. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            <div style={{ position: 'relative', width: 128, height: 128, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Donut segs={d.wTypeSegs} size={128} stroke={16} label={d.wTypeSegs.map((s) => `${tData(s.label)} ${tn(s.value, '{n} session', '{n} sessions')}`).join(listSep())} />
              <div style={{ position: 'absolute', textAlign: 'center' }}>
                <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.03em', color: 'var(--text)' }}>{d.wCount}</div>
                <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: -1 }}>{t('sessions')}</div>
              </div>
            </div>
            <div style={{ flex: '1 1 150px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {d.wTypeSegs.map((s) => (
                <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 3, flex: 'none', background: s.color }} />
                  <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tData(s.label)}</span>
                  <span style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)' }}>{s.value}</span>
                </div>
              ))}
            </div>
          </div>
        </ChartCard>
      )}
      {d.wTypeSegs.length === 0 && d.wCount > 0 && (
        <Pressable block onClick={() => open('wcats')} className="pressRow" style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'center', padding: '8px 0 16px', cursor: 'pointer' }}>
          {t('Add workout types to see how your workouts split up')}
        </Pressable>
      )}

      <SectionLabel style={{ marginTop: 16 }}>{list.length ? `${P.title} · ${tn(list.length, '{n} session', '{n} sessions')}` : P.title}</SectionLabel>
      {list.length === 0 && (
        <Card style={{ padding: '24px 16px', textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>{t('No workouts {phrase}', { phrase: P.phrase })}</Card>
      )}
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', display: list.length ? undefined : 'none' }}>
        {list.slice(0, shown).map((w) => {
          const c = cat(w.catId);
          const cc = c?.color || 'coral';
          const meta =
            tData(c?.name || 'Workout') +
            ' · ' +
            (w.dist
              ? w.dist + (w.kcal ? ' · ' + t('{n} kcal', { n: w.kcal }) : '')
              : w.kcal
              ? t('{n} kcal', { n: w.kcal })
              : w.intensity
              ? t('{level} intensity', { level: tData(w.intensity) })
              : t('{n} min', { n: w.dur }));
          return (
            <SwipeRow
              key={w.id}
              onEdit={() => open('edit', { kind: 'workout', item: w })}
              onDelete={() => remove('workout', w)}
            >
              <Pressable block
                onClick={() => open('edit', { kind: 'workout', item: w })}
                className="pressRow"
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer' }}
              >
                <span style={{ width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', flex: 'none', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <span style={{ width: 13, height: 13, borderRadius: 4, background: `var(--${cc})` }} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{tData(w.name)}</span>
                    {w.source && <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)', padding: '1px 8px', flex: 'none' }}>{w.source}</span>}
                    <UnsyncedDot id={w.id} />
                  </div>
                  <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{meta}</div>
                  {/* Strength sessions get their headline number: total volume. */}
                  {w.sets && w.sets.length > 0 && (
                    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: `var(--${cc})`, marginTop: 4 }}>
                      {tn(w.sets.length, '{n} set', '{n} sets')}
                      {volume(w.sets) > 0 && t(' · {n} total volume', { n: Math.round(volume(w.sets)) })}
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'end', flex: 'none' }}>
                  <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{minutes(w.dur)}</div>
                  <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 1 }}>{relLabel(w.ts)}</div>
                </div>
              </Pressable>
            </SwipeRow>
          );
        })}
      </div>
      {list.length > shown && (
        <Pressable block onClick={() => setShown(shown + 50)} className="press99" style={{ marginTop: 12, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer' }}>
          {t('Show {v} more', { v: Math.min(50, list.length - shown) })}</Pressable>
      )}
    </div>
  );
}
