import { filled, restFor, takeAim, tickSet, valuesOf } from './gymDraft';
import { setText } from './gym';
import { setName } from './exercises';
import type { Draft, DraftBlock, DraftSet, Fit } from './gymStore';
import { getDigits, isRTL, locale, t, tData, tn } from '../i18n';
import type { CustomExercise } from '../types';

// The workout going on, outside the app: the Lock Screen and the Dynamic
// Island (a Live Activity), and the Apple Watch.
//
// None of them can run this code, and the phone may be locked with the page
// asleep when a set is ticked there. So the page hands over everything still
// to do, worded and in order, and the phone's side (ios/App/Shared/
// LiveWorkout.swift) moves along that list by itself. What was ticked or
// skipped comes back as actions, applied here through the same code as a tap
// in the app the moment the page is awake (lib/liveSync.ts).

/** A set still to do. */
export interface LiveStep {
  /** The draft set's uid. */
  id: string;
  ex: string;
  /** "Set 2 of 4", "Warm-up". */
  line: string;
  /** "60 kg × 8"; empty when nothing says what to aim for. */
  aim: string;
  /** Seconds to rest once it's done; 0 for none. */
  rest: number;
  /** Whether it can be ticked as it is, or needs its numbers typed first. */
  ready: boolean;
}
export interface LiveShape {
  v: 1;
  name: string;
  startedAt: number;
  done: number;
  total: number;
  steps: LiveStep[];
  rest: { until: number; total: number } | null;
  /** For the clocks the phone runs itself. */
  locale: string;
  digits: 'latn' | 'arab';
  rtl: boolean;
  t: Record<string, string>;
}
export type LiveAction =
  | { id: string; at: number; kind: 'set'; set: string }
  | { id: string; at: number; kind: 'rest'; until: number | null; total: number };

/** The sets of a workout in the order they're done: supersets take turns. */
export function inOrder(blocks: DraftBlock[]): { b: DraftBlock; s: DraftSet }[] {
  const out: { b: DraftBlock; s: DraftSet }[] = [];
  for (let i = 0; i < blocks.length; ) {
    let end = i + 1;
    while (blocks[i].ss && blocks[end]?.ss === blocks[i].ss) end++;
    const group = blocks.slice(i, end);
    const rounds = Math.max(0, ...group.map((b) => b.sets.length));
    for (let r = 0; r < rounds; r++) for (const b of group) if (b.sets[r]) out.push({ b, s: b.sets[r] });
    i = end;
  }
  return out;
}

const lineOf = (b: DraftBlock, s: DraftSet): string => {
  if (s.k === 'w') return t('Warm-up');
  if (s.k === 'd') return t('Drop set');
  const counted = b.sets.filter((x) => x.k !== 'w' && x.k !== 'd');
  return t('Set {n} of {total}', { n: counted.indexOf(s) + 1, total: counted.length });
};

export function liveShape(d: Draft, f: Fit, custom?: CustomExercise[]): LiveShape {
  const all = inOrder(d.blocks);
  const left = all.filter((x) => !x.s.done);
  return {
    v: 1,
    name: d.name ? tData(d.name) : t('Workout'),
    startedAt: d.startedAt,
    done: all.length - left.length,
    total: all.length,
    steps: left.slice(0, 60).map(({ b, s }, i) => {
      const full = takeAim(s, b.kind, f);
      const v = valuesOf(full, f, b.kind);
      const ready = filled(full, b.kind, f);
      return {
        id: s.uid,
        ex: setName(b, custom) || t('Exercise'),
        line: lineOf(b, s),
        aim: ready ? setText(v, b.kind, f) : '',
        // The last set of all has nothing to rest for, and a drop set follows straight on.
        rest: i < left.length - 1 && s.k !== 'd' ? restFor(d, b.uid, f.rest) : 0,
        ready,
      };
    }),
    rest: d.rest ? { until: d.rest.until, total: d.rest.total } : null,
    locale: locale(),
    digits: getDigits(),
    rtl: isRTL(),
    t: {
      count: tn(all.length, '{done} of {n} set', '{done} of {n} sets', { done: '{done}' }),
      rest: t('Rest'),
      next: t('Next'),
      done: t('Done'),
      skip: t('Skip'),
      more: t('15 seconds more'),
      all: t('All sets done'),
      finish: t('Finish it in Orpit'),
      type: t('Open Orpit to type this set'),
      empty: t('Add an exercise first'),
      restOver: t('Rest is over'),
      restBody: t('Time for your next set.'),
    },
  };
}

/** Actions as the phone kept them, keeping only well-formed ones. */
export function parseLive(raw: unknown): LiveAction[] {
  let list = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  return list.filter(
    (a): a is LiveAction =>
      !!a && typeof a.id === 'string' && Number.isFinite(a.at) &&
      ((a.kind === 'set' && typeof a.set === 'string') || (a.kind === 'rest' && (a.until === null || Number.isFinite(a.until)) && Number.isFinite(a.total)))
  );
}

/** One action done to the workout as it is now. A set ticked twice, or gone since, changes nothing. */
export function applyLive(d: Draft, a: LiveAction, f: Fit, now = Date.now()): Draft {
  if (a.kind === 'set') {
    const next = tickSet(d, a.set, f, a.at);
    if (!next) return d;
    return next.rest && next.rest.until <= now ? { ...next, rest: null } : next;
  }
  // Only the rest that was running then: a set ticked in the app since has its own.
  if (!d.rest || (d.lastTick ?? 0) > a.at) return d;
  return { ...d, rest: a.until && a.until > now ? { ...d.rest, until: a.until, total: a.total } : null };
}
