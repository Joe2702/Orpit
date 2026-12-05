import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { Spark } from '../lib/charts';
import { dayKey, money0 } from '../lib/format';
import { startOfDay } from '../lib/period';
import { netWorthPoints, NW_RANGES, rangeFrom, earliestDay, type NwRange } from '../lib/netWorth';
import { Card } from '../ui';
import { areaKey } from '../lib/areas';
import { t, tn } from '../i18n';

// Net worth, with the range picked like on a stock chart: the last week,
// month, three months, six months or year, or two days of your own. It is the
// one money figure that is true whatever period the rest of the screen shows.

const KEY = 'orbit_nw_range';
const DAY = 864e5;

const remembered = (): NwRange => {
  try {
    const v = localStorage.getItem(KEY) as NwRange | null;
    return v && NW_RANGES.some((r) => r.id === v) ? v : '6m';
  } catch {
    return '6m';
  }
};
/** "2026-11-29" from a date field, as local midnight. */
const fromField = (v: string): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null;
};

export function NetWorthCard({ netWorth, accounts }: { netWorth: number; accounts: number }) {
  const { state, go, haptic } = useStore();
  const now = Date.now();
  const today = startOfDay(now);
  const [range, setRange] = useState<NwRange>(remembered);
  const [from, setFrom] = useState(() => today - 29 * DAY);
  const [to, setTo] = useState(today);

  const pick = (r: NwRange) => {
    haptic(6);
    setRange(r);
    try {
      localStorage.setItem(KEY, r);
    } catch {
      /* only a convenience */
    }
  };

  const points = useMemo(
    () => (range === 'custom' ? netWorthPoints(state!, from, to, now) : netWorthPoints(state!, rangeFrom(range, now), now, now)).points,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state!.txns, state!.accounts, state!.archive, range, from, to]
  );
  const change = points.length > 1 ? points[points.length - 1].value - points[0].value : 0;
  const over = NW_RANGES.find((r) => r.id === range)!.over;
  // Three dates under the line: where it starts, the middle and where it ends.
  const marks = points.length > 2 ? [points[0], points[Math.floor((points.length - 1) / 2)], points[points.length - 1]] : points;
  const field = { height: 40, flex: 1, minWidth: 0, borderRadius: 'calc(12px * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', padding: '0 12px', fontSize: 15, outline: 'none' } as const;

  return (
    <Card style={{ padding: '16px 16px 16px', marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>{t('Net worth')}</div>
        <span tabIndex={0} onClick={() => go('faccounts')} role="button" className="hit" style={{ fontSize: 13, fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
          {tn(accounts, '{n} account', '{n} accounts')}
        </span>
      </div>
      <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)', marginTop: 8, lineHeight: 1.1 }}>{(netWorth < 0 ? '−' : '') + money0(netWorth)}</div>
      <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>
        {Math.round(change) === 0 ? (
          t('No change')
        ) : (
          <>
            <span style={{ fontWeight: 600, color: change > 0 ? 'var(--text)' : 'var(--danger)' }}>
              {change > 0 ? '+' : '−'}
              {money0(change)}
            </span>{' '}
            {t(over)}
          </>
        )}
      </div>

      <div role="radiogroup" aria-label={t('Range')} style={{ display: 'flex', gap: 2, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(12px * var(--sq))', padding: 4, marginTop: 16 }}>
        {NW_RANGES.map((r) => {
          const on = r.id === range;
          return (
            <div
              key={r.id}
              role="radio"
              aria-checked={on}
              tabIndex={0}
              onClick={() => pick(r.id)}
              onKeyDown={(e) => e.key === 'Enter' && pick(r.id)}
              style={{ flex: 1, textAlign: 'center', padding: '8px 0', borderRadius: 'calc(8px * var(--sq))', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', ...(on ? { background: 'var(--seg-thumb)', color: 'var(--text)', boxShadow: 'var(--seg-thumb-shadow)' } : { color: 'var(--text2)' }) }}
            >
              {t(r.label)}
            </div>
          );
        })}
      </div>

      {range === 'custom' && (
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <input type="date" aria-label={t('From')} style={field} value={dayKey(from)} min={dayKey(earliestDay(now))} max={dayKey(to)} onChange={(e) => fromField(e.target.value) != null && setFrom(fromField(e.target.value)!)} />
          <input type="date" aria-label={t('To')} style={field} value={dayKey(to)} min={dayKey(from)} max={dayKey(today)} onChange={(e) => fromField(e.target.value) != null && setTo(fromField(e.target.value)!)} />
        </div>
      )}

      <div style={{ height: 64, marginTop: 16 }}>
        <Spark
          values={points.map((p) => p.value)}
          colorKey={areaKey('money')}
          w={300}
          h={64}
          area
          sw={2.4}
          label={
            points.length > 1
              ? t('Net worth {change} {over}: from {from} to {to}.', {
                  change: `${change >= 0 ? '+' : '−'}${money0(change)}`,
                  over: t(over),
                  from: (points[0].value < 0 ? '−' : '') + money0(points[0].value),
                  to: (points[points.length - 1].value < 0 ? '−' : '') + money0(points[points.length - 1].value),
                })
              : t('No data yet')
          }
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: 'var(--text3)' }}>
        {marks.map((p, i) => (
          <span key={p.ts} style={{ color: i === marks.length - 1 ? 'var(--text)' : undefined, fontWeight: i === marks.length - 1 ? 600 : 500 }}>
            {p.label}
          </span>
        ))}
      </div>
    </Card>
  );
}
