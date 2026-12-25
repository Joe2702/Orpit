import { fmtClock, parseClock } from './format';
import { isPinned, pinnedFirst } from './habitOrder';
import { addDays, startOfDay } from './period';
import type { AppState, DaySection, Habit, Profile } from '../types';

// Times of day for habits.
//
// A person splits their day into sections, each starting at a time they choose
// and running until the next one starts; the last runs until midnight. Each
// habit can belong to one section or to none (All day). Home lists today's
// habits section by section, and if the person has switched the lock on, a
// habit can't be ticked once its section is over: a "Wake up" habit ticked
// after the Morning section has started doesn't count. Unticking is always
// allowed, and All day habits never lock.
//
// The server keeps the list and each habit's section (server/src/sections.ts);
// everything about time is worked out here, on the device, in its own clock.

// The names stay English underneath, like starter habits, and show through
// tData (i18n/ar.ts AR_DATA); once the person edits them they're their own.
export const DEFAULT_SECTIONS: readonly DaySection[] = [
  { id: 'wake', name: 'Wake up', start: '05:00' },
  { id: 'morning', name: 'Morning', start: '08:00' },
  { id: 'afternoon', name: 'Afternoon', start: '12:00' },
  { id: 'evening', name: 'Evening', start: '17:00' },
];
export const MAX_SECTIONS = 8;

type WithSections = Partial<Pick<Profile, 'sections' | 'sectionLock'>> | null | undefined;

/** The person's sections, earliest first; Orpit's four until they set their own. */
export function sectionsOf(p: WithSections): DaySection[] {
  const list = p?.sections && p.sections.length ? p.sections : DEFAULT_SECTIONS;
  return [...list].sort((a, b) => a.start.localeCompare(b.start));
}

/** A moment on the day that contains `day`, at "HH:MM". */
function at(day: number, hm: string): number {
  const d = new Date(startOfDay(day));
  const [h, m] = hm.split(':').map(Number);
  d.setHours(h || 0, m || 0, 0, 0);
  return d.getTime();
}

/** Local midnight of a "YYYY-MM-DD" day. */
export function dayStart(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getTime();
}

/** When a section runs on the day containing `day`: from its start until the next one's, or midnight. */
export function sectionWindow(sections: DaySection[], id: string, day: number): { start: number; end: number } | null {
  const i = sections.findIndex((s) => s.id === id);
  if (i < 0) return null;
  const next = sections[i + 1];
  return { start: at(day, sections[i].start), end: next ? at(day, next.start) : addDays(startOfDay(day), 1) };
}

export type SectionState = 'past' | 'now' | 'later';

/** Whether a section is over, under way or still to come, at `now`. */
export function sectionState(sections: DaySection[], id: string, now: number = Date.now()): SectionState {
  const w = sectionWindow(sections, id, now);
  if (!w) return 'now';
  return now >= w.end ? 'past' : now >= w.start ? 'now' : 'later';
}

/** The section a habit is in, or null for All day (a section since removed counts as All day). Steps is under Daily Check-In, which has none. */
export function slotOf(sections: DaySection[], habit: Pick<Habit, 'slot' | 'auto'>): DaySection | null {
  if (!habit.slot || habit.auto === 'steps') return null;
  return sections.find((s) => s.id === habit.slot) || null;
}

/**
 * Whether ticking a habit for `day` ("YYYY-MM-DD") is no longer allowed: the
 * lock is on, the habit has a time of day, and that time has ended. Habits
 * Orpit ticks itself (Steps) and All day habits never lock.
 */
export function isLocked(profile: WithSections, habit: Pick<Habit, 'slot' | 'auto'>, day: string, now: number = Date.now()): boolean {
  if (!profile?.sectionLock || habit.auto) return false;
  const sections = sectionsOf(profile);
  const s = slotOf(sections, habit);
  if (!s) return false;
  const w = sectionWindow(sections, s.id, dayStart(day));
  return !!w && now >= w.end;
}

export interface TimeGroup<T> {
  /** Null for All day. */
  section: DaySection | null;
  state: SectionState | null;
  items: T[];
}

/**
 * Today's habits in the order the day runs: each section that has any, then
 * All day. If no habit has a time of day, it's one group with no section, and
 * the list looks just as it did before times of day.
 */
export function groupByTime<T extends Pick<Habit, 'slot' | 'auto'>>(habits: T[], profile: WithSections, now: number = Date.now()): TimeGroup<T>[] {
  const sections = sectionsOf(profile);
  const timed = habits.filter((h) => slotOf(sections, h));
  if (!timed.length) return [{ section: null, state: null, items: habits }];
  const groups: TimeGroup<T>[] = [];
  for (const s of sections) {
    const items = habits.filter((h) => slotOf(sections, h)?.id === s.id);
    if (items.length) groups.push({ section: s, state: sectionState(sections, s.id, now), items });
  }
  const rest = habits.filter((h) => !slotOf(sections, h));
  if (rest.length) groups.push({ section: null, state: null, items: rest });
  return groups;
}

/** "5:00 AM – 8:00 AM", or "5:00 PM – midnight" for the last section. */
export function windowLabel(sections: DaySection[], id: string, midnight: string): string {
  const i = sections.findIndex((s) => s.id === id);
  if (i < 0) return '';
  const next = sections[i + 1];
  return `${fmtClock(parseClock(sections[i].start))} – ${next ? fmtClock(parseClock(next.start)) : midnight}`;
}

/** A fresh id for a section the person adds. */
export function newSectionId(sections: DaySection[]): string {
  for (let n = sections.length + 1; ; n++) {
    const id = `s${n}`;
    if (!sections.some((s) => s.id === id)) return id;
  }
}

/** The next moment a section starts or the day ends after `now`, when Home's "Now" and the locks move on. */
export function nextChange(sections: DaySection[], now: number = Date.now()): number {
  const midnight = addDays(startOfDay(now), 1);
  return sections.map((s) => at(now, s.start)).filter((x) => x > now).reduce((a, b) => Math.min(a, b), midnight);
}

/**
 * Whether ticking `habitId` for `day` is refused by the lock. Unticking never
 * is, so a habit already done for that day is never blocked.
 */
export function tickBlocked(s: Pick<AppState, 'profile' | 'habits' | 'checkins'>, habitId: string, day: string, now: number = Date.now()): boolean {
  if (s.checkins.some((c) => c.habitId === habitId && c.day === day)) return false;
  const h = s.habits.find((x) => x.id === habitId);
  return !!h && isLocked(s.profile, h, day, now);
}

// ---- Editing the list (the phone's Times of day sheet, the website's dialog) ----

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Whether two sections in the list start at the same moment. */
export function clashes(list: DaySection[], s: DaySection): boolean {
  return list.filter((x) => x.start === s.start).length > 1;
}

/** Every time named, at a real HH:MM, and no two at once. */
export function sectionsValid(list: DaySection[]): boolean {
  return list.length > 0 && list.length <= MAX_SECTIONS && list.every((s) => s.name.trim() && HM.test(s.start) && !clashes(list, s));
}

/** A new, empty time: the first free whole hour two after the latest one. */
export function blankSection(list: DaySection[]): DaySection {
  const taken = new Set(list.map((s) => s.start));
  const last = list.reduce((a, s) => Math.max(a, Number(s.start.slice(0, 2))), 3);
  let h = Math.min(23, last + 2);
  while (h > 0 && taken.has(`${String(h).padStart(2, '0')}:00`)) h--;
  return { id: newSectionId(list), name: '', start: `${String(h).padStart(2, '0')}:00` };
}

/**
 * What to store for an edited list: trimmed and earliest first, or null when
 * it's still Orpit's four as `name` shows them, so their names keep following
 * the app's language.
 */
export function sectionsToSave(list: DaySection[], name: (s: string) => string): DaySection[] | null {
  const clean = [...list].map((s) => ({ ...s, name: s.name.trim() })).sort((a, b) => a.start.localeCompare(b.start));
  const defaults = DEFAULT_SECTIONS.map((s) => ({ ...s, name: name(s.name) }));
  return JSON.stringify(clean) === JSON.stringify(defaults) ? null : clean;
}

/** Habits in the order the day runs: Daily Check-In and Steps, then by their time's start, All day last, otherwise as they were. */
export function byTime<T extends Pick<Habit, 'slot' | 'auto' | 'locked'>>(habits: T[], profile: WithSections): T[] {
  const sections = sectionsOf(profile);
  const rank = (h: T) => {
    if (isPinned(h)) return -1;
    const s = slotOf(sections, h);
    return s ? sections.indexOf(s) : sections.length;
  };
  return pinnedFirst(habits).map((h, i) => ({ h, i, r: rank(h) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.h);
}
