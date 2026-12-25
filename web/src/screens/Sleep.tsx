import React, { useState } from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { BarChart, Legend, SleepClock, sleepColor } from '../lib/charts';
import { hm, fmtClock, minutes, relLabel } from '../lib/format';
import { Card, ChartCard, DetailHeader, RangeSeg, SectionLabel, Stat, StatRow, TrackerAction, Pressable } from '../ui';
import { IconChevron, IconSleep } from '../icons';
import { SwipeRow } from '../SwipeRow';
import { Hold } from '../HoldMenu';
import { FEEL_MOOD, FeelPicker } from '../FeelPicker';
import { MoodFace } from '../MoodFace';
import { ScoreRing, SourceMark, StageBar } from '../SleepParts';
import { useItemMenus } from '../lib/itemMenus';
import { useEntryActions } from '../lib/entryActions';
import { useSleepActions } from '../lib/sleepActions';
import { bedtimeNear, useSleepingSince } from '../lib/bedtime';
import { buildInsights, SLEEP_INSIGHTS } from '../lib/insights';
import { Glyph } from '../lib/appIcons';
import { UnsyncedDot } from '../UnsyncedDot';
import { areaKey } from '../lib/areas';
import { vsPrevious } from '../lib/chartMath';
import { bandName, bedtimeOf, feelName, feelOf, isMeasured, isNap, lastNight, nightScore, nightsOnly, scoreBand, sleepGoal, sleepPrefs, STEADY, suggestNight, usualTimes, vsUsual, watchedLately } from '../lib/nights';
import type { Night } from '../types';
import { num, t, tn } from '../i18n';
import { ConnectHealth } from '../ConnectHealth';
import { SleepEmpty } from './Empty';

const quiet: React.CSSProperties = { fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.45 };
const violet = (primary: boolean): React.CSSProperties => ({
  flex: 1,
  minWidth: 0,
  height: 50,
  padding: '0 12px',
  borderRadius: 'calc(var(--r-md) * var(--sq))',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 'var(--t-sub)',
  fontWeight: 600,
  cursor: 'pointer',
  ...(primary ? { background: 'var(--area-sleep)', color: 'var(--on-accent)' } : { background: 'color-mix(in srgb, var(--area-sleep) 13%, var(--surface))', color: 'color-mix(in srgb, var(--area-sleep) 80%, var(--text))' }),
});
const listCard: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' };

/**
 * The top of the page: last night, or the quickest way to have it. Asleep now,
 * it's the way to say you're up; not logged, it's your usual times to say yes
 * to.
 */
function LastNight() {
  const { state, open, go } = useStore();
  const { log, rate, goodNight, cancelNight, awake } = useSleepActions();
  const s = state!;
  const since = useSleepingSince();
  const night = lastNight(s);
  const card: React.CSSProperties = { padding: 16, marginBottom: 12 };

  if (since != null)
    return (
      <Card tip="last" style={card}>
        <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Sleeping since')}</div>
        <div style={{ fontSize: 'var(--t-large)', fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)', margin: '4px 0 16px' }}>{fmtClock(new Date(since).getHours() + new Date(since).getMinutes() / 60)}</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Pressable onClick={() => awake()} className="press99" style={violet(true)}>{t('I’m awake')}</Pressable>
          <Pressable onClick={cancelNight} className="press99" style={violet(false)}>{t('Not sleeping')}</Pressable>
        </div>
      </Card>
    );

  const near = bedtimeNear(bedtimeOf(s));
  // Someone whose watch brings their nights in has nothing to press.
  const watched = watchedLately(s);
  const bedRow = near && !watched && (
    <Card style={{ padding: '12px 16px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 12 }}>
      <Glyph name="moon" size={20} color="var(--area-sleep)" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{t('Going to bed?')}</div>
        <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('One tap now, one when you’re up.')}</div>
      </div>
      <Pressable onClick={() => goodNight()} className="press92" style={{ ...violet(true), flex: 'none', height: 44, padding: '0 16px' }}>{t('Good night')}</Pressable>
    </Card>
  );

  if (night) {
    const score = nightScore(s, night);
    const more = vsUsual(s, night);
    const feel = feelOf(night);
    return (
      <>
        <Card tip="last" style={card}>
          <Pressable block onClick={() => go('night', { id: night.id, ts: night.ts })} aria-label={t('Last night, {time}. See it whole.', { time: hm(night.hours) })} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 16, cursor: 'pointer' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>
                {isMeasured(night) ? t('Last night, asleep') : t('Last night, in bed')}
                <UnsyncedDot id={night.id} />
              </div>
              <div style={{ fontSize: 'var(--t-large)', fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15, marginTop: 2 }}>{hm(night.hours)}</div>
              <div style={{ ...quiet, marginTop: 4 }}>
                {night.bedH != null && night.wakeH != null && <span style={{ whiteSpace: 'nowrap' }}>{fmtClock(night.bedH)} – {fmtClock(night.wakeH)}</span>}
                {more != null && <div>{Math.abs(more) < 5 ? t('About your usual') : more > 0 ? t('{time} more than usual', { time: minutes(more) }) : t('{time} less than usual', { time: minutes(-more) })}</div>}
              </div>
            </div>
            {score && (
              <span style={{ textAlign: 'center', flex: 'none' }}>
                <ScoreRing score={score} size={72} />
                <span style={{ display: 'block', fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', marginTop: 4 }}>{bandName(scoreBand(score.total))}</span>
              </span>
            )}
            <IconChevron c="var(--text3)" size={16} />
          </Pressable>
          {night.stages && <div style={{ marginTop: 16 }}><StageBar stages={night.stages} /></div>}
          {/* Asked once. After that the answer is on the night's own page. */}
          {!feel && (
            <div style={{ borderTop: '1px solid var(--hairline)', marginTop: 16, paddingTop: 12 }}>
              <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('How did it feel?')}</div>
              <FeelPicker value={null} onPick={(f) => f && rate(night, f)} />
            </div>
          )}
        </Card>
        {bedRow}
      </>
    );
  }

  const guess = suggestNight(s);
  return (
    <>
      {guess ? (
        <Card tip="last" style={card}>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Last night, the usual?')}</div>
          <div style={{ fontSize: 'var(--t-title1)', fontWeight: 700, letterSpacing: '-.03em', color: 'var(--text)', margin: '4px 0 2px' }}>{fmtClock(guess.bedH)} – {fmtClock(guess.wakeH)}</div>
          <div style={{ ...quiet, marginBottom: 16 }}>{t('{time} in bed', { time: hm(guess.hours) })}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Pressable onClick={() => void log(guess, { quick: true })} className="press99" style={violet(true)}>{t('Yes, log it')}</Pressable>
            <Pressable onClick={() => open('sleep')} className="press99" style={violet(false)}>{t('Change')}</Pressable>
          </div>
        </Card>
      ) : null}
      {bedRow}
    </>
  );
}

export function Sleep() {
  const { state } = useStore();
  const since = useSleepingSince();
  // Nothing logged yet: how to start, rather than a page of dashes.
  return state!.nights.length || since != null ? <SleepPage /> : <SleepEmpty />;
}

function SleepPage() {
  const { state, open, go } = useStore();
  const s = state!;
  const menus = useItemMenus();
  const { remove } = useEntryActions();
  const { d } = useData();
  const P = d.period;
  // Render a page at a time so hundreds of nights don't stall the screen.
  const [shown, setShown] = useState(50);
  const list = React.useMemo(
    () => s.nights.filter((n) => n.ts >= P.start && n.ts < P.end).sort((a, b) => b.ts - a.ts),
    [s, P.start, P.end]
  );
  const goal = sleepGoal(s);
  const prefs = sleepPrefs(s);
  const bed = bedtimeOf(s);
  const usual = React.useMemo(() => usualTimes(s.nights), [s]);
  const none = d.slNights === 0;
  const naps = list.length - d.slNights;
  // Each night's score, over a week or a month; a year of them says little.
  const score = React.useMemo(() => {
    if (!d.sleepByDay) return null;
    const all = nightsOnly(list).map((n) => nightScore(s, n)!.total);
    return all.length ? Math.round(all.reduce((a, x) => a + x, 0) / all.length) : null;
  }, [s, list, d.sleepByDay]);
  const insights = React.useMemo(() => buildInsights(s).filter((x) => SLEEP_INSIGHTS.includes(x.id)).slice(0, 2), [s]);
  const m = d.compare.sleepMin;
  // "+24 min vs last week", where there is a fair comparison.
  const vs = m == null ? '' : ` · ${vsPrevious(P.range, P.offset, `${m > 0 ? '+' : m < 0 ? '−' : ''}${minutes(Math.abs(m))}`)}`;
  const see = (n: Night) => go('night', { id: n.id, ts: n.ts, nap: isNap(n) });

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <DetailHeader title={t('Sleep')} />
      <LastNight />
      <TrackerAction label={t('Log sleep')} onClick={() => open('sleep')} color={areaKey('sleep')} />

      <RangeSeg period={P} />
      <StatRow>
        <Stat value={none ? '—' : hm(d.slAvg)} label={t('Average night')} />
        <Stat value={none ? '—' : t('{n} of {total}', { n: num(d.slGoalNights), total: num(d.slNights) })} label={t('Reached your goal')} />
        {d.sleepByDay && <Stat value={score == null ? '—' : num(score)} label={t('Average score')} />}
      </StatRow>

      {d.sleepByDay ? (
        <ChartCard title={t('When you slept')} note={P.caption + vs}>
          <SleepClock buckets={d.buckets} slots={d.sleepSlots} goal={goal} onOpen={(i) => d.sleepSlots[i] && see(d.sleepSlots[i]!)} />
          <Legend items={[{ color: sleepColor(goal, goal), label: t('{goal} or more', { goal: hm(goal) }) }, { color: sleepColor(0, goal), label: t('Under your goal') }]} />
        </ChartCard>
      ) : (
        <ChartCard title={t('Hours a night')} note={P.caption + vs}>
          <BarChart buckets={d.buckets} values={d.slSeries} color={areaKey('sleep')} max={Math.max(10, goal + 1)} goal={goal} goalLabel={t('Goal {goal}', { goal: hm(goal) })} dots={P.range === 'Year'} min={P.range === 'Year' ? 4 : 0} summary="average" summaryValue={d.slNights ? d.slAvg : null} format={(v) => hm(v)} />
        </ChartCard>
      )}

      <Card tip="usual" style={{ padding: 16, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 16 }}>
          <Stat value={fmtClock(usual?.bed ?? null)} label={t('Usual bedtime')} />
          <Stat value={fmtClock(usual?.wake ?? null)} label={t('Usual wake-up')} />
        </div>
        <div style={{ ...quiet, borderTop: '1px solid var(--hairline)', marginTop: 12, paddingTop: 12 }}>
          {!usual
            ? t('Log three nights with bed and wake times to see how regular your sleep is')
            : usual.varies <= STEADY
              ? t('Steady: within about {n} min over your last {count} nights.', { n: num(Math.max(5, Math.round(usual.varies / 5) * 5)), count: num(usual.count) })
              : t('Your bedtime moves by about {time} over your last {count} nights.', { time: minutes(Math.round(usual.varies / 5) * 5), count: num(usual.count) })}
        </div>
      </Card>

      <div data-tip="goal">
        <Pressable block onClick={() => open('sleepPlan')} className="pressRow" style={{ ...listCard, display: 'flex', alignItems: 'center', gap: 12, padding: 16, marginBottom: 12, cursor: 'pointer' }}>
          <span style={{ width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <Glyph name="target" size={20} color="var(--area-sleep)" />
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{t('Goal: {goal} a night', { goal: hm(goal) })}</div>
            <div style={{ ...quiet, marginTop: 1 }}>
              {bed == null ? t('Set your bedtime and reminders') : s.profile.windDown ? t('In bed by {time}, reminder {n} min before', { time: fmtClock(bed), n: num(prefs.lead) }) : t('In bed by {time}, no reminder', { time: fmtClock(bed) })}
            </div>
          </div>
          <IconChevron c="var(--text3)" size={16} />
        </Pressable>
      </div>

      <ConnectHealth />

      {insights.length > 0 && (
        <>
          <SectionLabel action={{ label: t('All insights'), onClick: () => go('insights') }}>{t('What Orpit noticed')}</SectionLabel>
          <div style={{ ...listCard, marginBottom: 20 }}>
            {insights.map((x, i) => (
              <div key={x.id} style={{ padding: 16, borderTop: i ? '1px solid var(--hairline)' : undefined }}>
                <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.35 }}>{x.title}</div>
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.5 }}>{x.detail}</div>
              </div>
            ))}
          </div>
        </>
      )}

      <SectionLabel>{[P.title, d.slNights ? tn(d.slNights, '{n} night', '{n} nights') : null, naps ? tn(naps, '{n} nap', '{n} naps') : null].filter(Boolean).join(' · ')}</SectionLabel>
      {list.length === 0 && (
        <Card style={{ padding: '24px 16px', textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>{t('No nights logged {phrase}', { phrase: P.phrase })}</Card>
      )}
      <div style={{ ...listCard, display: list.length ? undefined : 'none' }}>
        {list.slice(0, shown).map((n) => {
          const nap = isNap(n);
          const feel = feelOf(n);
          return (
            <SwipeRow key={n.id} onEdit={() => open('sleep', { night: n })} onDelete={() => remove('sleep', n)}>
              <Hold items={() => menus.night(n)}>
                <Pressable block onClick={() => see(n)} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer' }}>
                  <span style={{ width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', flex: 'none', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {nap ? <Glyph name="sun" size={20} color="var(--area-sleep)" /> : <IconSleep c="var(--area-sleep)" size={20} />}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <span style={{ fontSize: 'var(--t-body)', color: 'var(--text)', whiteSpace: 'nowrap' }}>{nap ? t('Nap, {when}', { when: relLabel(n.ts) }) : relLabel(n.ts)}</span>
                      {n.source && <SourceMark source={n.source} />}
                      <UnsyncedDot id={n.id} />
                    </div>
                    {n.bedH != null && n.wakeH != null && <div style={{ ...quiet, marginTop: 1 }}>{fmtClock(n.bedH)} – {fmtClock(n.wakeH)}</div>}
                    {n.note && <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.note}</div>}
                  </div>
                  {feel && <span role="img" aria-label={feelName(feel)} style={{ flex: 'none' }}><MoodFace mood={FEEL_MOOD[feel]} size={22} /></span>}
                  <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>{hm(n.hours)}</div>
                </Pressable>
              </Hold>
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
