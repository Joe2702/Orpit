import { describe, it, expect } from 'vitest';
import { buildExportZip, counterRows, exportName, fileSize, setRows, todoRows, txnRows, EXPORT_JSON } from '../lib/exportFiles';
import { unzipStored } from '../lib/zip';
import type { Txn } from '../types';

// What "Export data" puts in the zip: a dated name, the server's JSON as it
// came, and a spreadsheet per area that Excel opens with Arabic intact.

const dec = new TextDecoder();
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

const all = {
  version: 2,
  habits: [{ id: 'h1', name: 'قراءة' }],
  checkins: [
    { habitId: 'h1', day: '2026-12-01' },
    { habitId: 'h1', day: '2026-12-03' },
    { habitId: 'gone', day: '2026-12-02' },
  ],
  wCats: [{ id: 'c1', name: 'Run' }],
  workouts: [{ name: 'Morning run', catId: 'c1', dur: 30, dist: '5 km', kcal: 300, intensity: null, note: null, ts: at(2026, 12, 2, 7) }],
  nights: [{ hours: 7.5, quality: 8, bedH: 23, wakeH: 6.5, note: null, ts: at(2026, 12, 2) }],
  txns: [
    { id: 't1', name: 'Talabat, dinner', cat: 'Food', amount: -250, accId: 'a1', ts: at(2026, 12, 3, 20) },
    { id: 't2', name: 'Salary', cat: 'Salary', amount: 30000, income: true, accId: 'a1', ts: at(2026, 12, 1, 9) },
  ] as unknown as Txn[],
  accounts: [{ id: 'a1', name: 'CIB' }],
  todoLists: [{ id: 'l1', name: 'Home' }],
  todos: [
    { listId: 'l1', title: 'Fix the tap', note: null, due: '2026-12-05', doneAt: null },
    { listId: 'l1', title: 'Call mum', note: 'Sunday', due: null, doneAt: '2026-12-02T10:30:00Z' },
  ],
  counters: [{ id: 'k1', name: 'Water', unit: 'glasses' }],
  countLogs: [
    { counterId: 'k1', amount: 1, ts: at(2026, 12, 1, 8) },
    { counterId: 'k1', amount: 2, ts: at(2026, 12, 2, 8) },
  ],
};

describe('exportName', () => {
  it('is dated on the local calendar', () => {
    expect(exportName(new Date(2026, 11, 4, 23, 59).getTime())).toBe('Orpit export 2026-12-04.zip');
    expect(exportName(new Date(2026, 0, 1, 0, 1).getTime())).toBe('Orpit export 2026-01-01.zip');
  });
});

describe('tables', () => {
  it('lists transactions newest first with their account', () => {
    const { header, rows } = txnRows(all.txns, all.accounts);
    expect(header).toHaveLength(8);
    expect(rows.map((r) => r[1])).toEqual(['Talabat, dinner', 'Salary']);
    expect(rows[0][3]).toBe('CIB');
  });
  it('lists every task with its list, due day and when it was done', () => {
    const { rows } = todoRows(all);
    expect(rows[0]).toEqual(['Home', 'Fix the tap', '2026-12-05', '', '']);
    expect(rows[1][0]).toBe('Home');
    expect(rows[1][3]).toMatch(/^2026-12-02 \d\d:\d\d$/);
    expect(rows[1][4]).toBe('Sunday');
  });
  it('lists counter logs newest first with the counter and unit', () => {
    const { rows } = counterRows(all);
    expect(rows.map((r) => r[2])).toEqual([2, 1]);
    expect(rows[0][1]).toBe('Water');
    expect(rows[0][3]).toBe('glasses');
  });
});

describe('buildExportZip', () => {
  const zip = buildExportZip(all, { wCats: [], habits: [] }, at(2026, 12, 4));
  const file = (n: string) => {
    const b = unzipStored(zip, n);
    expect(b, n).not.toBeNull();
    return dec.decode(b!);
  };

  it('holds the full JSON, unchanged', () => {
    expect(JSON.parse(file(EXPORT_JSON))).toEqual(all);
  });

  it('holds a spreadsheet per area, UTF-8 with a byte-order mark', () => {
    for (const n of ['habits.csv', 'workouts.csv', 'sleep.csv', 'money-transactions.csv', 'todos.csv', 'counters.csv']) {
      const raw = unzipStored(zip, n)!;
      expect([raw[0], raw[1], raw[2]], n).toEqual([0xef, 0xbb, 0xbf]);
    }
    // Arabic survives, check-ins of deleted habits don't, quoting works.
    expect(file('habits.csv')).toContain('2026-12-03,قراءة');
    expect(file('habits.csv')).not.toContain('2026-12-02');
    expect(file('money-transactions.csv')).toContain('"Talabat, dinner"');
    expect(file('workouts.csv')).toContain('Morning run');
    expect(file('sleep.csv')).toContain('7.5');
  });
});

describe('fileSize', () => {
  it('says KB below a megabyte and MB above', () => {
    expect(fileSize(300)).toBe('1 KB');
    expect(fileSize(48 * 1024)).toBe('48 KB');
    expect(fileSize(1.25 * 1024 * 1024)).toBe('1.3 MB');
  });
});

describe('workout sets', () => {
  const sets = [
    { ex: 'Bench press', reps: 10, weight: 40, b: 0, k: 'w' as const },
    { ex: 'Bench press', reps: 8, weight: 100, b: 0, rpe: 9, note: 'Paused' },
    { ex: 'Run', reps: 0, weight: null, b: 1, m: 1609, s: 480 },
  ];
  const w = { ...all, workouts: [{ ...all.workouts[0], sets }] } as unknown as Parameters<typeof setRows>[0];
  it('are a line each, numbered within their exercise', () => {
    const { header, rows } = setRows(w);
    expect(header.length).toBe(rows[0].length);
    expect(rows.map((r) => r.slice(1))).toEqual([
      ['Morning run', 'Bench press', 1, 'Warm-up', 40, 10, '', '', '', ''],
      ['Morning run', 'Bench press', 2, '', 100, 8, '', '', 9, 'Paused'],
      ['Morning run', 'Run', 1, '', '', '', 1.61, 480, '', ''],
    ]);
  });
  it('are in the units the person trains in', () => {
    const { header, rows } = setRows({ ...w, profile: { fitness: { unit: 'lb', dist: 'mi' } } } as typeof w);
    expect([header[5], rows[1][5], rows[2][7]]).toEqual(['Weight, lb', 220.5, 1]);
  });
  it('are none for workouts logged without exercises', () => {
    expect(setRows(all as unknown as Parameters<typeof setRows>[0]).rows).toEqual([]);
  });
});
