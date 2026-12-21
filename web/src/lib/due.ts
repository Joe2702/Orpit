// When a bill or an income that repeats is due next, on this device's calendar
// (server/src/due.ts does the same for accounts).

import { dayKey } from './format';

/** The moment sent for a due date: midday, so it's the same day on the server's clock too. */
export const dueTs = (day: string): number => new Date(`${day}T12:00:00`).getTime();

/** One period on. A bill due on the 31st falls on the last day of a shorter month, then on the 31st again. */
export function nextDue(from: number, freq: string, dueDay?: number | null): number {
  const d = new Date(from);
  if (freq === 'Weekly') {
    d.setDate(d.getDate() + 7);
    return d.getTime();
  }
  const day = dueDay || d.getDate();
  d.setDate(1); // or 31 January plus a month is 3 March
  d.setMonth(d.getMonth() + (freq === 'Yearly' ? 12 : 1));
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

/** What a new one starts with, until a date is picked: a period from today. */
export const firstDue = (freq: string, now = Date.now()): string => dayKey(nextDue(now, freq));
