import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { ScrubChart, type ScrubPoint } from '../lib/ScrubChart';
import { dayKey, money0, moneySign } from '../lib/format';
import { startOfDay } from '../lib/period';
import { netWorthPoints, NW_RANGES, rangeFrom, earliestDay, type NwRange } from '../lib/netWorth';
import { accountBalance } from '../lib/ledger';
import { inNetWorth, setNwExcluded, useNwExcludedVersion } from '../lib/nwExclude';
import { BackButton, Card, Segmented, Pressable } from '../ui';
import { areaKey } from '../lib/areas';
import { t, tn } from '../i18n';

// Net worth, with the range picked like on a stock chart: the last week,
// month, three months, six months or year, or two days of your own. It is the
// one money figure that is true whatever period the rest of the screen shows.
// Run a finger along the line to read any day on it; tap it to open the chart
// on a screen of its own, where accounts can be left out of the total.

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
const signed = (v: number) => moneySign(v < 0 ? '−' : '') + money0(v);

/** The range, the line's points, and the figure a finger is on. Shared by the card and the screen. */
function useNetWorth() {
  const { state, haptic } = useStore();
  const now = Date.now();
  const today = startOfDay(now);
  const [range, setRange] = useState<NwRange>(remembered);
  const [from, setFrom] = useState(() => today - 29 * DAY);
  const [to, setTo] = useState(today);
  const [scrub, setScrub] = useState<ScrubPoint | null>(null);
  const excluded = useNwExcludedVersion();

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
    [state!.txns, state!.accounts, state!.archive, range, from, to, excluded]
  );
  const onScrub = (p: ScrubPoint | null) => {
    if (p && p.ts !== scrub?.ts) haptic(4);
    setScrub(p);
  };
  return { now, today, range, pick, from, setFrom, to, setTo, points, scrub, onScrub };
}

type NW = ReturnType<typeof useNetWorth>;

/** The big figure, and under it the change: over the range, or up to the day under the finger. */
function Figure({ nw, total, big }: { nw: NW; total: number; big?: boolean }) {
  const { points, scrub, range } = nw;
  const first = points[0]?.value ?? 0;
  const shown = scrub ? scrub.value : total;
  const change = (scrub ? scrub.value : points.length ? points[points.length - 1].value : total) - first;
  const over = NW_RANGES.find((r) => r.id === range)!.over;
  return (
    <>
      {/* A long figure gets smaller before it runs off the screen. */}
      <div style={{ fontSize: `clamp(var(--t-title3), ${(128 / signed(shown).length).toFixed(1)}vw, ${big ? 'var(--t-large)' : 'var(--t-title1)'})`, fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)', marginTop: 8, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{signed(shown)}</div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4, minHeight: 18 }}>
        {scrub ? (
          <>
            <span style={{ fontWeight: 600, color: 'var(--text)' }}>{scrub.title}</span>
            {points.length > 1 && Math.round(change) !== 0 && <span> · {moneySign(change > 0 ? '+' : '−') + money0(change)}</span>}
          </>
        ) : Math.round(change) === 0 ? (
          t('No change')
        ) : (
          <>
            <span style={{ fontWeight: 600, color: change > 0 ? 'var(--text)' : 'var(--danger)' }}>{moneySign(change > 0 ? '+' : '−') + money0(change)}</span> {t(over)}
          </>
        )}
      </div>
    </>
  );
}

function Controls({ nw }: { nw: NW }) {
  const { range, pick, from, setFrom, to, setTo, now, today } = nw;
  const field = { height: 40, flex: 1, minWidth: 0, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', padding: '0 12px', fontSize: 'var(--t-sub)', outline: 'none' } as const;
  return (
    <>
      <Segmented
        label={t('Range')}
        options={NW_RANGES.map((r) => ({ value: r.id, label: t(r.label) }))}
        value={range}
        onChange={pick}
        style={{ borderRadius: 'calc(var(--r-sm) * var(--sq))', marginTop: 16 }}
        optionStyle={{ borderRadius: 'calc(var(--r-sm) * var(--sq))', whiteSpace: 'nowrap' }}
      />
      {range === 'custom' && (
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <input type="date" aria-label={t('From')} style={field} value={dayKey(from)} min={dayKey(earliestDay(now))} max={dayKey(to)} onChange={(e) => fromField(e.target.value) != null && setFrom(fromField(e.target.value)!)} />
          <input type="date" aria-label={t('To')} style={field} value={dayKey(to)} min={dayKey(from)} max={dayKey(today)} onChange={(e) => fromField(e.target.value) != null && setTo(fromField(e.target.value)!)} />
        </div>
      )}
    </>
  );
}

function Line({ nw, height, onTap }: { nw: NW; height: number; onTap?: () => void }) {
  const { points, range, onScrub } = nw;
  const change = points.length > 1 ? points[points.length - 1].value - points[0].value : 0;
  const over = NW_RANGES.find((r) => r.id === range)!.over;
  // Three dates under the line: where it starts, the middle and where it ends.
  const marks = points.length > 2 ? [points[0], points[Math.floor((points.length - 1) / 2)], points[points.length - 1]] : points;
  return (
    <>
      <div style={{ marginTop: 16 }}>
        <ScrubChart
          points={points}
          colorKey={areaKey('money')}
          height={height}
          onScrub={onScrub}
          onTap={onTap}
          label={
            points.length > 1
              ? t('Net worth {change} {over}: from {from} to {to}.', {
                  change: moneySign(change >= 0 ? '+' : '−') + money0(change),
                  over: t(over),
                  from: signed(points[0].value),
                  to: signed(points[points.length - 1].value),
                })
              : t('No data yet')
          }
        />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 'var(--t-cap2)', color: 'var(--text3)' }}>
        {marks.map((p, i) => (
          <span key={p.ts} style={{ color: i === marks.length - 1 ? 'var(--text)' : undefined, fontWeight: i === marks.length - 1 ? 600 : 500 }}>
            {p.label}
          </span>
        ))}
      </div>
    </>
  );
}

export function NetWorthCard({ netWorth, accounts }: { netWorth: number; accounts: number }) {
  const { state, go } = useStore();
  const nw = useNetWorth();
  const counted = state!.accounts.filter((a) => inNetWorth(a.id)).length;
  return (
    <Card style={{ padding: '16px 16px 16px', marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ flex: 1, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Net worth')}</div>
        <Pressable inline onClick={() => go('faccounts')} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
          {counted < accounts ? t('{n} of {total} accounts', { n: String(counted), total: String(accounts) }) : tn(accounts, '{n} account', '{n} accounts')}
        </Pressable>
      </div>
      <Figure nw={nw} total={netWorth} />
      <Controls nw={nw} />
      <Line nw={nw} height={64} onTap={() => go('networth')} />
    </Card>
  );
}

/** The chart on a screen of its own, bigger to run a finger along, with the accounts to count. */
export function NetWorthScreen() {
  const { state, back, haptic } = useStore();
  const nw = useNetWorth();
  useNwExcludedVersion();
  const accSums = state!.archive?.accSums || {};
  const accounts = state!.accounts.map((a) => ({ ...a, balance: accountBalance(a, state!.txns, accSums[a.id] || 0) }));
  const total = accounts.filter((a) => inNetWorth(a.id)).reduce((s, a) => s + a.balance, 0);
  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{t('Net worth')}</div>
      </div>
      <Figure nw={nw} total={total} big />
      <Controls nw={nw} />
      <Line nw={nw} height={240} />

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', margin: '28px 4px 8px' }}>{t('Counted in net worth')}</div>
      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {accounts.map((a, i) => {
          const on = inNetWorth(a.id);
          return (
            <Pressable
              block
              key={a.id}
              role="switch"
              aria-checked={on}
              onClick={() => {
                haptic(8);
                setNwExcluded(a.id, on);
              }}
              className="pressRow"
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderTop: i ? '1px solid var(--border)' : undefined, cursor: 'pointer' }}
            >
              <span aria-hidden style={{ width: 10, height: 10, borderRadius: '50%', flex: 'none', background: `var(--${a.color || 'indigo'})`, opacity: on ? 1 : 0.35 }} />
              <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-body)', color: on ? 'var(--text)' : 'var(--text2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
              <span style={{ fontSize: 'var(--t-sub)', fontVariantNumeric: 'tabular-nums', color: on ? 'var(--text)' : 'var(--text3)', textDecoration: on ? undefined : 'line-through' }}>{signed(a.balance)}</span>
              <span aria-hidden style={{ width: 44, height: 26, borderRadius: 'var(--r-pill)', flex: 'none', background: on ? 'var(--indigo)' : 'var(--surface2)', border: '1px solid var(--border)', position: 'relative', transition: 'background .2s' }}>
                <span style={{ position: 'absolute', top: 2, insetInlineStart: on ? 20 : 2, width: 20, height: 20, borderRadius: '50%', background: 'var(--surface)', boxShadow: '0 1px 2px rgba(0,0,0,.2)', transition: 'inset-inline-start .2s' }} />
              </span>
            </Pressable>
          );
        })}
      </Card>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', margin: '8px 4px 0', lineHeight: 1.45 }}>
        {t('Leave an account out to see your net worth without it. Its balance and payments stay as they are.')}
      </div>
    </div>
  );
}
