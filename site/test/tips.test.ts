import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TIPS, deskKey, pageAt, type DeskPage } from '../src/layout/tips';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const read = (f: string) => fs.readFileSync(path.join(SRC, f), 'utf8');

// The files each page is drawn in.
const FILES: Record<DeskPage, string[]> = {
  overview: ['pages/Overview.tsx'],
  habits: ['pages/Habits.tsx'],
  workouts: ['pages/Fitness.tsx'],
  sleep: ['pages/Fitness.tsx'],
  money: ['pages/money/MoneyOverview.tsx', 'layout/Shell.tsx'],
  tasks: ['pages/Tasks.tsx'],
  notes: ['pages/journal/Notes.tsx', 'pages/journal/NoteDesk.tsx'],
  reflections: ['pages/journal/Journal.tsx', 'pages/journal/Reflections.tsx'],
  friends: ['pages/friends/Friends.tsx'],
  insights: ['pages/Insights.tsx'],
};
const all = () => true;

describe('the website’s own tips', () => {
  it('are two or three short lines a page', () => {
    for (const [page, stops] of Object.entries(TIPS)) {
      expect(stops.length, page).toBeGreaterThanOrEqual(2);
      expect(stops.length, page).toBeLessThanOrEqual(3);
      for (const s of stops) expect(s.line.split(' ').length, s.line).toBeLessThanOrEqual(10);
    }
  });

  it('point at things their page still has', () => {
    for (const [page, stops] of Object.entries(TIPS)) {
      const src = FILES[page as DeskPage].map(read).join('\n');
      for (const { at } of stops) expect(new RegExp(`tip=("${at}"|\\{[^}]*'${at}')`).test(src), `${page}: ${at}`).toBe(true);
    }
  });

  it('go with the page at each address', () => {
    expect(['/', '/habits', '/fitness', '/fitness/sleep', '/money', '/tasks', '/journal/notes', '/journal/reflections', '/friends', '/insights'].map((p) => pageAt(p, all))).toEqual(Object.keys(TIPS));
    for (const p of ['/settings', '/money/budgets', '/habits/1', '/journal/recap', '/journal', '/friends/partner', '/friends/notes', '/nowhere']) expect(pageAt(p, all), p).toBe(null);
  });

  it('leave out a tracker that’s off', () => {
    expect(pageAt('/habits', (t) => t !== 'habits')).toBe(null);
    expect(pageAt('/fitness', (t) => t !== 'workouts')).toBe('sleep');
  });

  it('are kept apart from the phone’s, by names the server takes', () => {
    for (const page of Object.keys(TIPS)) expect(deskKey(page as DeskPage)).toMatch(/^d:[a-z]{2,24}$/);
  });
});
