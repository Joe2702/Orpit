import { stillThere, tipEl, type Tip } from '@core/lib/tipRules';
import { tk } from '../i18n';

// What the second cursor points at on each page, the first time it's opened
// (layout/Tour.tsx). The phone app has its own (web/src/lib/pageTips.ts): these
// are the things a big screen and a mouse can do.

/** What a stop is, for the cursor: what to light, and where on it to click. */
export interface Stop extends Tip {
  keys?: string[];
  /** Where it clicks, within the lit part: the first of these. */
  on?: string;
  /** It clicks the first of these and goes along to the last. They're what's lit, unless `whole`. */
  along?: string;
  whole?: boolean;
  /** How far down it clicks: by the lower edge, so the words stay readable. */
  low?: number;
  /** As tall as this at most. */
  tall?: number;
}

export type DeskPage = 'overview' | 'habits' | 'workouts' | 'sleep' | 'money' | 'tasks' | 'notes' | 'reflections' | 'friends' | 'insights';

export const TIPS: Record<DeskPage, Stop[]> = {
  overview: [
    { at: 'week', line: tk('Tick any day, not just today'), along: '.check', whole: true },
    { at: 'quick', line: tk('Type a task, press Enter'), low: 0.7 },
    { at: 'spent', line: tk('Click a category for its payments'), on: '.hover-row', low: 0.7 },
  ],
  habits: [
    { at: 'squares', line: tk('Click a square to tick that day'), along: 'button', low: 0.7 },
    { at: 'habit', line: tk('Click a row for its full story'), on: 'td', low: 0.7 },
    { at: 'times', line: tk('Group habits by time of day') },
  ],
  workouts: [
    { at: 'log', line: tk('Log a workout from anywhere'), keys: ['W'] },
    { at: 'types', line: tk('Click a type to see only those'), on: '.hover-row', low: 0.7 },
    { at: 'workout', line: tk('Click any workout to open it'), on: 'td:nth-child(2)', low: 0.7 },
  ],
  sleep: [
    { at: 'log', line: tk('Log a night from anywhere'), keys: ['S'] },
    { at: 'usual', line: tk('Your usual bedtime and wake-up'), low: 0.7 },
    { at: 'goal', line: tk('Your goal: click to change it'), low: 0.7 },
  ],
  money: [
    { at: 'tabs', line: tk('Accounts, budgets and bills up here'), along: '.tab', low: 0.68 },
    { at: 'safe', line: tk('What you can spend a day'), low: 0.6 },
    { at: 'account', line: tk('Click an account for its payments'), low: 0.7 },
  ],
  tasks: [
    { at: 'add', line: tk('Type a task, press Enter'), low: 0.7 },
    { at: 'views', line: tk('Jump between today and your lists'), on: 'a', low: 0.7 },
    { at: 'new', line: tk('Start a new list here') },
  ],
  notes: [
    { at: 'tools', line: tk('Type, draw or highlight'), along: '.tool[aria-pressed]', low: 0.7 },
    { at: 'style', line: tk('Change the paper and the font') },
    { at: 'pages', line: tk('Every page, filed by month'), on: 'a', low: 0.7 },
  ],
  reflections: [
    { at: 'write', line: tk('Write about today here') },
    { at: 'day', line: tk('Click any day to read it or fill it in'), low: 0.7 },
  ],
  friends: [
    { at: 'board', line: tk('Click a column to rank by it'), along: '.th-btn', low: 0.7 },
    { at: 'shows', line: tk('Choose what your friends see') },
    { at: 'add', line: tk('Add friends by link, number or email') },
  ],
  insights: [
    { at: 'range', line: tk('Switch week, month or year'), along: 'button', low: 0.75 },
    { at: 'back', line: tk('Step back in time') },
    { at: 'noticed', line: tk('Patterns Orpit found for you'), low: 0.6 },
  ],
};

/** The page at an address, if it has tips. A tab of its own (Sleep, Get better tomorrow) counts as a page. */
export function pageAt(path: string, on: (tracker: string) => boolean): DeskPage | null {
  const [a, b = ''] = path.split('/').filter(Boolean);
  if (!a) return 'overview';
  if (a === 'habits') return !b && on('habits') ? 'habits' : null;
  if (a === 'fitness') return b === 'sleep' || !on('workouts') ? 'sleep' : 'workouts';
  if (a === 'money') return b ? null : 'money';
  if (a === 'tasks') return 'tasks';
  if (a === 'journal') return b === 'notes' || b === 'reflections' ? b : null;
  if (a === 'friends') return b ? null : 'friends';
  return a === 'insights' ? 'insights' : null;
}

/** What it's kept as on the account, beside the phone's own. */
export const deskKey = (page: DeskPage) => `d:${page}`;

const main = () => document.querySelector('main');
export const tipsOn = (page: DeskPage): Stop[] => stillThere(TIPS[page], main());
export const findTip = (at: string) => {
  const m = main();
  return m && tipEl(m, at);
};
