import type { RoutineBody } from '../api';
import type { CustomExercise, RoutineItem } from '../types';
import { t } from '../i18n';
import { findExercise } from './exercises';
import { guessCategory } from './gym';

// Ready-made plans, for someone who'd rather start than design. Each is a few
// routines done in turn. Their names are stock names: saved in English and
// shown in the app's language (i18n tData), like the starting categories.

/** An exercise id, how many sets, and the target: reps, or seconds, or metres. */
type Line = [id: string, sets: number, target: { r?: number; s?: number; m?: number }, rest?: number];
export interface PlanRoutine {
  name: string;
  lines: Line[];
}
export interface Plan {
  id: string;
  /** Stock name, saved with each routine to group them. */
  name: string;
  days: number;
  level: 'new' | 'some' | 'any';
  where: 'gym' | 'home' | 'outside';
  about: () => string;
  routines: PlanRoutine[];
}

const r = (n: number) => ({ r: n });
const s = (n: number) => ({ s: n });

export const PLANS: Plan[] = [
  {
    id: 'full3', name: 'Full body', days: 3, level: 'new', where: 'gym',
    about: () => t('The whole body, three days a week. The best place to start: each lift comes round often enough to learn it.'),
    routines: [
      { name: 'Full body A', lines: [['squat', 3, r(8), 150], ['bench', 3, r(8), 120], ['row-cable', 3, r(10)], ['lateral-raise', 2, r(12), 60], ['plank', 3, s(40), 60]] },
      { name: 'Full body B', lines: [['rdl', 3, r(8), 150], ['ohp', 3, r(8), 120], ['pulldown', 3, r(10)], ['leg-extension', 2, r(12), 60], ['curl-db', 2, r(12), 60]] },
      { name: 'Full body C', lines: [['leg-press', 3, r(10), 120], ['bench-incline-db', 3, r(10), 120], ['row-db', 3, r(10)], ['leg-curl-seated', 2, r(12), 60], ['pushdown', 2, r(12), 60]] },
    ],
  },
  {
    id: 'ul4', name: 'Upper and lower', days: 4, level: 'some', where: 'gym',
    about: () => t('Upper body one day, legs the next, twice a week each. A good step up from full body.'),
    routines: [
      { name: 'Upper A', lines: [['bench', 4, r(6), 150], ['row-bb', 4, r(8), 120], ['shoulder-press-db', 3, r(10)], ['pulldown', 3, r(10)], ['curl-ez', 3, r(12), 60], ['pushdown-rope', 3, r(12), 60]] },
      { name: 'Lower A', lines: [['squat', 4, r(6), 180], ['rdl', 3, r(8), 150], ['leg-press', 3, r(10)], ['leg-curl-lying', 3, r(12), 60], ['calf-standing', 4, r(12), 60]] },
      { name: 'Upper B', lines: [['ohp', 4, r(6), 150], ['pullup', 4, r(8), 120], ['bench-incline-db', 3, r(10)], ['row-cable', 3, r(10)], ['lateral-raise', 3, r(15), 60], ['curl-hammer', 3, r(12), 60]] },
      { name: 'Lower B', lines: [['deadlift', 3, r(5), 180], ['squat-front', 3, r(8), 150], ['split-squat', 3, r(10)], ['leg-extension', 3, r(12), 60], ['calf-seated', 4, r(15), 60]] },
    ],
  },
  {
    id: 'ppl', name: 'Push pull legs', days: 6, level: 'some', where: 'gym',
    about: () => t('Pushing, pulling, then legs. Go round once for three days a week, or twice for six.'),
    routines: [
      { name: 'Push', lines: [['bench', 4, r(8), 150], ['ohp', 3, r(8), 120], ['bench-incline-db', 3, r(10)], ['lateral-raise', 4, r(15), 60], ['pushdown', 3, r(12), 60], ['overhead-ext-db', 3, r(12), 60]] },
      { name: 'Pull', lines: [['deadlift', 3, r(5), 180], ['pulldown', 4, r(10), 120], ['row-cable', 3, r(10)], ['face-pull', 3, r(15), 60], ['curl-bb', 3, r(10), 60], ['curl-hammer', 3, r(12), 60]] },
      { name: 'Legs', lines: [['squat', 4, r(8), 180], ['rdl', 3, r(10), 120], ['leg-press', 3, r(12)], ['leg-curl-seated', 3, r(12), 60], ['calf-standing', 4, r(15), 60], ['leg-raise-hanging', 3, r(12), 60]] },
    ],
  },
  {
    id: '5x5', name: 'Five by five', days: 3, level: 'new', where: 'gym',
    about: () => t('Five sets of five on the big lifts, adding a little weight each time. Simple, and it makes you strong.'),
    routines: [
      { name: 'Strength A', lines: [['squat', 5, r(5), 180], ['bench', 5, r(5), 180], ['row-bb', 5, r(5), 150]] },
      { name: 'Strength B', lines: [['squat', 5, r(5), 180], ['ohp', 5, r(5), 180], ['deadlift', 1, r(5), 180]] },
    ],
  },
  {
    id: 'db', name: 'Dumbbells at home', days: 3, level: 'any', where: 'home',
    about: () => t('All you need is a pair of dumbbells and some floor.'),
    routines: [
      { name: 'Dumbbells A', lines: [['squat-goblet', 4, r(12)], ['floor-press', 4, r(10)], ['row-db', 4, r(10)], ['lateral-raise', 3, r(15), 60], ['plank', 3, s(45), 60]] },
      { name: 'Dumbbells B', lines: [['rdl-db', 4, r(10)], ['shoulder-press-db', 4, r(10)], ['lunge', 3, r(12)], ['curl-db', 3, r(12), 60], ['overhead-ext-db', 3, r(12), 60]] },
      { name: 'Dumbbells C', lines: [['split-squat', 4, r(10)], ['fly-db', 3, r(12)], ['rear-delt-fly', 3, r(15), 60], ['curl-hammer', 3, r(12), 60], ['russian-twist', 3, r(20), 60]] },
    ],
  },
  {
    id: 'bw', name: 'No equipment', days: 3, level: 'new', where: 'home',
    about: () => t('Nothing but your own weight, anywhere there’s space to lie down.'),
    routines: [
      { name: 'Bodyweight A', lines: [['pushup', 4, r(12), 60], ['squat-body', 4, r(20), 60], ['glute-bridge', 3, r(15), 60], ['plank', 3, s(45), 45], ['mountain-climber', 3, s(30), 45]] },
      { name: 'Bodyweight B', lines: [['lunge-body', 4, r(12), 60], ['pike-pushup', 3, r(8), 60], ['superman', 3, r(15), 45], ['bench-dip', 3, r(12), 60], ['plank-side', 3, s(30), 45]] },
      { name: 'Bodyweight C', lines: [['burpee', 4, r(10), 60], ['wall-sit', 3, s(45), 60], ['pushup-incline', 3, r(15), 60], ['dead-bug', 3, r(12), 45], ['calf-body', 3, r(20), 45]] },
    ],
  },
  {
    id: 'run3', name: 'Running', days: 3, level: 'any', where: 'outside',
    about: () => t('An easy run, a faster one and a longer one each week. Change the distances to suit you.'),
    routines: [
      { name: 'Easy run', lines: [['run', 1, { m: 4000, s: 1680 }]] },
      { name: 'Intervals', lines: [['walk', 1, s(300)], ['run', 6, { m: 400, s: 130 }, 90], ['walk', 1, s(300)]] },
      { name: 'Long run', lines: [['run', 1, { m: 7000, s: 3000 }]] },
    ],
  },
];

export function planItems(p: PlanRoutine): RoutineItem[] {
  return p.lines.map(([id, n, aim, rest]) => ({
    ex: findExercise({ id, ex: '' })!.name, id, rest: rest ?? null, sets: Array.from({ length: n }, () => ({ reps: aim.r ?? null, weight: null, ...(aim.s ? { s: aim.s } : {}), ...(aim.m ? { m: aim.m } : {}) })),
  }));
}

/** A plan's routines, ready to save, each under the person's own type where one fits. */
export const planRoutines = (p: Plan, cats: { id: string; name: string }[], custom?: CustomExercise[]): RoutineBody[] =>
  p.routines.map((x) => {
    const items = planItems(x);
    const lines = items.reduce((a, i) => a + i.sets.reduce((b, y) => b + (y.s || 40) + (i.rest ?? 90), 0), 0);
    return { name: x.name, catId: guessCategory(items.flatMap((i) => i.sets.map(() => i)), cats, custom), dur: Math.max(10, Math.round(lines / 60 / 5) * 5), intensity: null, items, plan: p.name, days: null, note: null };
  });

export const planWhere = (p: Plan): string => (p.where === 'gym' ? t('At the gym') : p.where === 'home' ? t('At home') : t('Outside'));
export const planLevel = (p: Plan): string => (p.level === 'new' ? t('New to this') : p.level === 'some' ? t('Some experience') : t('Any level'));
