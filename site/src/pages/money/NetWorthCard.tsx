import { useMemo, useState } from 'react';
import { useData } from '../../store';
import { netWorthPoints, NW_RANGES, rangeFrom, earliestDay, type NwRange } from '@core/lib/netWorth';
import { dayKey, money0, moneyShort, moneySign } from '@core/lib/format';
import { startOfDay } from '@core/lib/period';
import { LineChart } from '../../charts/charts';
import { Seg } from '../../ui/kit';
import { t } from '../../i18n';

// Net worth like a stock chart: pick the last week, month, three months, six
// months or year, or two days of your own. The range is remembered in this
// browser.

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

export function NetWorthCard() {
  const s = useData();
  const now = Date.now();
  const today = startOfDay(now);
  const [range, setRange] = useState<NwRange>(remembered);
  const [from, setFrom] = useState(() => today - 29 * DAY);
  const [to, setTo] = useState(today);

  const pick = (r: NwRange) => {
    setRange(r);
    try {
      localStorage.setItem(KEY, r);
    } catch {
      /* only a convenience */
    }
  };

  const { points } = useMemo(
    () => (range === 'custom' ? netWorthPoints(s, from, to, now) : netWorthPoints(s, rangeFrom(range, now), now, now)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.txns, s.accounts, s.archive, range, from, to]
  );
  const first = points[0]?.value ?? 0;
  const last = points[points.length - 1]?.value ?? 0;
  const delta = last - first;
  const over = NW_RANGES.find((r) => r.id === range)!.over;

  return (
    <div className="card c8">
      <div className="card-head" style={{ flexWrap: 'wrap' }}>
        <span className="card-title">{t('Net worth')}</span>
        <span className="card-sub">
          {Math.round(delta) === 0 ? (
            t('No change')
          ) : (
            <>
              <span className="num" style={{ fontWeight: 600, color: delta > 0 ? 'var(--good)' : 'var(--bad)' }}>
                {moneySign(delta > 0 ? '+' : '−') + money0(delta)}
              </span>{' '}
              {t(over)}
            </>
          )}
        </span>
        <span className="spacer" />
        <Seg value={range} onChange={pick} options={NW_RANGES.map((r) => [r.id, t(r.label)] as [NwRange, string])} />
      </div>
      {range === 'custom' && (
        <div className="row" style={{ gap: 12, padding: '12px 16px 0', flexWrap: 'wrap' }}>
          <label className="row" style={{ gap: 8 }}>
            <span className="faint">{t('From')}</span>
            <input className="input" type="date" style={{ width: 160 }} value={dayKey(from)} min={dayKey(earliestDay(now))} max={dayKey(to)} onChange={(e) => fromField(e.target.value) != null && setFrom(fromField(e.target.value)!)} />
          </label>
          <label className="row" style={{ gap: 8 }}>
            <span className="faint">{t('To')}</span>
            <input className="input" type="date" style={{ width: 160 }} value={dayKey(to)} min={dayKey(from)} max={dayKey(today)} onChange={(e) => fromField(e.target.value) != null && setTo(fromField(e.target.value)!)} />
          </label>
        </div>
      )}
      <div className="card-body">
        <LineChart
          height={240}
          zeroBased
          fmt={moneyShort}
          tipFmt={(v) => moneySign(v < 0 ? '−' : '') + money0(v)}
          label={t('Net worth')}
          data={points.map((p) => ({ label: p.label, title: p.title, value: p.value }))}
        />
      </div>
    </div>
  );
}
