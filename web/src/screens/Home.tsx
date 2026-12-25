import React from 'react';
import { useStore } from '../store';
import { useData } from '../hooks';
import { api } from '../api';
import { cNum, counterTotals, dayKey, fmtClock, money0, moneyShort, moneySign, relInline, relLabel } from '../lib/format';
import { missedRun } from '../lib/comeback';
import { dayCompleteLine } from '../lib/dayComplete';
import { currentIntention, reviewDue } from '../lib/weekReview';
import { dayPlus, reflectionDay, reflectionDue } from '../lib/reflection';
import { lastNightsWords } from '../lib/journal';
import { TodoRow } from '../TodoRow';
import { Hold } from '../HoldMenu';
import { useItemMenus } from '../lib/itemMenus';
import { useReminderSlide } from '../ReminderOnboarding';
import { ForYou, SlideButton, SlideDismiss, SlideIcon, type Slide } from '../ForYou';
import { freshStart } from '../lib/freshStart';
import { parseLayout, reconcile } from '../lib/layout';
import { Reorderable } from '../Reorderable';
import { Ring } from '../lib/charts';
import { SectionLabel, editBtn, Pressable } from '../ui';
import { enabled } from '../lib/modules';
import { CIcon } from '../lib/iconPaths';
import { Glyph } from '../lib/appIcons';
import { elapsed, formatElapsed } from '../lib/since';
import { date, t, tData, tn } from '../i18n';
import { SleepHabitRow, StepsHabitRow } from '../StepsHabitRow';
import { sleepGoal, sourceName, suggestNight } from '../lib/nights';
import { useSleepActions } from '../lib/sleepActions';
import { useSleepingSince } from '../lib/bedtime';
import { HabitCheck, LikePop, useSkin } from '../HabitCheck';
import { groupByTime, isLocked, nextChange, sectionsOf, windowLabel, type TimeGroup } from '../lib/sections';
import { STEP_GOAL, stepsOn } from '../lib/steps';
import { habitsDueToday, lastNight, tasksForToday, todayTiles, topNudges } from '../lib/today';
import { FLAGS } from '../lib/flags';
import { TodayWorkout } from '../TodayWorkout';

const bigNum: React.CSSProperties = { fontSize: 'clamp(var(--t-title2), 7vw, var(--t-title1))', fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)', lineHeight: 1.05, whiteSpace: 'nowrap' };
const unit: React.CSSProperties = { fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text2)', marginInlineStart: 1 };
const listCard: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' };
const iconCell: React.CSSProperties = { width: 24, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' };
// Header controls are 44 points, Apple's smallest comfortable target (IA-11).
const headBtn: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 'var(--r-pill)', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', cursor: 'pointer', flex: 'none' };
/** The two tiles under the tasks: one figure each, in its area's colour. */
const tile: React.CSSProperties = { ...listCard, padding: 16, cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 };
// The label is the area colour taken a quarter toward the text colour: the
// light theme's money green alone is under 4.5:1 on white at 13px.
const tileHead = (color: string): React.CSSProperties => ({ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-foot)', fontWeight: 600, color: `color-mix(in srgb, ${color} 75%, var(--text))`, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' });
/** A figure for a tile: in full while it fits, shortened ("E£12k") from ten thousand. */
const tileMoney = (n: number) => (Math.abs(n) >= 1e4 ? moneyShort(n) : money0(n));
const tileNote: React.CSSProperties = { fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.35 };

const FRESH_KEY = 'orbit_fresh_dismissed';
/** Directions of the little sparks thrown off when the day's list is finished. */
const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315];

/** Today's fresh-start card, if there is one and it hasn't been dismissed. */
function useFreshStart(openReport: (k: 'week' | 'month' | 'year', offset?: number) => void) {
  const { state } = useStore();
  const [dismissed, setDismissed] = React.useState<string | null>(() => {
    try {
      return localStorage.getItem(FRESH_KEY);
    } catch {
      return null;
    }
  });
  const f = React.useMemo(() => (state ? freshStart(state) : null), [state]);
  if (!f || f.key === dismissed) return null;
  return {
    ...f,
    run: () => openReport(f.kind, 1),
    dismiss: () => {
      try {
        localStorage.setItem(FRESH_KEY, f.key);
      } catch {
        /* private mode: it just comes back next launch */
      }
      setDismissed(f.key);
    },
  };
}

/**
 * Home's clock for times of day: it moves on when a section starts or the day
 * ends (and when the app comes back to the front), so "Now" and the locks
 * change on time without Home redrawing every minute.
 */
function useSectionClock(profile: Parameters<typeof sectionsOf>[0]): number {
  const [now, setNow] = React.useState(() => Date.now());
  const key = JSON.stringify(sectionsOf(profile));
  React.useEffect(() => {
    const tick = () => setNow(Date.now());
    const wait = Math.min(nextChange(JSON.parse(key), now) - Date.now() + 500, 6 * 3600e3);
    const id = setTimeout(tick, Math.max(1000, wait));
    const onShow = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [key, now]);
  return now;
}

/** A time of day's heading in Home's habit list: its name, its hours, and "Now" while it's on. */
function TimeHeader({ group, label }: { group: TimeGroup<unknown>; label: string }) {
  const past = group.state === 'past';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px 8px', borderBottom: '1px solid var(--hairline)' }}>
      <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: past ? 'var(--text3)' : 'var(--text)' }}>{group.section ? tData(group.section.name) : t('All day')}</span>
      {group.state === 'now' && (
        <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--on-accent)', background: 'var(--indigo)', borderRadius: 'var(--r-pill)', padding: '2px 8px' }}>{t('Now')}</span>
      )}
      <span style={{ flex: 1 }} />
      {label && <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{label}</span>}
    </div>
  );
}

export function Home() {
  const { state, go, mutate, mutateOpt, open, haptic, openReport, showToast } = useStore();
  const menus = useItemMenus();
  const skin = useSkin();
  const { d, h } = useData();
  const profile = state!.profile;
  const monthName = date(Date.now(), { month: 'long' });
  // Only habits scheduled for today's weekday (lib/today.ts).
  const todaysHabits = habitsDueToday(h.habits);
  const doneCount = todaysHabits.filter((x) => x.done).length;
  // Times of day: today's habits under Wake up, Morning… with the one under
  // way marked, and, if the person locks them, a habit greyed out once its
  // time is over (lib/sections.ts).
  const now = useSectionClock(profile);
  const sections = sectionsOf(profile);
  const groups = groupByTime(todaysHabits, profile, now);
  const locked = (hb: (typeof todaysHabits)[number]) => !hb.done && isLocked(profile, hb, dayKey(now), now);
  // The one the page's tips show how to tick: Steps ticks itself.
  const plain = todaysHabits.filter((x) => !x.auto && !locked(x));
  const toShow = (plain.find((x) => !x.done) ?? plain[0])?.id;
  const allDone = todaysHabits.length > 0 && doneCount === todaysHabits.length;
  // What to say when the list is done: something true about the person,
  // from their own record (see lib/dayComplete).
  const dayLine = React.useMemo(() => dayCompleteLine(state!), [state]);
  const [burst, setBurst] = React.useState(false);
  // Edit mode: the reorder handles show only after Edit is tapped.
  const [editing, setEditing] = React.useState(false);
  const burstTimer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  React.useEffect(() => () => clearTimeout(burstTimer.current), []);

  // ---- Fresh start ----
  // People take up goals at temporal landmarks: a new week, a new month (Dai,
  // Milkman & Riis, "The Fresh Start Effect", 2014). Those are the days to look
  // back once and set the next stretch up, so the card appears then, and only
  // then, and stays dismissed for that period.
  // The card opens a story report, so it goes with them (lib/flags.ts).
  const freshCard = useFreshStart(openReport);
  const fresh = FLAGS.storyReports ? freshCard : null;
  const dismissFresh = () => fresh && fresh.dismiss();

  // Flip the checkbox instantly, then sync with the server in the background.
  // mutateOpt computes each toggle from the latest state and orders the server
  // responses, so mashing several habits quickly stays visually stable.
  const toggleHabit = (id: string) => {
    const key = dayKey();
    const target = todaysHabits.find((x) => x.id === id);
    if (target && !target.done && isLocked(profile, target, key)) {
      haptic([8, 40, 8]);
      showToast(t('This habit’s time has passed'), undefined, 'lock');
      return;
    }
    // Finishing the list gets its own, longer buzz: closing the day's last
    // open loop is the moment worth marking.
    const finishing = !!target && !target.done && doneCount === todaysHabits.length - 1;
    haptic(finishing ? [14, 70, 28] : 12);
    if (finishing) {
      setBurst(true);
      clearTimeout(burstTimer.current);
      burstTimer.current = setTimeout(() => setBurst(false), 1600);
    }
    mutateOpt((s) => {
      const has = s.checkins.some((c) => c.habitId === id && c.day === key);
      return {
        ...s,
        checkins: has
          ? s.checkins.filter((c) => !(c.habitId === id && c.day === key))
          : [...s.checkins, { habitId: id, day: key }],
      };
    }, () => api.toggleHabit(id, key)).catch(() => {});
  };

  // ---- The weekly review ----
  const weekDue = reviewDue() && (state!.txns.length > 0 || state!.checkins.length > 0);
  // The one thing chosen in it: the review promises it for next week.
  const intention = currentIntention();
  // "Get better tomorrow": offered in the evening (and until four for
  // yesterday), while that day has no reflection yet.
  const reflectDay = reflectionDue(state!, Date.now());

  // ---- Never miss twice, and coming back ----
  // After one missed day, a gentle nudge (with the user's own reason) so a slip
  // doesn't become a spiral. After a longer gap the habit has lapsed, and
  // "you missed it yesterday" would be both untrue and beside the point: what
  // helps then is a smaller first step, not a count of what was lost.
  const todayKey = dayKey();
  const promise = reflectionDay() ? null : lastNightsWords(state!, todayKey);
  const nudge = todaysHabits
    // Sleep can't be done now, and ticks itself.
    .filter((hb) => !hb.done && hb.auto !== 'sleep')
    .map((hb) => {
      const done = new Set(state!.checkins.filter((c) => c.habitId === hb.id).map((c) => c.day));
      const last = [...done].filter((d) => d < todayKey).sort().pop() || null;
      return { ...hb, missed: missedRun(hb.days, done), last };
    })
    .filter((hb) => hb.missed > 0)
    .sort((a, b) => a.missed - b.missed)[0];

  // ---- Getting started ----
  // A brand-new account has empty charts everywhere, which feels like a void.
  // This gives immediate, visible progress (the first step is already done just
  // by signing up) and disappears for good once every step is complete.
  // Only steps for the areas the person turned on, or someone who doesn't
  // track money would keep the card for good.
  const steps = [
    { label: t('Create your account'), done: true },
    enabled(state!, 'habits') && { label: t('Check off a habit'), done: state!.checkins.length > 0 },
    (enabled(state!, 'workouts') || enabled(state!, 'sleep')) && { label: t('Log a workout or a night of sleep'), done: state!.workouts.length > 0 || state!.nights.length > 0 },
    enabled(state!, 'finances') && { label: t('Add your first transaction'), done: state!.txns.length > 0 },
  ].filter((x): x is { label: string; done: boolean } => !!x);
  const stepsDone = steps.filter((s) => s.done).length;
  const showChecklist = stepsDone < steps.length;

  // ---- Movable dashboard blocks ----
  // ---- To-do: late and due tasks, a few, and every list behind "All tasks" ----
  const { shown: due, more: moreDue } = tasksForToday(state!);
  const lists = state!.todoLists;
  const openTotal = state!.todos.filter((x) => x.doneTs == null).length;
  const night = lastNight(state!);
  const tiles = todayTiles(state!);

  const blocks: Record<string, React.ReactNode> = {
    todos: (
      <>
        <SectionLabel action={lists.length ? { label: t('All tasks'), onClick: () => go('todos') } : undefined}>{t('To-do')}</SectionLabel>
        <div data-tip="due" style={listCard}>
          {due.map((x) => {
            const l = lists.find((y) => y.id === x.listId)!;
            return <TodoRow key={x.id} x={x} color={l.color} list={{ name: l.name, color: l.color }} onOpen={() => open('todo', { id: x.id })} />;
          })}
          {/* Today lists a few; say how many more are due rather than hide them. */}
          {moreDue > 0 && (
            <Pressable block onClick={() => go('todos')} className="pressRow" style={{ padding: '12px 16px', borderBottom: '1px solid var(--hairline)', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer' }}>
              {tn(moreDue, 'One more task due', '{n} more tasks due')}
            </Pressable>
          )}
          {lists.length > 0 && due.length === 0 && (
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--hairline)' }}>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{t('Nothing due today')}</div>
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{tn(openTotal, 'One thing to do across your lists', '{n} things to do across your lists')}</div>
            </div>
          )}
          <Pressable block onClick={() => (lists.length ? open('todo') : go('todos'))} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}>
            <span style={iconCell}>
              <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg>
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{lists.length ? t('Add a task') : t('Make your first list')}</div>
              {!lists.length && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('Uni, work, gym: a list for each')}</div>}
            </div>
          </Pressable>
        </div>
      </>
    ),
    habits: (
      <>
        {/* The header carries the week, the habit's real unit: a week counts
            once enough of its check-ins are done (lib/derive.ts). */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 2px 8px' }}>
          <div style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 600, letterSpacing: '-.01em', color: 'var(--text)' }}>{t('Habits')}</div>
          {h.weekPlanned > 0 && (
            <Pressable onClick={() => go('habits')} className="press96 hit" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-foot)', color: 'var(--text2)', cursor: 'pointer', flex: 'none', fontVariantNumeric: 'tabular-nums' }}>
              <span aria-hidden style={{ display: 'inline-flex' }}>
                <Ring pct={Math.min(100, (h.weekDone / h.weekPlanned) * 100)} colorKey="area-habits" size={20} stroke={3} />
              </span>
              {t('{done} of {total} this week', { done: h.weekDone, total: h.weekPlanned })}
            </Pressable>
          )}
        </div>
        {todaysHabits.length === 0 ? (
          h.habits.length === 0 ? (
            <Pressable block onClick={() => open('habit')} className="pressRow" style={{ ...listCard, display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}>
              <span style={iconCell}>
                <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg>
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Add a habit')}</div>
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('Something small you want to do most days')}</div>
              </div>
            </Pressable>
          ) : (
            <div style={{ ...listCard, padding: '16px 16px', fontSize: 'var(--t-sub)', color: 'var(--text2)', textAlign: 'center' }}>{t('Nothing scheduled today')}</div>
          )
        ) : (
          <div style={listCard}>
            {/* Progress across the day's list. Effort rises as a goal gets
                close (the goal-gradient effect), so the bar is the nudge. */}
            <div style={{ height: 3, background: 'var(--hairline)' }}>
              <div style={{ height: '100%', width: `${(doneCount / todaysHabits.length) * 100}%`, background: 'var(--area-habits)', transition: 'width .45s cubic-bezier(.2,.8,.2,1)' }} />
            </div>
            {allDone && (
              // The high point of the day in the app. Finishing the list right
              // here gets the burst; opening the app on a finished day just
              // shows the row, so it never turns into a fanfare on every launch.
              <div className="daydone" data-burst={burst ? '' : undefined} role="status" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--hairline)' }}>
                <span className="daydone-badge" aria-hidden>
                  <svg width="16" height="16" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                  </svg>
                  {SPARKS.map((a) => (
                    <i key={a} className="daydone-spark" style={{ ['--a' as string]: `${a}deg` }} />
                  ))}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{t('Today’s list is done.')}</div>
                  <div className="daydone-line" style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{dayLine.text}</div>
                </div>
              </div>
            )}
            {groups.map((g) => (
              <React.Fragment key={g.section?.id ?? 'all'}>
                {(g.section || groups.length > 1) && <TimeHeader group={g} label={g.section ? windowLabel(sections, g.section.id, t('midnight')) : ''} />}
                {g.items.map((hb) => hb.auto === 'steps' ? (
                  <Hold key={hb.id} items={() => menus.habit(hb.id)}><StepsHabitRow done={hb.done} total={hb.total} goal={hb.goal || STEP_GOAL} count={stepsOn(state!, dayKey())?.count ?? 0} onOpen={() => open('steps')} /></Hold>
                ) : hb.auto === 'sleep' ? (
                  <Hold key={hb.id} items={() => menus.habit(hb.id)}><SleepHabitRow done={hb.done} total={hb.total} goal={sleepGoal(state!)} hours={night?.hours ?? null} onOpen={() => (night ? go('night', { id: night.id, ts: night.ts }) : open('sleep'))} /></Hold>
                ) : (
                  <Hold key={hb.id} items={() => menus.habit(hb.id)}>
                  <Pressable block data-tip={hb.id === toShow ? 'tick' : undefined} onClick={() => toggleHabit(hb.id)} role="checkbox" aria-checked={hb.done} aria-disabled={locked(hb) || undefined} aria-label={tData(hb.name)} style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 16, padding: '16px 16px', borderBottom: '1px solid var(--hairline)', cursor: 'pointer' }}>
                    <span style={{ display: 'inline-flex', opacity: locked(hb) ? 0.4 : 1 }}>
                      <HabitCheck done={hb.done} />
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: hb.done || locked(hb) ? 'var(--text3)' : 'var(--text)', textDecoration: hb.done && skin.strike ? 'line-through' : 'none', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', transition: 'color .2s' }}>{tData(hb.name)}</div>
                      {locked(hb) ? (
                        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text3)', marginTop: 2, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }}>
                            <rect x="2.5" y="5.5" width="7" height="5" rx="1.2" />
                            <path d="M4 5.5V4a2 2 0 0 1 4 0v1.5" />
                          </svg>
                          {t('Time passed')}
                        </div>
                      ) : (
                        // The plan the user wrote ("after my morning coffee") is
                        // the most useful thing to read at the moment of doing it,
                        // with the reminder's time after it ("In bed · 22:00").
                        // The time is a box of its own, so a long cue is cut at
                        // its own end and the time always shows; as one string,
                        // an English cue in an Arabic row lost its start instead.
                        (hb.cue || hb.reminderTime) && !hb.done && (
                          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, display: 'flex', gap: 4, minWidth: 0, whiteSpace: 'nowrap' }}>
                            {hb.cue ? (
                              <>
                                <span dir="auto" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{hb.cue}</span>
                                {hb.reminderTime && <span style={{ flex: 'none' }}>· {hb.reminderTime}</span>}
                              </>
                            ) : (
                              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{t('Reminder at {reminderTime}', { reminderTime: hb.reminderTime ?? '' })}</span>
                            )}
                          </div>
                        )
                      )}
                    </div>
                    <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', flex: 'none', fontVariantNumeric: 'tabular-nums' }}>{hb.total}</div>
                    <LikePop done={hb.done} />
                  </Pressable>
                  </Hold>
                ))}
              </React.Fragment>
            ))}
          </div>
        )}
      </>
    ),

    // Two figures a day turns on: what's safe to spend and how last night
    // went. Each tile opens its area, or, before there's a figure, says how
    // to get one.
    glance: (
      // Two side by side even on a 320px phone; one alone takes the row.
      <div style={{ display: 'grid', gridTemplateColumns: tiles.length > 1 ? 'repeat(2, minmax(0, 1fr))' : '1fr', gap: 12 }}>
        {tiles.includes('safe') && (
          <Pressable onClick={() => go('finances')} className="press" style={tile}>
            <div style={tileHead('var(--area-money)')}>
              <Glyph name="wallet" size={16} color="var(--area-money)" />
              {t('Safe to spend')}
            </div>
            {d.safe ? (
              <>
                <div style={{ ...bigNum, color: d.safe.left < 0 ? 'var(--danger)' : 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
                  {d.safe.left < 0 ? moneySign('−') + tileMoney(-d.safe.left) : tileMoney(d.safe.daysLeft === 1 ? d.safe.left : d.safe.perDay)}
                </div>
                <div style={tileNote}>
                  {d.safe.left < 0 ? t('Over what this month allows.') : d.safe.daysLeft === 1 ? t('left for today') : d.safe.basis === 'income' ? t('today, after bills') : t('today, within your budgets')}
                </div>
              </>
            ) : (
              <>
                <div style={{ ...bigNum, color: 'var(--text3)' }}>—</div>
                <div style={tileNote}>{t('Add your income or a budget to see it')}</div>
              </>
            )}
          </Pressable>
        )}
        {tiles.includes('sleep') && (
          <Pressable onClick={() => (night ? go('sleep') : open('sleep'))} className="press" style={tile}>
            <div style={tileHead('var(--area-sleep)')}>
              <Glyph name="moon" size={16} color="var(--area-sleep)" />
              {t('Sleep')}
            </div>
            {night ? (
              <>
                <div style={bigNum}>
                  {Math.floor(Math.round(night.hours * 60) / 60)}
                  <span style={unit}>{t('h')}</span> {String(Math.round(night.hours * 60) % 60).padStart(2, '0')}
                  <span style={unit}>{t('m')}</span>
                </div>
                <div style={tileNote}>{night.source ? t('last night, from {source}', { source: sourceName(night.source) }) : t('last night')}</div>
              </>
            ) : (
              <>
                <div style={{ ...bigNum, color: 'var(--text3)' }}>—</div>
                <div style={tileNote}>{t('Log last night')}</div>
              </>
            )}
          </Pressable>
        )}
      </div>
    ),

    workout: <TodayWorkout />,

    milestones: (
      <>
        <SectionLabel>{t('Counting since')}</SectionLabel>
        <div style={listCard}>
          {state!.milestones.map((m) => {
            const e = elapsed(new Date(`${m.since}T12:00:00`).getTime());
            return (
              <Pressable block
                key={m.id}
                onClick={() => open('milestone', m)}
                className="pressRow"
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--hairline)', cursor: 'pointer' }}
              >
                <span style={iconCell}>
                  <CIcon icon={m.icon} color="var(--text2)" size={19} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</div>
                  <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{formatElapsed(e)}</div>
                </div>
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', flex: 'none', fontVariantNumeric: 'tabular-nums', textAlign: 'end' }}>
                  {tn(e.totalDays, '{n} day', '{n} days')}
                </div>
              </Pressable>
            );
          })}
          <Pressable block
            onClick={() => open('milestone')}
            className="pressRow"
            style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}
          >
            <span style={iconCell}>
              <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg>
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>
                {state!.milestones.length ? t('Add a date') : t('Count from a date')}
              </div>
              {!state!.milestones.length && (
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('A quit date, an anniversary, a birthday')}</div>
              )}
            </div>
          </Pressable>
        </div>
      </>
    ),
    // Counters and "Counting since" share one card until a date is added, so
    // two empty sections don't lengthen Today.
    counters: (
      <>
        <SectionLabel>{state!.counters.length ? t('Counters in {monthName}', { monthName }) : t('Counters')}</SectionLabel>
        <div style={listCard}>
          <Pressable block onClick={() => go('counters')} className="pressRow" style={{ cursor: 'pointer' }}>
            {state!.counters.length ? (
              state!.counters.slice(0, 4).map((c) => {
                const t = counterTotals(state!.countLogs, c.id);
                return (
                  <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--hairline)' }}>
                    <span style={iconCell}>
                      <CIcon icon={c.icon} color="var(--text2)" size={18} />
                    </span>
                    {/* Named at Body, regular, like the habit rows above it;
                        the figure keeps the weight. */}
                    <span dir="auto" className="own-line" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.name}</span>
                    <span style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)', flex: 'none', fontVariantNumeric: 'tabular-nums' }}>
                      {cNum(t.month)} <span style={{ fontSize: 'var(--t-foot)', fontWeight: 500, color: 'var(--text2)' }}>{c.unit}</span>
                    </span>
                  </div>
                );
              })
            ) : (
              // Empty state: nudge people to create their first counter.
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: state!.milestones.length ? 'none' : '1px solid var(--hairline)' }}>
                <span style={iconCell}>
                  <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg>
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Start a counter')}</div>
                  <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('Water, pages, pull-ups: anything you count')}</div>
                </div>
              </div>
            )}
          </Pressable>
          {!state!.milestones.length && (
            <Pressable block onClick={() => open('milestone')} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}>
              <span style={iconCell}>
                <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}><path d="M9 4v10M4 9h10" /></svg>
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Count from a date')}</div>
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('A quit date, an anniversary, a birthday')}</div>
              </div>
            </Pressable>
          )}
        </div>
      </>
    ),
  };

  // Respect the trackers the user chose to see.
  const blockList = [
    ...(enabled(state!, 'habits') ? ['habits'] : []),
    ...(enabled(state!, 'todos') ? ['todos'] : []),
    ...(tiles.length ? ['glance'] : []),
    ...(enabled(state!, 'workouts') ? ['workout'] : []),
    ...(enabled(state!, 'counters') ? ['counters'] : []),
    // Once there's a date to count from it has its own section, whichever
    // trackers are on: a milestone belongs to none of them. With Counters off
    // it shows empty too, since the counters card is where it starts.
    ...(state!.milestones.length || !enabled(state!, 'counters') ? ['milestones'] : []),
  ];
  const order = reconcile(parseLayout(profile.layout).home, blockList);
  const items = order.map((id) => ({ id, node: <div style={{ marginBottom: 24 }}>{blocks[id]}</div> }));
  const saveOrder = (ids: string[]) => {
    const next = { ...parseLayout(profile.layout), home: ids };
    mutate(() => api.updateMe({ layout: JSON.stringify(next) }));
  };

  // ---- Nudges: at most two short rows above Habits ----
  // Only when there's something to do now, the most urgent first: a habit at
  // risk has to be done today, the rest keeps for the week. They stack rather
  // than swipe, so none hides behind another (IA-08).
  const reminder = useReminderSlide();
  const sleepActs = useSleepActions();
  const since = useSleepingSince();
  const tracksSleep = enabled(state!, 'sleep');
  // Last night at the usual times, for one tap; only until the evening.
  const guess = tracksSleep && since == null ? suggestNight(state!, now) : null;
  const slides = topNudges<Slide>([
    tracksSleep && since != null && {
      key: 'asleep',
      icon: SlideIcon.moon,
      title: t('Sleeping since'),
      text: fmtClock(new Date(since).getHours() + new Date(since).getMinutes() / 60),
      onOpen: () => go('sleep'),
      end: <SlideButton onClick={() => sleepActs.awake()}>{t('I’m awake')}</SlideButton>,
    },
    !!guess && {
      key: 'slept',
      icon: SlideIcon.moon,
      title: t('Last night, the usual?'),
      text: t('{bed} – {wake}. Tap to change.', { bed: fmtClock(guess.bedH), wake: fmtClock(guess.wakeH) }),
      onOpen: () => open('sleep'),
      end: <SlideButton onClick={() => void sleepActs.log(guess, { quick: true })} label={t('Yes, log it')}>{t('Yes')}</SlideButton>,
    },
    enabled(state!, 'habits') && nudge && {
      key: 'nudge-' + nudge.id,
      icon: SlideIcon.habit,
      title: tn(nudge.missed, 'Don’t miss {name} twice', 'Back to {name}?', { name: nudge.name }),
      text:
        nudge.missed === 1
          ? nudge.why
            ? t('You said: “{why}”', { why: nudge.why })
            : t('You missed it last time. Today keeps it going.')
          : nudge.last
            ? t('Last done {when}. Start small today: two minutes counts.', { when: relInline(new Date(nudge.last + 'T12:00:00').getTime()) })
            : t('Last done a while ago. Start small today: two minutes counts.'),
      end: (
        <SlideButton onClick={() => toggleHabit(nudge.id)} label={t('Check off {name}', { name: nudge.name })}>
          {t('Done')}
        </SlideButton>
      ),
    },
    !!reflectDay && {
      key: 'reflect-' + reflectDay,
      icon: SlideIcon.reflect,
      title: t('Get better tomorrow'),
      text: reflectDay === todayKey ? t('A line about today, and one thing to do better tomorrow.') : t('Yesterday has no reflection yet. A line before bed?'),
      onOpen: () => go('reflect', { day: reflectDay }),
    },
    // What they said last night would make today better, back when it can still help.
    !!promise && {
      key: 'promise-' + todayKey,
      icon: SlideIcon.reflect,
      title: t('To make today better'),
      text: <span dir="auto" className="own-text" style={{ display: 'block' }}>{promise}</span>,
      onOpen: () => go('reflect', { day: dayPlus(todayKey, -1) }),
    },
    weekDue && {
      key: 'review',
      icon: SlideIcon.review,
      title: t('Last 7 days'),
      text: t('A minute to look back, and one thing to aim for next week.'),
      onOpen: () => go('weekreview'),
    },
    fresh && {
      key: 'fresh',
      icon: SlideIcon.fresh,
      title: fresh.title,
      text: fresh.body,
      label: fresh.cta,
      onOpen: fresh.run,
      end: <SlideDismiss onClick={dismissFresh} />,
    },
    reminder,
    !weekDue && !!intention && {
      key: 'aim',
      icon: SlideIcon.aim,
      title: intention,
      text: t('The one thing you chose in your weekly review.'),
    },
  ]);

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .4s ease' }}>
      {/* The date on its own line, then the title with the controls beside
          it, so the date never shares its width with three buttons.
          Achievements and You have their own tab; the avatar that led there
          is gone. */}
      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginBottom: 4 }}>
        {date(Date.now(), { weekday: 'long', month: 'long', day: 'numeric' })}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 24 }}>
        {/* A touch smaller on the narrowest phones, where wider skin fonts would run under the buttons. */}
        <h1 className="display" style={{ flex: 1, minWidth: 0, fontSize: 'clamp(var(--t-title1), 10vw, var(--t-large))', lineHeight: 1.05, color: 'var(--text)', margin: 0 }}>
          {t('Today')}
        </h1>
        <Pressable onClick={() => go('search')} className="press96 hit" aria-label={t('Search')} style={headBtn}>
          <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
            <circle cx="8.5" cy="8.5" r="5.5" />
            <path d="M13 13l3 3" />
          </svg>
        </Pressable>
        {items.length > 1 && (
          <Pressable data-tip="edit" onClick={() => setEditing((v) => !v)} className="press96 hit" aria-pressed={editing} aria-label={editing ? t('Done') : t('Edit Today')} style={editBtn(editing)}>
            {editing ? t('Done') : t('Edit')}
          </Pressable>
        )}
      </div>

      <ForYou slides={slides} />

      <Reorderable items={items} onReorder={saveOrder} handleTop={4} editing={editing} />

      {/* Getting started sits under the sections, not above Habits: only one
          or two short nudges go up there. */}
      {showChecklist && (
        <div style={{ ...listCard, padding: '16px 16px', marginBottom: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', flex: 1 }}>{t('Getting started')}</span>
            <span style={{ fontSize: 'var(--t-foot)', fontWeight: 700, color: 'var(--indigo)' }}>{t('{stepsDone} of {n}', { stepsDone, n: steps.length })}</span>
          </div>
          <div style={{ height: 4, borderRadius: 'var(--r-pill)', background: 'var(--hairline)', overflow: 'hidden', marginBottom: 16 }}>
            <div style={{ width: `${(stepsDone / steps.length) * 100}%`, height: '100%', borderRadius: 'var(--r-pill)', background: 'var(--indigo)', transition: 'width .4s' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {steps.map((s) => (
              <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{ width: 19, height: 19, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: s.done ? 'var(--indigo)' : 'transparent', border: `1.5px solid ${s.done ? 'var(--indigo)' : 'var(--border)'}` }}
                >
                  {s.done && (
                    <svg width="11" height="11" style={{ fill: 'none', stroke: 'var(--surface)', strokeWidth: 2.8, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                      <path d="M2.5 5.8l2.2 2.2L9 3.4" />
                    </svg>
                  )}
                </span>
                <span style={{ fontSize: 'var(--t-foot)', color: s.done ? 'var(--text2)' : 'var(--text)', textDecoration: s.done ? 'line-through' : 'none' }}>{s.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
