import React from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { BarChart, Donut } from '../lib/charts';
import { areaKey } from '../lib/areas';
import { signedPct, vsPrevious } from '../lib/chartMath';
import { ago, listSep, money0, moneyShort, moneySign } from '../lib/format';
import { Card, ChartCard, RangeSeg, SectionLabel, Stat, StatRow, Pressable } from '../ui';
import { TxnRow } from './TxnRow';
import { NetWorthCard } from './NetWorthCard';
import { smsEnabled, smsSupported } from '../lib/smsSync';
import { bankHeardAt } from '../lib/bankSetup';
import { payHeardAt } from '../lib/applePay';
import { useStartBankTracking } from '../lib/bankTracking';
import { isIOS } from '../lib/platform';
import { QuickLogTips } from './Empty';
import { findRecurring, monthlyCost } from '../lib/subscriptions';
import { merchantKey } from '../lib/merchants';
import type { TxnFocus } from '../lib/txnFocus';
import { t, tData, tn } from '../i18n';

const OFFER_KEY = 'orbit_bank_offer_dismissed';

const HUB: { label: string; icon: string; screen: any; desc: (d: any, s: any) => string }[] = [
  { label: t('Transactions'), icon: 'M4 6h12M4 10h12M4 14h8', screen: 'ftxns', desc: (d) => `${d.txnCount} ${d.period.phrase}` },
  { label: t('Budgets'), icon: 'M10 3v14M3 10h14', screen: 'fbudgets', desc: (d) => tn(d.budgets.length, '{n} active', '{n} active') },
  { label: t('Goals'), icon: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM10 7v3l2 2', screen: 'fgoals', desc: (d) => tn(d.goals.length, '{n} saving', '{n} saving') },
  { label: t('Accounts'), icon: 'M3 6h14v9H3zM3 9.5h14M6 12.5h3', screen: 'faccounts', desc: (d) => money0(d.netWorth) },
  { label: t('Recurring'), icon: 'M5 8a5 5 0 0 1 9-2M15 5v3h-3M15 12a5 5 0 0 1-9 2M5 15v-3h3', screen: 'frecurring', desc: (d) => t('{amount} a month', { amount: money0(d.recurringMonthly) }) },
  { label: t('Categories'), icon: 'M4 4h5v5H4zM11 4h5v5h-5zM4 11h5v5H4zM11 11h5v5h-5z', screen: 'fcats', desc: (_d, s) => tn(s.fcats.length, '{n} set', '{n} set') },
  { label: t('Insights'), icon: 'M4 15V8M9 15V4M14 15v-5', screen: 'finsights', desc: () => t('Month vs last') },
];

/** Marks a row that opens what it summarises. */
const Chevron = () => (
  <svg width="12" height="12" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text3)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
    <path className="flip-rtl" d="M7 4l5 5-5 5" />
  </svg>
);

export function Finances() {
  const { state, go, open } = useStore();
  const startTracking = useStartBankTracking();
  // Offered here until it's on or turned down: Money is where someone
  // typing in every coffee would most want to hear they don't have to. An
  // iPhone can't read bank messages, so there it offers the quick ways to
  // log by hand instead (Siri and the widget), until it's put away.
  const ios = isIOS();
  const [offer, setOffer] = React.useState(() => {
    try {
      return (ios || (smsSupported() && !smsEnabled())) && localStorage.getItem(OFFER_KEY) !== '1';
    } catch {
      return ios || (smsSupported() && !smsEnabled());
    }
  });
  const found = React.useMemo(() => findRecurring(state!).filter((f) => !f.income), [state]);
  const dismissOffer = () => {
    setOffer(false);
    try {
      localStorage.setItem(OFFER_KEY, '1');
    } catch {
      /* shows again next time; harmless */
    }
  };
  const { d } = useData();
  const P = d.period;
  // Every chart below opens the payments it was drawn from.
  const wholePeriod: TxnFocus = { title: P.caption, start: P.start, end: P.end };
  const openSpending = (focus: TxnFocus, cat?: string) => go('ftxns', { focus, cat });

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      {/* A tab now, so a large title and no back arrow. Adding is the tab
          bar's +, which opens the money composer here (lib/plus). */}
      <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)', marginBottom: 16 }}>{t('Money')}</div>

      {offer && ios && (
        <Card style={{ padding: '16px 16px', marginBottom: 16 }}>
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', marginBottom: 12 }}>{t('Log spending in seconds')}</div>
          <QuickLogTips />
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <Pressable
              onClick={() => open('expense')}
              className="press99 hit"
              style={{ flex: 1, height: 42, borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'var(--indigo)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' }}
            >
              {t('Add expense')}
            </Pressable>
            <Pressable onClick={dismissOffer} className="press99 hit" style={{ flex: 1, height: 42, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' }}>
              {t('Got it')}
            </Pressable>
          </div>
        </Card>
      )}

      {/* On an iPhone, payments come in through ready-made automations
          (sheets/ShortcutSetup), and a bank's texts can be pasted too: always
          one tap away. */}
      {ios && (
        <div style={{ marginBottom: 16, background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' }}>
          {([
            ['iosBank', 'M4 4h12v9H8l-4 3V4Z M7.5 8.5h5', t('Automatic bank payments'), bankHeardAt() ? t('On · last heard from your bank {when}', { when: ago(bankHeardAt()) }) : t('One minute to set up, once')],
            ['applePay', 'M3 6h14v9H3zM3 9.3h14M6 12.4h3', t('Apple Pay payments'), payHeardAt() ? t('On · last payment {when}', { when: ago(payHeardAt()) }) : t('One minute to set up, once')],
          ] as const).map(([sheet, d, title, sub], i) => (
            <Pressable block key={sheet} onClick={() => open(sheet)} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderTop: i ? '1px solid var(--hairline)' : 'none', cursor: 'pointer' }}>
              <span aria-hidden style={{ width: 36, height: 36, flex: 'none', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <svg width="18" height="18" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={d} /></svg>
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{title}</span>
                <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{sub}</span>
              </span>
              <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}><path className="flip-rtl" d="M8 4l6 6-6 6" /></svg>
            </Pressable>
          ))}
        </div>
      )}

      {offer && !ios && (
        <Card style={{ padding: '16px 16px', marginBottom: 16 }}>
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{t('Track spending automatically')}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, marginTop: 4 }}>
            {t('Orpit can turn the payment alerts your bank and wallet send into entries, with each account’s real balance. No typing.')}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <Pressable
              onClick={() => startTracking().then((ok) => ok && setOffer(false))}
              className="press99 hit"
              style={{ flex: 1, height: 42, borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'var(--indigo)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' }}
            >
              {t('Turn on')}
            </Pressable>
            <Pressable onClick={dismissOffer} className="press99 hit" style={{ flex: 1, height: 42, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', color: 'var(--text)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer' }}>
              {t('Not now')}
            </Pressable>
          </div>
        </Card>
      )}

      {/* Net worth leads, because it is the one figure that is true whatever
          range is picked below: opening balances, every account, every row.
          The card it replaces said "Current balance" over the sum of a year of
          income minus spending — account balances left out — so it disagreed
          with the Accounts screen by tens of thousands. */}
      <NetWorthCard netWorth={d.netWorth} accounts={d.accounts.length} />

      {d.safe && (
        // The question people open a money app with: can I afford this?
        <Card tip="safe" style={{ padding: '16px 16px', marginBottom: 16 }}>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Safe to spend this month')}</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 'var(--t-title1)', fontWeight: 700, letterSpacing: '-.03em', color: d.safe.left < 0 ? 'var(--danger)' : 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
              {moneySign(d.safe.left < 0 ? '−' : '') + money0(d.safe.left)}
            </span>
            {d.safe.left > 0 && (
              <span style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>
                {d.safe.daysLeft === 1
                  ? t('left for today')
                  : t('about {amount} a day for {days}', { amount: money0(d.safe.perDay), days: tn(d.safe.daysLeft, '{n} day', '{n} days') })}
              </span>
            )}
          </div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', marginTop: 4, lineHeight: 1.45 }}>
            {d.safe.left < 0
              ? t('Over what this month allows.')
              : d.safe.basis === 'income'
                ? d.safe.billsLeft > 0
                  ? t('After {amount} in bills still due.', { amount: money0(d.safe.billsLeft) })
                  : t('From this month’s income, after what’s been spent.')
                : t('What’s left in this month’s budgets.')}
          </div>
        </Card>
      )}

      {/* Every account at a glance, each with where its figure comes from. A
          balance a bank reported an hour ago and one typed in last spring
          deserve different amounts of trust, and the card says which it is. */}
      {d.accounts.length > 0 && (
        <div data-tip="accounts" style={{ display: 'flex', gap: 8, overflowX: 'auto', margin: '-4px -20px 16px', padding: '4px 20px 8px', scrollSnapType: 'x proximity', scrollPaddingInline: 20 }}>
          {d.accounts.map((a) => {
            const fromBank = a.smsBalanceTs != null;
            const tracked = (a.smsLinks || []).length > 0;
            return (
              <Pressable
                key={a.id}
                onClick={() => open('account', { id: a.id, name: a.name, type: a.type, color: a.color, opening: a.opening })}
                className="press99"
                style={{ flex: 'none', minWidth: 148, maxWidth: 200, background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: '12px 16px', cursor: 'pointer', scrollSnapAlign: 'start' }}
              >
                <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tData(a.name)}</div>
                <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, letterSpacing: '-.02em', color: a.balance < 0 ? 'var(--danger)' : 'var(--text)', marginTop: 4, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                  {moneySign(a.balance < 0 ? '−' : '') + money0(a.balance)}
                </div>
                <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text3)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
                  {tracked && <span aria-hidden style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--indigo)', flex: 'none' }} />}
                  {fromBank ? t('Bank said · {date}', { date: ago(a.smsBalanceTs!) }) : tracked ? t('Tracked from SMS') : tData(a.type)}
                </div>
              </Pressable>
            );
          })}
        </div>
      )}

      {d.reviewCount > 0 && (
        <Pressable block onClick={() => go('freview')} className="press99" style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', boxShadow: 'var(--shadow)', padding: '12px 16px', marginBottom: 16, cursor: 'pointer' }}>
          <span style={{ width: 26, height: 26, borderRadius: '50%', flex: 'none', background: 'var(--indigo)', color: 'var(--on-accent)', fontSize: 'var(--t-foot)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', fontVariantNumeric: 'tabular-nums' }}>{d.reviewCount > 99 ? '99' : d.reviewCount}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{tn(d.reviewCount, 'One payment to check', '{n} payments to check')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{tn(d.reviewCount, 'Orpit wasn’t sure what it was', 'Orpit wasn’t sure what these were')}</div>
          </div>
          <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path className="flip-rtl" d="M7 4l5 5-5 5" />
          </svg>
        </Pressable>
      )}

      {found.length > 0 && (
        <Pressable block onClick={() => go('frecurring')} className="press99" style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', boxShadow: 'var(--shadow)', padding: '12px 16px', marginBottom: 16, cursor: 'pointer' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>
              {found.length === 1 ? t('{name} looks like a subscription', { name: found[0].name }) : tn(found.length, '{n} subscription or bill found', '{n} subscriptions and bills found')}
            </div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('About {amount} a month. Add them to see what’s coming.', { amount: money0(monthlyCost(found)) })}</div>
          </div>
          <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path className="flip-rtl" d="M7 4l5 5-5 5" />
          </svg>
        </Pressable>
      )}

      <RangeSeg period={P} />

      <StatRow>
        <Stat value={money0(d.income)} label={t('Money in')} />
        <Stat value={money0(d.spent)} label={t('Money out')} />
        <Stat value={moneySign(d.net >= 0 ? '+' : '−') + money0(d.net)} label={d.income > 0 && d.net >= 0 ? t('Net · {savingsRate}% kept', { savingsRate: d.savingsRate }) : t('Net')} color={d.net < 0 ? 'var(--danger)' : 'var(--text)'} />
      </StatRow>

      <ChartCard
        title={t('Spending')}
        value={money0(d.spent)}
        note={
          t('{caption} · {amount} a day', { caption: P.caption, amount: money0(d.avgDay) }) +
          (d.compare.spend == null ? '' : ` · ${vsPrevious(P.range, P.offset, signedPct(d.compare.spend))}`)
        }
      >
        <BarChart
          buckets={d.buckets}
          values={d.spendBuckets}
          color={areaKey('money')}
          avg
          ghost={d.ghost?.spend}
          ghostLabel={d.ghost?.label}
          format={(v) => moneyShort(v)}
          onOpen={(i) => openSpending({ title: d.buckets[i].name, start: d.buckets[i].start, end: d.buckets[i].end })}
        />
      </ChartCard>

      {d.fCatSegs.length > 0 && (
        <ChartCard title={t('Where it went')} action={{ label: t('Details'), onClick: () => go('finsights') }}>
          {/* Wraps: with a large text size the legend drops under the ring
              instead of being squeezed to a sliver beside it. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
            <div style={{ position: 'relative', width: 128, height: 128, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Donut segs={d.fCatSegs} size={128} stroke={16} label={d.fCatSegs.map((s) => `${tData(s.label)} ${money0(s.value)}`).join(listSep())} />
              <div style={{ position: 'absolute', textAlign: 'center', maxWidth: 92 }}>
                <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{d.spent >= 1e6 ? moneyShort(d.spent) : money0(d.spent)}</div>
                <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)' }}>{t('spent')}</div>
              </div>
            </div>
            {/* Each row is a full 44px to tap: five categories 30px apart
                put the wrong one under a thumb. */}
            <div style={{ flex: '1 1 150px', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              {d.fCatSegs.map((s) => (
                <Pressable
                  key={s.label}
                  aria-label={t('{label}: {amount}. See payments', { label: s.label, amount: money0(s.value) })}
                  onClick={() => openSpending(wholePeriod, s.label)}
                  className="pressRow"
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', minHeight: 44, margin: '0 -8px', padding: '0 8px', borderRadius: 'calc(var(--r-sm) * var(--sq))' }}
                >
                  <span style={{ width: 9, height: 9, borderRadius: 3, flex: 'none', background: s.color }} />
                  <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tData(s.label)}</span>
                  <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{money0(s.value)}</span>
                  <Chevron />
                </Pressable>
              ))}
            </div>
          </div>
        </ChartCard>
      )}

      {d.topPlaces.length > 1 && (
        <ChartCard title={t('Top places')}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {d.topPlaces.map((p, i) => {
              const pct = Math.max(4, Math.round((p.total / d.topPlaces[0].total) * 100));
              return (
                <Pressable
                  key={p.name}
                  aria-label={t('{name}: {amount}. See payments', { name: p.name, amount: money0(p.total) })}
                  onClick={() => openSpending({ ...wholePeriod, title: `${p.name} · ${P.caption}`, place: merchantKey(p.name) })}
                  className="pressRow"
                  style={{ cursor: 'pointer', margin: '-8px -8px', padding: '8px 8px', borderRadius: 'calc(var(--r-sm) * var(--sq))' }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                    <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.name}</span>
                    <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', flex: 'none' }}>{p.count}×</span>
                    <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)', flex: 'none', fontVariantNumeric: 'tabular-nums' }}>{money0(p.total)}</span>
                  </div>
                  <div style={{ height: 5, borderRadius: 'var(--r-pill)', background: 'var(--surface2)', marginTop: 8, overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${pct}%`, borderRadius: 'var(--r-pill)', background: i === 0 ? 'var(--area-money)' : 'color-mix(in srgb,var(--area-money) 45%,var(--surface))' }} />
                  </div>
                </Pressable>
              );
            })}
          </div>
        </ChartCard>
      )}

      {/* A plain list, not a grid of coloured tiles: these are places to go,
          and a list reads faster than seven equal squares. */}
      <SectionLabel style={{ marginTop: 16 }}>{t('Manage')}</SectionLabel>
      <Card tip="manage" style={{ overflow: 'hidden', marginBottom: 24 }}>
        {HUB.map((h, i) => (
          <Pressable block key={h.label} onClick={() => go(h.screen)} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: i === HUB.length - 1 ? 'none' : '1px solid var(--hairline)', cursor: 'pointer' }}>
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d={h.icon} />
            </svg>
            <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{h.label}</span>
            {/* A trailing figure, kept at Footnote so "E£9,740 a month" fits a 320px phone whole. */}
            <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '45%' }}>{h.desc(d, state)}</span>
            <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path className="flip-rtl" d="M7 4l5 5-5 5" />
            </svg>
          </Pressable>
        ))}
      </Card>

      <SectionLabel action={{ label: t('See all'), onClick: () => go('ftxns') }}>{t('Recent transactions')}</SectionLabel>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' }}>
        {[...state!.txns]
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 6)
          .map((t, i, all) => (
            <TxnRow key={t.id} t={t} onClick={() => go('faddtx', { edit: t })} last={i === all.length - 1} />
          ))}
      </div>

    </div>
  );
}
