// The evening reflection ("Get better tomorrow") and the notes journal: one
// of each per day, saved whole, in the state bundle (a page only as its
// outline), in the export, and back again from it.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, Client, type Server } from './harness';

let server: Server;
before(async () => {
  server = await startServer();
});
after(() => server?.stop());

interface Reflection { day: string; summary: string | null; body: string | null; good: string | null; mood: number | null; ts: number }
interface PageMeta { day: string; typeface: string; size: string; ink: string; paper: string; chars: number; words: number; preview: string; marks: number; ts: number }
interface Page { day: string; body: string; typeface: string; size: string; ink: string; paper: string; strokes: { t: string; c: string; w: number; p: number[] }[]; ts: number }
type S = { reflections: Reflection[]; pages: PageMeta[] };
const st = (c: Client) => c.state as unknown as S;

test('a reflection a day: saved whole, changed, and taken back when emptied', async () => {
  const c = await new Client(server.base).signup();
  assert.deepEqual(st(c).reflections, []);

  await c.call('/api/reflections/2026-12-10', 'PUT', { summary: 'Long day, good gym session', body: 'Sleep earlier.\nPlan lunch the night before.' });
  await c.call('/api/reflections/2026-12-11', 'PUT', { summary: '  Quiet day  ' });
  assert.deepEqual(
    st(c).reflections.map((r) => [r.day, r.summary, r.body]),
    [
      ['2026-12-11', 'Quiet day', null],
      ['2026-12-10', 'Long day, good gym session', 'Sleep earlier.\nPlan lunch the night before.'],
    ]
  );

  // The same day again replaces it, so a replayed save changes nothing.
  await c.call('/api/reflections/2026-12-11', 'PUT', { summary: 'Quiet day', body: 'Call Mum.' });
  await c.call('/api/reflections/2026-12-11', 'PUT', { summary: 'Quiet day', body: 'Call Mum.' });
  assert.equal(st(c).reflections.length, 2);
  assert.equal(st(c).reflections[0].body, 'Call Mum.');

  // A summary is one line, and cut to length.
  await c.call('/api/reflections/2026-12-12', 'PUT', { summary: `two\nlines ${'x'.repeat(300)}` });
  const long = st(c).reflections.find((r) => r.day === '2026-12-12')!;
  assert.ok(!long.summary!.includes('\n'));
  assert.equal(long.summary!.length, 140);

  // Emptying both parts is the same as never writing it: the day counts as skipped again.
  await c.call('/api/reflections/2026-12-12', 'PUT', { summary: '  ', body: '' });
  assert.ok(!st(c).reflections.some((r) => r.day === '2026-12-12'));
  await c.call('/api/reflections/2026-12-10', 'DELETE');
  assert.deepEqual(st(c).reflections.map((r) => r.day), ['2026-12-11']);

  await assert.rejects(c.call('/api/reflections/yesterday', 'PUT', { summary: 'x' }), /400/);
  await assert.rejects(c.call('/api/reflections/2026-02-30', 'PUT', { summary: 'x' }), /400/);
  await assert.rejects(c.call('/api/reflections/2099-01-01', 'PUT', { summary: 'x' }), /400/);
});

test('how the day felt and what went well, kept when an older app doesn’t send them', async () => {
  const c = await new Client(server.base).signup();
  const day = () => st(c).reflections.find((r) => r.day === '2026-12-10');
  // A face alone is an entry.
  await c.call('/api/reflections/2026-12-10', 'PUT', { mood: 4, summary: null, good: null, body: null });
  assert.deepEqual([day()!.mood, day()!.summary, day()!.good, day()!.body], [4, null, null, null]);
  await c.call('/api/reflections/2026-12-10', 'PUT', { mood: 4, summary: 'Fine', good: ' Ran 6k ', body: null });
  assert.equal(day()!.good, 'Ran 6k');
  // The version from before them sends only its own two.
  await c.call('/api/reflections/2026-12-10', 'PUT', { summary: 'Better than fine', body: 'Sleep' });
  assert.deepEqual([day()!.mood, day()!.summary, day()!.good, day()!.body], [4, 'Better than fine', 'Ran 6k', 'Sleep']);
  await c.call('/api/reflections/2026-12-10', 'PUT', { summary: null, body: null });
  assert.deepEqual([day()!.mood, day()!.good], [4, 'Ran 6k']);
  // Only the five faces there are.
  await c.call('/api/reflections/2026-12-10', 'PUT', { mood: 9, summary: 'x', good: null, body: null });
  assert.deepEqual([day()!.mood, day()!.good], [null, null]);
  await c.call('/api/reflections/2026-12-10', 'PUT', { mood: null, summary: null, good: null, body: null });
  assert.equal(day(), undefined);
});

test('a page a day: its outline in the state, the whole of it on request', async () => {
  const c = await new Client(server.base).signup();
  const strokes = [
    { t: 'pen', c: 'indigo', w: 4, p: [10, 20, 30.4, 40.6, 5000, -9] },
    { t: 'hl', c: 'amber', w: 24, p: [100, 100, 400, 100] },
    { t: 'pen', c: 'not-a-colour', w: 999, p: [1, 2] },
    { t: 'pen', p: [] },
    'nonsense',
  ];
  await c.call('/api/pages/2026-12-14', 'PUT', { body: 'Dear diary,\nToday I ran 5k.  ', typeface: 'hand', size: 'lg', ink: 'teal', paper: 'amber', strokes });
  const meta = st(c).pages.find((p) => p.day === '2026-12-14')!;
  assert.deepEqual(
    { typeface: meta.typeface, size: meta.size, ink: meta.ink, paper: meta.paper, chars: meta.chars, words: meta.words, marks: meta.marks },
    { typeface: 'hand', size: 'lg', ink: 'teal', paper: 'amber', chars: 'Dear diary,\nToday I ran 5k.'.length, words: 6, marks: 3 }
  );
  assert.equal(meta.preview, 'Dear diary,\nToday I ran 5k.');
  // The strokes stay out of the bundle every save sends back.
  assert.ok(!('strokes' in meta) && !('body' in meta));

  const page = await c.call<Page>('/api/pages/2026-12-14');
  assert.equal(page.body, 'Dear diary,\nToday I ran 5k.');
  // Points are whole page units, kept on the page; a colour or width that
  // makes no sense falls back; a stroke with no points is dropped.
  assert.deepEqual(page.strokes, [
    { t: 'pen', c: 'indigo', w: 4, p: [10, 20, 30, 41, 1000, 0] },
    { t: 'hl', c: 'amber', w: 24, p: [100, 100, 400, 100] },
    { t: 'pen', c: 'ink', w: 60, p: [1, 2] },
  ]);

  // Saved again, whole: the look changes, an unknown font falls back.
  await c.call('/api/pages/2026-12-14', 'PUT', { body: 'Rewritten', typeface: 'comic', strokes: [] });
  const again = await c.call<Page>('/api/pages/2026-12-14');
  assert.deepEqual([again.body, again.typeface, again.size, again.ink, again.paper, again.strokes], ['Rewritten', 'serif', 'md', 'ink', 'white', []]);

  // A page with nothing on it isn't kept; a drawing alone is.
  await c.call('/api/pages/2026-12-15', 'PUT', { body: '   ', strokes: [] });
  assert.ok(!st(c).pages.some((p) => p.day === '2026-12-15'));
  await c.call('/api/pages/2026-12-15', 'PUT', { body: '', strokes: [{ t: 'pen', p: [5, 5, 6, 6] }] });
  assert.equal(st(c).pages.find((p) => p.day === '2026-12-15')!.words, 0);
  await assert.rejects(c.call('/api/pages/2026-12-16'), /404/);

  await c.call('/api/pages/2026-12-15', 'DELETE');
  assert.deepEqual(st(c).pages.map((p) => p.day), ['2026-12-14']);
  await assert.rejects(c.call('/api/pages/12-14-2026', 'PUT', { body: 'x' }), /400/);
});

test('both go in the export, come back from it, and go with a reset', async () => {
  const a = await new Client(server.base).signup();
  await a.call('/api/reflections/2026-12-01', 'PUT', { summary: 'First of the month', body: 'Start the budget.', good: 'Paid the rent', mood: 5 });
  await a.call('/api/pages/2026-12-01', 'PUT', { body: 'Page one', typeface: 'mono', strokes: [{ t: 'hl', c: 'rose', w: 20, p: [0, 0, 10, 10] }] });
  const file = await a.call<{ reflections: unknown[]; pages: unknown[] }>('/api/export');
  assert.equal(file.reflections.length, 1);
  assert.equal(file.pages.length, 1);

  // Into an account that has its own page that day: that one stays.
  const b = await new Client(server.base).signup();
  await b.call('/api/pages/2026-12-01', 'PUT', { body: 'Mine already' });
  const r = await b.call<{ added: number; skipped: number; state: S }>('/api/import', 'POST', { data: file });
  assert.ok(r.added >= 1);
  await b.call('/api/state');
  assert.equal(st(b).reflections[0].body, 'Start the budget.');
  assert.deepEqual([st(b).reflections[0].good, st(b).reflections[0].mood], ['Paid the rent', 5]);
  assert.equal((await b.call<Page>('/api/pages/2026-12-01')).body, 'Mine already');

  // Restoring the same file twice adds nothing the second time.
  const c = await new Client(server.base).signup();
  await c.call('/api/import', 'POST', { data: file });
  await c.call('/api/import', 'POST', { data: file });
  await c.call('/api/state');
  assert.equal(st(c).reflections.length, 1);
  const page = await c.call<Page>('/api/pages/2026-12-01');
  assert.deepEqual([page.body, page.typeface, page.strokes], ['Page one', 'mono', [{ t: 'hl', c: 'rose', w: 20, p: [0, 0, 10, 10] }]]);

  await c.call('/api/reset', 'POST');
  assert.deepEqual([st(c).reflections, st(c).pages], [[], []]);
});
