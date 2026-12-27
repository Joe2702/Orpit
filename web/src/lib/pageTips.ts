import { tk } from '../i18n';
import type { Screen } from '../store';
import { tourHad } from './quickTour';
import { stillThere, tipsLeft, type Tip, type TipsProfile } from './tipRules';

// Each page explains itself the first time it's opened: the quick tour's light
// goes over two to four things on it, one short line each (PageTips in
// QuickTour.tsx). The website has its own (site/src/layout/tips.ts), and both
// go by the same rules (lib/tipRules).

/** What each page points at, in order. What isn't there (a tracker that's off, an empty card) is passed over. */
export const TIPS: Partial<Record<Screen, Tip[]>> = {
  home: [
    { at: 'tick', line: tk('Tap to tick, hold for more') },
    { at: 'due', line: tk('What’s due, from every list') },
    { at: 'edit', line: tk('Put this page in your order') },
  ],
  finances: [
    { at: 'safe', line: tk('What you can still spend') },
    { at: 'accounts', line: tk('Your accounts. Tap + to transfer') },
    { at: 'manage', line: tk('Budgets, goals and bills live here') },
  ],
  workouts: [
    { at: 'start', line: tk('Start here, tick sets as you go') },
    { at: 'week', line: tk('Your week against your goal') },
    { at: 'more', line: tk('Routines, records and every exercise') },
  ],
  sleep: [
    { at: 'last', line: tk('Last night. Tap it for the whole story') },
    { at: 'log', line: tk('Log a night or a nap here') },
    { at: 'usual', line: tk('Your usual bedtime and wake-up') },
    { at: 'goal', line: tk('Your goal, bedtime and reminders') },
  ],
  habits: [
    { at: 'missed', line: tk('Missed a day? Fill it in') },
    { at: 'add', line: tk('Add a habit here') },
    { at: 'days', line: tk('Stronger color, better day') },
  ],
  todos: [
    { at: 'due', line: tk('What’s due today') },
    { at: 'lists', line: tk('Every list, and what’s left') },
    { at: 'new', line: tk('Start a new list here') },
  ],
  analytics: [
    { at: 'range', line: tk('Switch week, month or year') },
    { at: 'open', line: tk('Open any card for its full story') },
    { at: 'insights', line: tk('See what helps and what doesn’t') },
  ],
  notes: [
    { at: 'today', line: tk('Write or draw on today’s page') },
    { at: 'shared', line: tk('Notes you and your friends share') },
    { at: 'years', line: tk('Every page, filed by month') },
  ],
  reflections: [
    { at: 'mood', line: tk('Tap a face to start writing') },
    { at: 'wrote', line: tk('What you wrote today') },
    { at: 'days', line: tk('Tap any day to read it back') },
  ],
  friends: [
    { at: 'add', line: tk('Add people you know here') },
    { at: 'board', line: tk('Who kept most of their plan') },
    { at: 'partner', line: tk('Pick one friend to check in') },
    { at: 'notes', line: tk('Notes you share live here') },
  ],
  you: [
    { at: 'recap', line: tk('Your month, ready to share') },
    { at: 'badges', line: tk('What you’ve earned so far') },
    { at: 'friends', line: tk('Friends, and how they’re doing') },
    { at: 'settings', line: tk('Themes, reminders and backups') },
  ],
};

/** Whether a page still has its tips to give. Today's wait for the next time the app is opened when the bar tour, which ends there, has only just been had. */
export function tipsDue(p: TipsProfile, page: Screen, guest: boolean): boolean {
  return !!TIPS[page] && !(page === 'home' && tourHad.by === p.email) && tipsLeft(p, page, guest);
}

/** The page's tips whose things are there to point at, or none if there's too little. */
export const tipsOn = (page: Screen, within: ParentNode | null): Tip[] => stillThere(TIPS[page] ?? [], within);
