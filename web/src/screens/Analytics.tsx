import React from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { api } from '../api';
import { BarChart, Ring } from '../lib/charts';
import { cNum, hm, minutes, money0, moneyShort, moneySign } from '../lib/format';
import { period } from '../lib/period';
import { sleepGoal } from '../lib/nights';
import { parseLayout, reconcile } from '../lib/layout';
import { Reorderable } from '../Reorderable';
import { RangeSeg, SectionLabel, editBtn, Pressable } from '../ui';
import { enabled } from '../lib/modules';
import { areaKey } from '../lib/areas';
import { dayOf, signedPct, signedPts, vsPrevious } from '../lib/chartMath';
import { Glyph, type GlyphName } from '../lib/appIcons';
import { computeBadges } from '../lib/badges';
import { FLAGS } from '../lib/flags';
import { date, t, tData, tn, yearStr } from '../i18n';

function Arrow() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}>
      <path className="flip-rtl" d="M7 4l5 5-5 5" />
    </svg>
  );
}

/** Tracker card heading: the whole row opens the tracker; the chart below stays tappable on its own. */
function Head({ title, value, note, onClick }: { title: string; value?: React.ReactNode; note?: string; onClick: () => void }) {
  return (
    <Pressable block onClick={onClick} className="hit" style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, cursor: 'pointer' }}>
      <span style={title_}>{title}</span>
      {value != null && <span style={statRight}>{value}</span>}
      {/* Says whether the figure is a total or an average (audit DAT-04). */}
      {value != null && note && <span style={{ fontSize: 'var(--t-foot)', fontWeight: 500, color: 'var(--text3)', whiteSpace: 'nowrap' }}>{note}</span>}
      <Arrow />
    </Pressable>
  );
}

/** The Trends tab: every tracker over time, then insights, achievements and the reports. */
export function Analytics() {
  const { state, go, mutate, open, openReport } = useStore();
  const { d, h } = useData();
  const profile = state!.profile;
  const P = d.period;
  const goal = sleepGoal(state!);
  // Edit mode: the reorder handles show only after Edit is tapped.
  const [editing, setEditing] = React.useState(false);
  // "+12% vs last week" under a card's heading, where there is a fair one.
  const vs = (delta: string | null, what?: string) =>
    delta == null ? null : <div style={deltaS}>{(what ? `${what} · ` : '') + vsPrevious(P.range, P.offset, delta)}</div>;
  const pctVs = (pct: number | null) => vs(pct == null ? null : signedPct(pct));
  const sleepVs = d.compare.sleepMin == null ? null : `${d.compare.sleepMin > 0 ? '+' : d.compare.sleepMin < 0 ? '−' : ''}${minutes(Math.abs(d.compare.sleepMin))}`;
  // Early in a period, say how early: "Day 4 of 31".
  const soFar = dayOf(P);
  const withSoFar = (text: string) => (soFar ? `${text} · ${soFar}` : text);

  const blocks: Record<string, React.ReactNode> = {
    workouts: (
      <div data-tip="open" style={cardB}>
        <Head title={t('Workouts')} value={d.wTotalMin ? minutes(d.wTotalMin) : '—'} note={d.wTotalMin ? t('in total') : undefined} onClick={() => go('workouts')} />
        {pctVs(d.compare.workouts)}
        <BarChart buckets={d.buckets} values={d.wMinBuckets} color={areaKey('workouts')} height={88} grid={false} avg ghost={d.ghost?.wMin} ghostLabel={d.ghost?.label} format={(v) => minutes(v)} />
        <div style={sub}>
          {withSoFar(`${tn(d.wCount, '{n} session', '{n} sessions')} · ${tn(d.wActiveDays, '{n} active day', '{n} active days')}`)}
        </div>
      </div>
    ),
    sleep: (
      <div data-tip="open" style={cardB}>
        <Head title={t('Sleep')} value={d.slNights ? hm(d.slAvg) : '—'} note={d.slNights ? t('a night') : undefined} onClick={() => go('sleep')} />
        {vs(sleepVs)}
        <BarChart buckets={d.buckets} values={d.slSeries} color={areaKey('sleep')} height={88} grid={false} max={Math.max(10, goal + 1)} goal={goal} goalLabel={t('{time} goal', { time: minutes(goal * 60) })} dots={P.range === 'Year'} min={P.range === 'Year' ? Math.min(4, goal - 2) : 0} summary="average" summaryValue={d.slNights ? d.slAvg : null} format={(v) => hm(v)} />
        <div style={sub}>
          {d.slNights ? withSoFar(`${tn(d.slNights, '{n} night', '{n} nights')} · ${t('{n} at your goal', { n: d.slGoalNights })}`) : t('No nights logged {phrase}', { phrase: P.phrase })}
        </div>
      </div>
    ),
    habits: (
      <div data-tip="open" style={cardB}>
        <Pressable block onClick={() => go('habits')} style={{ display: 'flex', alignItems: 'center', gap: 16, cursor: 'pointer' }}>
          <div style={{ position: 'relative', width: 64, height: 64, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Ring pct={h.rangePct} colorKey={areaKey('habits')} size={64} stroke={7} />
            <div style={{ position: 'absolute', fontSize: 'var(--t-sub)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{h.rangePct}%</div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <span style={title_}>{t('Habits')}</span>
              <Arrow />
            </div>
            <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.45 }}>
              {h.rangeTotal ? withSoFar(t('{rangeDone} of {rangeTotal} check-ins {phrase}', { rangeDone: h.rangeDone, rangeTotal: h.rangeTotal, phrase: P.phrase })) : t('Nothing scheduled {phrase}', { phrase: P.phrase })}
            </div>
            {h.rangeVsPts != null && <div style={{ ...deltaS, margin: '4px 0 0' }}>{vsPrevious(P.range, P.offset, signedPts(h.rangeVsPts))}</div>}
          </div>
        </Pressable>
        {h.habits.length > 0 && (
          <div style={{ marginTop: 12, borderTop: '1px solid var(--hairline)' }}>
            {h.habits.map((hb) => {
              const r = h.rangeByHabit[hb.id];
              const pct = r && r.scheduled ? Math.round((r.done / r.scheduled) * 100) : 0;
              return (
                <Pressable block
                  key={hb.id}
                  onClick={() => open('habitcal', { habitId: hb.id })}
                  className="pressRow"
                  style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, padding: '12px 2px', cursor: 'pointer', borderBottom: '1px solid var(--hairline)' }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: `var(--${hb.color})`, flex: 'none' }} />
                  <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tData(hb.name)}</span>
                  <span style={{ flex: '0 1 54px', minWidth: 20, height: 5, borderRadius: 3, background: 'var(--hairline)', overflow: 'hidden' }}>
                    <span style={{ display: 'block', width: `${pct}%`, height: '100%', background: 'var(--area-habits)', borderRadius: 3 }} />
                  </span>
                  <span style={{ minWidth: 44, textAlign: 'end', fontSize: 'var(--t-foot)', color: 'var(--text2)', flex: 'none', fontVariantNumeric: 'tabular-nums' }}>
                    {r ? `${r.done}/${r.scheduled}` : '—'}
                  </span>
                </Pressable>
              );
            })}
          </div>
        )}
      </div>
    ),
    finances: (
      <div data-tip="open" style={cardB}>
        <Head
          title={t('Money')}
          value={<span style={{ color: d.net < 0 ? 'var(--danger)' : 'var(--text)' }}>{moneySign(d.net >= 0 ? '+' : '−') + money0(d.net)}</span>}
          onClick={() => go('finances')}
        />
        {vs(d.compare.spend == null ? null : signedPct(d.compare.spend), t('Spending'))}
        <BarChart
          buckets={d.buckets}
          values={d.spendBuckets}
          color={areaKey('money')}
          height={88}
          grid={false}
          avg
          ghost={d.ghost?.spend}
          ghostLabel={d.ghost?.label}
          format={(v) => moneyShort(v)}
          onOpen={(i) => go('ftxns', { focus: { title: d.buckets[i].name, start: d.buckets[i].start, end: d.buckets[i].end } })}
        />
        <div style={sub}>
          {withSoFar(t('{amount} in · {amount2} out', { amount: money0(d.income), amount2: money0(d.spent) }))}</div>
      </div>
    ),
    counters: (
      <div data-tip="open" style={cardB}>
        <Head title={t('Counters')} onClick={() => go('counters')} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {d.counterRange.map((c) => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tData(c.name)}</span>
              <span style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>
                {cNum(c.val)} <span style={{ fontWeight: 500, color: 'var(--text2)' }}>{c.unit}</span>
              </span>
            </div>
          ))}
        </div>
        <div style={sub}>
          {tn(d.countLogsWin, '{n} entry {phrase}', '{n} entries {phrase}', { phrase: P.phrase })}
        </div>
      </div>
    ),
  };

  const blockList = [
    ...(enabled(state!, 'workouts') ? ['workouts'] : []),
    ...(enabled(state!, 'sleep') ? ['sleep'] : []),
    ...(enabled(state!, 'habits') ? ['habits'] : []),
    ...(enabled(state!, 'finances') ? ['finances'] : []),
    ...(enabled(state!, 'counters') && state!.counters.length > 0 ? ['counters'] : []),
  ];
  const order = reconcile(parseLayout(profile.layout).analytics, blockList);
  const items = order.map((id) => ({ id, node: <div style={{ marginBottom: 12 }}>{blocks[id]}</div> }));
  const saveOrder = (ids: string[]) => {
    const next = { ...parseLayout(profile.layout), analytics: ids };
    mutate(() => api.updateMe({ layout: JSON.stringify(next) }));
  };

  const badges = React.useMemo(() => {
    const all = computeBadges(state!);
    return { total: all.length, earned: all.filter((b) => b.unlocked).length };
  }, [state]);

  // Reports name the period they cover, so "Last month" says which month.
  // The story reports are switched off (lib/flags.ts); their code stays.
  const now = new Date();
  const lastMonthName = date(new Date(now.getFullYear(), now.getMonth() - 1, 1), { month: 'long' });
  const lastWeek = period('Week', 1);
  const reports: { label: string; note: string; icon: GlyphName; run: () => void }[] = FLAGS.storyReports
    ? [
        { label: t('This week so far'), note: period('Week', 0).caption, icon: 'calendar', run: () => openReport('week', 0) },
        { label: t('Last week'), note: lastWeek.caption, icon: 'calendar', run: () => openReport('week', 1) },
        { label: t('Last month'), note: lastMonthName, icon: 'moon', run: () => openReport('month', 1) },
        { label: t('Year in review'), note: t('{year} so far', { year: yearStr(now.getFullYear()) }), icon: 'star', run: () => openReport('year', 0) },
      ]
    : [];

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)' }}>{t('Trends')}</div>
        {items.length > 1 && (
          <Pressable onClick={() => setEditing((v) => !v)} className="press96 hit" aria-pressed={editing} style={editBtn(editing)}>
            {editing ? t('Done') : t('Edit')}
          </Pressable>
        )}
      </div>
      <RangeSeg period={P} />

      <Reorderable items={items} onReorder={saveOrder} handleTop={16} editing={editing} />

      <div style={{ height: 14 }} />

      <SectionLabel>{t('Look back')}</SectionLabel>
      <div style={{ ...cardB, padding: 0, overflow: 'hidden', marginBottom: 12 }}>
        <Pressable block data-tip="insights" onClick={() => go('insights')} className="pressRow" aria-label={t('Open insights')} style={rowS}>
          <span style={iconBox}>
            <Glyph name="search" size={19} color="var(--text2)" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={rowTitle}>{t('Insights')}</div>
            <div style={{ ...rowNote, whiteSpace: 'normal' }}>{t('How your trackers affect each other')}</div>
          </div>
          <Arrow />
        </Pressable>
        {/* Achievements sit here as well as on You: what you've done adds up here. */}
        <Pressable block onClick={() => go('achievements')} className="pressRow" style={rowS}>
          <span style={iconBox}>
            <Glyph name="trophy" size={19} color="var(--text2)" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={rowTitle}>{t('Achievements')}</div>
            <div style={rowNote}>{t('{earned} of {total} earned', { earned: badges.earned, total: badges.total })}</div>
          </div>
          <Arrow />
        </Pressable>
        {/* The one periodic summary while the story reports are off. */}
        {!FLAGS.storyReports && (
          <Pressable block onClick={() => go('weekreview')} className="pressRow" style={rowS}>
            <span style={iconBox}>
              <Glyph name="calendar" size={19} color="var(--text2)" />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={rowTitle}>{t('Last 7 days')}</div>
              <div style={{ ...rowNote, whiteSpace: 'normal' }}>{t('A minute to look back, and one thing to aim for next week.')}</div>
            </div>
            <Arrow />
          </Pressable>
        )}
        {reports.map((r) => (
          <Pressable block key={r.label} onClick={r.run} className="pressRow" aria-label={t('Open {label} report', { label: r.label })} style={rowS}>
            <span style={iconBox}>
              <Glyph name={r.icon} size={19} color="var(--text2)" />
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={rowTitle}>{r.label}</div>
              <div style={rowNote}>{r.note}</div>
            </div>
            <Arrow />
          </Pressable>
        ))}
      </div>
    </div>
  );
}

const cardB: React.CSSProperties = {
  background: 'var(--surface)',
  border: '1px solid var(--border)',
  borderRadius: 'calc(var(--r-lg) * var(--sq))',
  boxShadow: 'var(--shadow)',
  padding: '16px 16px',
};
const title_: React.CSSProperties = { flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 600, letterSpacing: '-.01em', color: 'var(--text)' };
const statRight: React.CSSProperties = { fontSize: 'var(--t-sub)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' };
const sub: React.CSSProperties = { fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 12 };
const deltaS: React.CSSProperties = { fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: -8, marginBottom: 12, fontVariantNumeric: 'tabular-nums' };
const rowS: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--hairline)', cursor: 'pointer' };
const rowTitle: React.CSSProperties = { fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' };
const rowNote: React.CSSProperties = { fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const iconBox: React.CSSProperties = { width: 24, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' };
