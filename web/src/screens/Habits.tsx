import React from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { Ring, HEAT_OPS } from '../lib/charts';
import { HabitHeat } from '../HabitHeat';
import { dayShares } from '../lib/habitDay';
import { Card, DetailHeader, RangeSeg, SectionLabel, Pressable } from '../ui';
import { dayLetter, dayName, startOfDay } from '../lib/period';
import { dayKey, habitSubtitle, hm } from '../lib/format';
import { sleepGoal } from '../lib/nights';
import { Reorderable } from '../Reorderable';
import { api } from '../api';
import { Glyph } from '../lib/appIcons';
import { date, num, t, tData, tn } from '../i18n';
import { STEP_GOAL, stepsOn } from '../lib/steps';
import { SwipeRow } from '../SwipeRow';
import { Hold } from '../HoldMenu';
import { useItemMenus } from '../lib/itemMenus';
import { FORMED } from '../lib/dayComplete';
import { sectionsOf, slotOf } from '../lib/sections';
import { areaKey } from '../lib/areas';
import { isPinned } from '../lib/habitOrder';
import { signedPts, vsPrevious } from '../lib/chartMath';


export function Habits() {
  const { open, mutate, state, showToast } = useStore();
  const menus = useItemMenus();
  const { h } = useData();
  // Edit mode: the reorder handles show only after Edit is tapped.
  const [arranging, setArranging] = React.useState(false);
  // Daily Check-In and Steps have their places; there's an order to change once two others don't.
  const canArrange = h.habits.filter((hb) => !isPinned(hb)).length > 1;
  const editing = arranging && canArrange;
  // The heatmap day tapped, to say how much of that day's habits got done.
  const [heatDay, setHeatDay] = React.useState<number | null>(null);
  const todayDow = new Date().getDay();
  const heatFrom = h.period.range === 'All' ? startOfDay(h.firstCheckin ?? Date.now()) : h.period.start;
  const heatUntil = h.period.range === 'All' ? startOfDay(Date.now()) + 1 : h.period.end;
  const sections = sectionsOf(state!.profile);
  const slotName = (hb: (typeof h.habits)[number]) => {
    const s = slotOf(sections, hb);
    return s ? tData(s.name) : '';
  };

  const legendSwatch = (pct: string, key?: number) => (
    <span key={key} style={{ width: 11, height: 11, borderRadius: 3, background: pct }} />
  );

  const habitCard = (hb: (typeof h.habits)[number]) => {
    // The habit's own colour is a small dot, nothing more; every mark of
    // progress is in Habits' colour, so a screen of habits isn't a rainbow.
    const col = 'var(--area-habits)';
    const strength = Math.min(1, hb.total / FORMED);
    // One action per habit, on a tap and in the swipe alike: edit it, or for
    // the permanent Daily check-in, say why it can't be. Steps is as permanent,
    // but a tap still opens it: the day's count and the goal are in there.
    const edit = () =>
      hb.auto === 'steps' ? open('steps') : hb.auto === 'sleep' ? open('sleepPlan') : open('habit', { id: hb.id, name: hb.name, color: hb.color, target: hb.target, days: hb.days, why: hb.why, cue: hb.cue, paused: hb.paused, reminderTime: hb.reminderTime, slot: hb.slot });
    const stays = isPinned(hb);
    const whyLocked = () => showToast(hb.locked ? t('This habit is permanent and can’t be edited') : t('Steps is always on your list. Tap it to change your goal.'), undefined, 'lock');
    return (
      // The theme's shadow sits on SwipeRow's frame: its overflow: hidden
      // would clip one drawn by the row inside it (Kawaii's ledge, say).
      <SwipeRow disabled={editing} onEdit={stays ? undefined : edit} onLocked={stays ? whyLocked : undefined} style={{ boxShadow: 'var(--shadow)' }}>
      <Hold items={() => (editing ? [] : menus.habit(hb.id))}>
      <Pressable block
        onClick={hb.locked ? whyLocked : edit}
        className={hb.locked ? undefined : 'press99'}
        style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: '16px 16px', cursor: hb.locked ? 'default' : 'pointer', opacity: hb.paused ? 0.6 : 1 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: `var(--${hb.color})` }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>
              {tData(hb.name)}
              {/* The lock left the row for the swipe; a screen reader still hears it. */}
              {stays && <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{t('Locked')}</span>}
              {hb.paused && <span style={{ fontSize: 'var(--t-cap2)', color: 'var(--warning)', fontWeight: 600, marginInlineStart: 8, padding: '2px 8px', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'color-mix(in srgb,var(--warning) 14%,transparent)' }}>{t('Paused')}</span>}
            </div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 1, minWidth: 0 }}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere', fontVariantNumeric: hb.auto ? 'tabular-nums' : undefined }}>
                {/* The Steps habit says how today is going; it ticks itself. */}
                {/* A habit with its own reminder ends its line with the time
                    ("In bed · 22:00"), so it's plain which habits will nudge
                    you; it used to float in the middle of the row. */}
                {hb.auto === 'steps'
                  ? t('{n} of {goal} steps today', { n: num(stepsOn(state!, dayKey())?.count ?? 0), goal: num(hb.goal || STEP_GOAL) })
                  : hb.auto === 'sleep'
                  ? t('{goal} a night, ticks itself', { goal: hm(sleepGoal(state!)) })
                  : habitSubtitle(hb, slotName(hb))}
              </span>
            </div>
          </div>
          {/* Habit strength. Automaticity builds over roughly 66 repetitions on
              average (Lally et al., 2010), and a missed day barely dents it, so
              the count of days done is the honest measure, not a streak. */}
          <div style={{ flex: 'none', textAlign: 'end' }} title={t('Days completed, all time')}>
            <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>
              {strength >= 1 ? t('Second nature') : t('{total} of {FORMED} days', { total: hb.total, FORMED })}
            </div>
            {strength < 1 && (
              <div style={{ width: 64, height: 3, borderRadius: 2, background: 'var(--hairline)', marginTop: 4, marginInlineStart: 'auto', overflow: 'hidden' }}>
                <div style={{ width: `${strength * 100}%`, height: '100%', background: 'var(--area-habits)', borderRadius: 2 }} />
              </div>
            )}
          </div>
          {/* The status is the row's one trailing element: edit and the lock
              are in the swipe (SwipeRow) and on a tap. */}
        </div>
        {/* This week, one circle per scheduled day, each keeping its letter so
            a good week still reads as days: done is filled (its letter in
            --on-habits, 4.5:1 on the fill), today is ringed, days ahead are
            dashed. A tick in place of the letter left a row of ticks. A gap of
            4 keeps all seven on one line on a 320px phone (7 × 30 + 6 × 4). */}
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {hb.weekSlots.map((on, i) => {
            const wd = hb.weekDays[i];
            const isToday = wd === todayDow;
            const ahead = wd > todayDow;
            return (
              <span
                key={i}
                aria-label={`${dayName(wd)}: ${on ? t('done') : ahead ? t('coming up') : isToday ? t('not yet') : t('missed')}`}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  flex: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: on ? col : 'transparent',
                  border: `1.5px ${ahead ? 'dashed' : 'solid'} ${on ? col : isToday ? col : 'var(--border)'}`,
                  // Done today is filled like any done day; a ring just outside
                  // it still says which day is today.
                  outline: isToday && on ? `1.5px solid ${col}` : undefined,
                  outlineOffset: 1,
                  fontSize: 'var(--t-cap2)',
                  fontWeight: 600,
                  // Today's letter in the text colour: the ring around it says
                  // "today", and an area colour is only sure of 3:1, not text's 4.5.
                  color: on ? 'var(--on-habits)' : isToday ? 'var(--text)' : ahead ? 'var(--text3)' : 'var(--text2)',
                }}
              >
                {dayLetter(wd)}
              </span>
            );
          })}
        </div>
      </Pressable>
      </Hold>
      </SwipeRow>
    );
  };

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <DetailHeader title={t('Habits')} />
      {/* This week, always — the habit loop lives in the current week, so its
          card doesn't move with the range control further down. */}
      <Card style={{ padding: '16px 16px', marginBottom: 12 }}>
        <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('This week')}</div>
        <div className="display" style={{ fontSize: 'var(--t-title1)', color: 'var(--text)', marginTop: 4, lineHeight: 1.15 }}>
          {h.weekPlanned === 0
            ? t('Nothing scheduled this week')
            : h.weekSecured
            ? t('This week counts')
            : tn(h.weekToGo, '{n} more check-in to make it count', '{n} more check-ins to make it count')}
        </div>
        {h.weekPlanned > 0 && (
          <>
            <div style={{ position: 'relative', height: 8, borderRadius: 4, background: 'var(--hairline)', marginTop: 16, overflow: 'hidden' }}>
              <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, (h.weekDone / h.weekPlanned) * 100)}%`, background: 'var(--area-habits)', borderRadius: 4, transition: 'width .4s ease' }} />
              <div style={{ position: 'absolute', top: 0, bottom: 0, insetInlineStart: `${(h.weekGoal / h.weekPlanned) * 100}%`, width: 2, background: 'var(--surface)' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>
              <span>
                {t('{done} of {planned} done', { done: h.weekDone, planned: h.weekPlanned })}
              </span>
              <span>{t('Counts at {weekGoal}', { weekGoal: h.weekGoal })}</span>
            </div>
          </>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--hairline)' }}>
          <Glyph name={h.weekStreak > 0 ? 'flame' : 'sprout'} size={18} color="var(--area-habits)" />
          <span style={{ flex: 1, fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.4 }}>
            {h.weekStreak > 0 ? (
              tn(h.weekStreak, '{n} good week in a row', '{n} good weeks in a row')
            ) : (
              t('A week counts at 70%, so one slow day won’t break your run')
            )}
          </span>
        </div>
      </Card>

      <Pressable block
        data-tip="missed"
        onClick={() => open('catchup')}
        className="press99"
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', minHeight: 46, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', marginBottom: 8 }}
      >
        <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }} aria-hidden>
          <rect x="2.5" y="3.5" width="13" height="12" rx="2" />
          <path d="M2.5 7h13M6 1.5v3M12 1.5v3M6.5 11l1.6 1.6L12 9" />
        </svg>
        <span style={{ flex: 1 }}>{t('Fill in the last 7 days')}</span>
        <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
          <path className="flip-rtl" d="M7 4l5 5-5 5" />
        </svg>
      </Pressable>

      {/* Wake up, Morning…: the sections Home groups habits by, and the lock. */}
      <Pressable block
        onClick={() => open('times')}
        className="press99"
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 16px', minHeight: 46, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', marginBottom: 24 }}
      >
        <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }} aria-hidden>
          <circle cx="9" cy="9" r="6.5" />
          <path d="M9 5.5V9l2.5 1.5" />
        </svg>
        <span style={{ flex: 1 }}>{t('Times of day')}</span>
        {state!.profile.sectionLock && <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Locked')}</span>}
        <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
          <path className="flip-rtl" d="M7 4l5 5-5 5" />
        </svg>
      </Pressable>

      <SectionLabel action={canArrange ? { label: editing ? t('Done') : t('Edit'), onClick: () => setArranging(!editing) } : undefined}>{t('Your habits')}</SectionLabel>
      <Reorderable
        editing={editing}
        items={h.habits.map((hb) => ({ id: hb.id, fixed: isPinned(hb), node: <div style={{ marginBottom: 8 }}>{habitCard(hb)}</div> }))}
        onReorder={(ids) => mutate(() => api.reorderHabits(ids)).catch(() => {})}
        handleTop={14}
      />
      <Pressable block
        data-tip="add"
        onClick={() => open('habit')}
        className="press99"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1.5px dashed color-mix(in srgb,var(--indigo) 40%,var(--border))', color: 'var(--indigo)', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer', background: 'color-mix(in srgb,var(--indigo) 6%,transparent)', marginBottom: 8 }}
      >
        <svg width="18" height="18" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }} aria-hidden>
          <path d="M10 4v12M4 10h12" />
        </svg>
        {t('Add a habit')}
      </Pressable>
      <div style={{ height: 20 }} />

      <SectionLabel>{t('History')}</SectionLabel>
      <RangeSeg period={h.period} />
      <Card style={{ padding: 16, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ position: 'relative', width: 96, height: 96, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Ring pct={h.rangePct} colorKey={areaKey('habits')} size={96} stroke={10} />
          <div style={{ position: 'absolute', fontSize: 'var(--t-title2)', fontWeight: 700, color: 'var(--text)', letterSpacing: '-.03em' }}>
            {h.rangePct}
            <span style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>%</span>
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>
            {h.rangeTotal ? t('{rangeDone} of {rangeTotal} check-ins', { rangeDone: h.rangeDone, rangeTotal: h.rangeTotal }) : t('Nothing scheduled')}
          </div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4 }}>
            {h.rangeVsPts == null ? h.period.caption : `${h.period.caption} · ${vsPrevious(h.period.range, h.period.offset, signedPts(h.rangeVsPts))}`}
          </div>
          {h.longestStreak > 1 && (
            <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 8 }}>
              {t('Longest run:') + ' '}<b style={{ color: 'var(--text)', fontWeight: 600 }}>{t('{longestStreak} days', { longestStreak: h.longestStreak })}</b>
            </div>
          )}
        </div>
      </Card>

      <Card tip="days" style={{ padding: 16, marginBottom: 16 }}>
        {/* The same days the range control above is on, whichever it is. */}
        <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 16 }}>{t('Tap a day to see how much of it you did')}</div>
        <HabitHeat
          state={state!}
          from={heatFrom}
          until={heatUntil}
          calendar={h.period.range === 'Week' || h.period.range === 'Month'}
          picked={heatDay}
          onPick={(d) => setHeatDay((p) => (p === d ? null : d))}
        />
        {heatDay != null && heatDay >= heatFrom && heatDay < heatUntil && <HeatDaySummary day={heatDay} />}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 16, fontSize: 'var(--t-cap2)', color: 'var(--text2)' }}>
          <span>{t('Less')}</span>
          {legendSwatch('color-mix(in srgb,var(--text2) 12%,transparent)')}
          {/* The heatmap's own steps, so the key matches its squares. */}
          {HEAT_OPS.slice(1).map((o) => legendSwatch(`color-mix(in srgb,var(--area-habits) ${Math.round(o * 100)}%,transparent)`, o))}
          <span>{t('More')}</span>
        </div>
      </Card>

    </div>
  );
}

/** Under the heatmap, for the day tapped on it: how many of that day's habits got done, and the share. */
function HeatDaySummary({ day }: { day: number }) {
  const { state } = useStore();
  const { done, planned, pct } = dayShares(state!)(day);
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16, padding: '12px 16px', borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'var(--surface2)' }}>
      <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', color: 'var(--text)' }}>
        {date(day, { weekday: 'long', day: 'numeric', month: 'long' })}
        <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>
          {planned ? t('{n} of {total} habits done', { n: num(done), total: num(planned) }) : t('Nothing scheduled')}
        </span>
      </span>
      <span style={{ fontSize: 'var(--t-title2)', fontWeight: 700, color: planned ? 'var(--text)' : 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{planned ? t('{n}%', { n: pct }) : '—'}</span>
    </div>
  );
}
