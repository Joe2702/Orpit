import { describe, it, expect, vi, beforeEach } from 'vitest';

// What the iPhone's widgets and Siri queue while Orpit is closed, applied
// when it opens. The promise: everything lands, in order, and nothing twice,
// whatever happens between taking the queue and the server answering.

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
});
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}) }));

import { applyWidgetQueue, failureKind, opIdFor, parseActions, planAction, MAX_TRIES, type Step, type WidgetAction } from '../lib/widgetQueue';
import type { AppState } from '../types';

const DAY = '2026-12-11';
const AT = Date.parse('2026-12-11T09:30:00');

const state = (over: Partial<AppState> = {}): AppState =>
  ({
    habits: [{ id: 'h1', name: 'Read' }, { id: 'h2', name: 'Walk' }],
    checkins: [],
    txns: [],
    fcats: [
      { id: 'c0', name: 'Salary', kind: 'income' },
      { id: 'c1', name: 'Food', kind: 'expense' },
      { id: 'c2', name: 'Transport', kind: 'expense' },
    ],
    accounts: [{ id: 'a1', name: 'Cash' }],
    todoLists: [{ id: 'l1', name: 'Home' }],
    todos: [],
    ...over,
  }) as unknown as AppState;

const habit = (id: string, habitId: string, done: boolean, day = DAY): WidgetAction => ({ id, at: AT, kind: 'habit', habitId, day, done });
const expense = (id: string, amount: number, extra: { cat?: string; note?: string; at?: number } = {}): WidgetAction => ({ id, at: extra.at ?? AT, kind: 'expense', amount, ...(extra.cat ? { cat: extra.cat } : {}), ...(extra.note ? { note: extra.note } : {}) });

/** A store that applies steps the way the server would: habits set (api.setHabit), not flipped. */
function fakeApp(start: AppState) {
  let s = start;
  const ran: Step[] = [];
  const ops: string[] = [];
  return {
    ran,
    ops,
    state: () => s,
    run: async (step: Exclude<Step, { do: 'skip' }>, opId: string) => {
      ran.push(step);
      ops.push(opId);
      if (step.do === 'toggle') {
        const others = s.checkins.filter((c) => !(c.habitId === step.habitId && c.day === step.day));
        s = { ...s, checkins: step.done ? [...others, { habitId: step.habitId, day: step.day }] : others };
      } else if (step.do === 'txn') {
        s = { ...s, txns: [...s.txns, { id: `t${s.txns.length}`, ...step.body, amount: -step.body.amount } as unknown as AppState['txns'][number]] };
      }
    },
  };
}

beforeEach(() => mem.clear());

describe('reading the queue', () => {
  it('keeps well-formed actions, from a JSON string or an array', () => {
    const raw = JSON.stringify([
      habit('a', 'h1', true),
      expense('b', 12.345, { cat: 'Food', note: 'Coffee' }),
      { id: 'c', at: AT, kind: 'todo', title: '  Call mum  ' },
      { id: 'd', at: AT, kind: 'expense', amount: -5 },
      { id: 'e', at: AT, kind: 'habit', habitId: 'h1', day: 'today', done: true },
      { at: AT, kind: 'todo', title: 'no id' },
      { id: 'f', at: AT, kind: 'unknown' },
    ]);
    expect(parseActions(raw)).toEqual([
      habit('a', 'h1', true),
      { id: 'b', at: AT, kind: 'expense', amount: 12.35, cat: 'Food', note: 'Coffee' },
      { id: 'c', at: AT, kind: 'todo', title: 'Call mum' },
    ]);
    expect(parseActions([habit('a', 'h1', false)])).toHaveLength(1);
    expect(parseActions('not json')).toEqual([]);
    expect(parseActions(null)).toEqual([]);
  });
});

describe('planning one action', () => {
  it('ticks a habit only when it isn’t already in the state asked for', () => {
    expect(planAction(state(), habit('a', 'h1', true))).toEqual({ do: 'toggle', habitId: 'h1', day: DAY, done: true });
    const ticked = state({ checkins: [{ habitId: 'h1', day: DAY }] });
    expect(planAction(ticked, habit('a', 'h1', true))).toEqual({ do: 'skip' });
    expect(planAction(ticked, habit('a', 'h1', false))).toEqual({ do: 'toggle', habitId: 'h1', day: DAY, done: false });
    expect(planAction(state(), habit('a', 'h1', false))).toEqual({ do: 'skip' });
  });

  it('skips a habit deleted since', () => {
    expect(planAction(state(), habit('a', 'gone', true))).toEqual({ do: 'skip' });
  });

  it('files an expense under the category said, or the first expense category, at the moment it was said', () => {
    expect(planAction(state(), expense('a', 40, { cat: 'Transport', note: 'Taxi' }))).toEqual({
      do: 'txn',
      body: { name: 'Transport', cat: 'Transport', amount: 40, income: false, accId: 'a1', note: 'Taxi', ts: AT },
    });
    const plan = planAction(state({ accounts: [] }), expense('a', 40, { cat: 'Salary' }));
    expect(plan).toMatchObject({ do: 'txn', body: { cat: 'Food', accId: null, note: null } });
  });

  it('skips an expense already logged at that moment for that amount', () => {
    const s = state({ txns: [{ id: 't', amount: -40, income: false, ts: AT }] as unknown as AppState['txns'] });
    expect(planAction(s, expense('a', 40))).toEqual({ do: 'skip' });
    expect(planAction(s, expense('a', 41))).toMatchObject({ do: 'txn' });
    expect(planAction(s, expense('a', 40, { at: AT + 1 }))).toMatchObject({ do: 'txn' });
  });

  it('adds a task to the first list, or says there is none', () => {
    const todo: WidgetAction = { id: 'a', at: AT, kind: 'todo', title: 'Call mum' };
    expect(planAction(state(), todo)).toEqual({ do: 'todo', title: 'Call mum', listId: 'l1' });
    expect(planAction(state({ todoLists: [] }), todo)).toEqual({ do: 'todo', title: 'Call mum', listId: null });
  });
});

describe('applying the queue', () => {
  it('applies everything once, in order, and empties what it kept', async () => {
    const app = fakeApp(state());
    const queue = [habit('a', 'h1', true), expense('b', 25), { id: 'c', at: AT, kind: 'todo', title: 'Call mum' }];
    const changed = await applyWidgetQueue({ take: async () => JSON.stringify(queue), state: app.state, run: app.run });
    expect(changed.map((s) => s.do)).toEqual(['toggle', 'txn', 'todo']);
    expect(app.state().checkins).toHaveLength(1);
    expect(JSON.parse(mem.get('orpit_widget_pending')!)).toEqual([]);
  });

  it('never applies an id twice, even if the same queue comes back', async () => {
    const app = fakeApp(state());
    const queue = JSON.stringify([expense('b', 25)]);
    await applyWidgetQueue({ take: async () => queue, state: app.state, run: app.run });
    // The same expense again, with the state not yet showing it (as if the
    // server's answer was lost): remembered by id, so not sent.
    const fresh = fakeApp(state());
    await applyWidgetQueue({ take: async () => queue, state: fresh.state, run: fresh.run });
    expect(app.ran).toHaveLength(1);
    expect(fresh.ran).toHaveLength(0);
  });

  it('applies only where a habit ended up when it was ticked and unticked', async () => {
    const app = fakeApp(state());
    const queue = [habit('a', 'h1', true), habit('b', 'h2', true), habit('c', 'h1', false)];
    await applyWidgetQueue({ take: async () => queue, state: app.state, run: app.run });
    expect(app.ran).toEqual([{ do: 'toggle', habitId: 'h2', day: DAY, done: true }]);
    expect(app.state().checkins.map((c) => c.habitId)).toEqual(['h2']);
  });

  it('keeps what failed for next time, in order, and loses nothing taken', async () => {
    const app = fakeApp(state());
    let fail = true;
    const run = async (step: Exclude<Step, { do: 'skip' }>, opId: string) => {
      if (fail && step.do === 'txn') throw new Error('offline');
      return app.run(step, opId);
    };
    await applyWidgetQueue({ take: async () => [habit('a', 'h1', true), expense('b', 25), habit('c', 'h2', true)], state: app.state, run });
    expect(app.ran.map((s) => s.do)).toEqual(['toggle']);
    const kept = JSON.parse(mem.get('orpit_widget_pending')!);
    expect(kept.map((a: WidgetAction) => a.id)).toEqual(['b', 'c']);
    // Next launch: the App Group is empty now, and what was kept goes.
    fail = false;
    await applyWidgetQueue({ take: async () => '[]', state: app.state, run });
    expect(app.ran.map((s) => s.do)).toEqual(['toggle', 'txn', 'toggle']);
    expect(JSON.parse(mem.get('orpit_widget_pending')!)).toEqual([]);
  });

  it('drops an action the server refuses, and one that keeps failing', async () => {
    const app = fakeApp(state());
    const refused = Object.assign(new Error('Bad request'), { status: 400 });
    await applyWidgetQueue({ take: async () => [expense('a', 25), habit('b', 'h1', true)], state: app.state, run: async (s, opId) => (s.do === 'txn' ? Promise.reject(refused) : app.run(s, opId)) });
    expect(app.state().checkins).toHaveLength(1);
    expect(JSON.parse(mem.get('orpit_widget_pending')!)).toEqual([]);

    const stuck = async () => Promise.reject(Object.assign(new Error('Server error'), { status: 500 }));
    await applyWidgetQueue({ take: async () => [expense('c', 9)], state: app.state, run: stuck });
    for (let i = 1; i < MAX_TRIES; i++) await applyWidgetQueue({ take: async () => [], state: app.state, run: stuck });
    expect(JSON.parse(mem.get('orpit_widget_pending')!)).toEqual([]);
  });

  it('keeps everything, untried, while offline, signed out elsewhere or the server is down', async () => {
    const app = fakeApp(state());
    for (const e of [new Error('offline'), Object.assign(new Error('x'), { status: 401 }), Object.assign(new Error('x'), { status: 503 })]) {
      for (let i = 0; i < MAX_TRIES + 1; i++) await applyWidgetQueue({ take: async () => [expense('a', 25), expense('b', 9)], state: app.state, run: async () => Promise.reject(e) });
    }
    const kept = JSON.parse(mem.get('orpit_widget_pending')!);
    expect(kept.map((a: WidgetAction & { tries?: number }) => [a.id, a.tries ?? 0])).toEqual([['a', 0], ['b', 0]]);
    expect([400, 404, 422].map((status) => failureKind({ status }))).toEqual(['drop', 'drop', 'drop']);
    expect(failureKind({ status: 500 })).toBe('retry');
  });

  // The app killed after the server applied a step but before it noted so:
  // the next launch sends it again, under the same op id, which the server skips.
  it('sends an action under the same op id every time it’s tried', async () => {
    const queue = [expense('a', 25)];
    const first = fakeApp(state());
    const crash = async (step: Exclude<Step, { do: 'skip' }>, opId: string) => {
      await first.run(step, opId);
      throw new Error('killed before the answer');
    };
    await applyWidgetQueue({ take: async () => queue, state: first.state, run: crash });
    // Relaunched from the cache, which doesn't have the expense.
    const again = fakeApp(state());
    await applyWidgetQueue({ take: async () => queue, state: again.state, run: again.run });
    expect([...first.ops, ...again.ops]).toEqual([opIdFor({ id: 'a' }), opIdFor({ id: 'a' })]);
    expect(opIdFor({ id: 'a' })).toBe('widget-a');
  });

  it('never clears a check-in the widget asked for, whatever the phone’s copy says', async () => {
    // Ticked on the website; the phone's copy says not done; the widget ticks it too.
    const app = fakeApp(state());
    await applyWidgetQueue({ take: async () => [habit('a', 'h1', true)], state: app.state, run: app.run });
    expect(app.ran).toEqual([{ do: 'toggle', habitId: 'h1', day: DAY, done: true }]);
    expect(app.ran.every((s) => s.do !== 'toggle' || s.done)).toBe(true);
  });

  it('removes an action from the App Group only once it’s applied', async () => {
    const acked: string[] = [];
    const app = fakeApp(state());
    let fail = true;
    const run = async (step: Exclude<Step, { do: 'skip' }>, opId: string) => {
      if (fail && step.do === 'txn') throw new Error('offline');
      return app.run(step, opId);
    };
    const ack = async (ids: string[]) => void acked.push(...ids);
    const queue = [habit('a', 'h1', true), expense('b', 25)];
    await applyWidgetQueue({ take: async () => queue, ack, state: app.state, run });
    expect(acked).toEqual(['a']);
    // The App Group still has both (only 'a' was acked); 'a' is known and skipped.
    fail = false;
    await applyWidgetQueue({ take: async () => queue.filter((x) => !acked.includes(x.id)), ack, state: app.state, run });
    expect(acked).toEqual(['a', 'b']);
    expect(app.ran.map((s) => s.do)).toEqual(['toggle', 'txn']);
  });

  it('waits for the server’s state before planning a habit from the cached copy', async () => {
    const app = fakeApp(state({ checkins: [{ habitId: 'h1', day: DAY }] }));
    let fresh = false;
    await applyWidgetQueue({ take: async () => [habit('a', 'h1', true), expense('b', 5)], state: app.state, run: app.run, fresh: () => fresh });
    expect(app.ran).toEqual([]);
    expect(JSON.parse(mem.get('orpit_widget_pending')!)).toHaveLength(2);
    // The server's copy: unticked on the website since. The widget's tick goes.
    fresh = true;
    const server = fakeApp(state());
    await applyWidgetQueue({ take: async () => [], state: server.state, run: server.run, fresh: () => fresh });
    expect(server.ran.map((s) => s.do)).toEqual(['toggle', 'txn']);
  });

  it('waits for the app to have a state before applying anything', async () => {
    await applyWidgetQueue({ take: async () => [habit('a', 'h1', true)], state: () => null, run: async () => {} });
    expect(JSON.parse(mem.get('orpit_widget_pending')!)).toHaveLength(1);
  });
});
