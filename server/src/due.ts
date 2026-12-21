// When a bill or an income that repeats is due next.

/** The last day of a month (0-11) of a year. */
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

/** The day of the month, 1-31, or null when it isn't one. */
export function cleanDueDay(v: unknown): number | null {
  const n = Number(v);
  return v !== null && v !== '' && Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}

/**
 * One period after `from`. A bill due on the 31st is due on the last day of a
 * shorter month and on the 31st again after it: `dueDay` remembers the day the
 * person chose, which the date alone forgets once it has been to February.
 *
 * Worked out in UTC. The apps send a due date as midday on their own clock,
 * which is the same calendar day in UTC nearly everywhere.
 */
export function nextDue(from: Date, freq: string, dueDay?: number | null): Date {
  const d = new Date(from);
  if (freq === 'Weekly') {
    d.setUTCDate(d.getUTCDate() + 7);
    return d;
  }
  const day = cleanDueDay(dueDay) ?? d.getUTCDate();
  const months = freq === 'Yearly' ? 12 : 1;
  // To the 1st before changing the month: adding a month to 31 January lands
  // on 3 March, which is how February's rent used to be skipped.
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, lastDay(d.getUTCFullYear(), d.getUTCMonth())));
  return d;
}
