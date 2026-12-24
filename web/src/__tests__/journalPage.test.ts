import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const mem = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
};

const J = await import('../lib/journal');
const R = await import('../lib/reflection');
const { freshGuestState, handleGuest } = await import('../lib/guest');
const { toBackup } = await import('../lib/guestImport');
const { OfflineQueuedError, TOKEN_KEY } = await import('../lib/offline');
import type { AppState } from '../types';
import type { Entry, SaveStatus, SavedEntry } from '../lib/journal';

// The evening journal never loses a word: what's typed is on the phone before
// anything else happens, and stays there until it's safe somewhere better.

const DAY = '2026-12-18';
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).getTime();
const base = (over: Partial<AppState> = {}): AppState => ({ ...freshGuestState(at(2026, 10, 20)), ...over });
const words = (summary: string, over: Partial<Entry> = {}): Entry => ({ mood: null, summary, good: '', body: '', ...over });
const signIn = (uid: number) => mem.set(TOKEN_KEY, `x.${btoa(JSON.stringify({ uid }))}.x`);

beforeEach(() => mem.clear());

describe('the draft', () => {
  it('comes back as it was typed, for its own day', () => {
    J.keepDraft(DAY, words('Half a sen', { mood: 4 }));
    expect(J.draftOf(DAY)).toEqual(words('Half a sen', { mood: 4 }));
    expect(J.draftOf('2026-12-17')).toBeNull();
    expect(J.leftDrafts()).toEqual([{ day: DAY, entry: words('Half a sen', { mood: 4 }) }]);
  });
  it('is only ever shown to the account that typed it', () => {
    signIn(7);
    J.keepDraft(DAY, words('Private'));
    signIn(8);
    expect(J.draftOf(DAY)).toBeNull();
    expect(J.leftDrafts()).toEqual([]);
    signIn(7);
    expect(J.draftOf(DAY)?.summary).toBe('Private');
    J.forgetJournal();
    expect(J.draftOf(DAY)).toBeNull();
  });
  it('isn’t dropped for words older than the ones in it', () => {
    J.keepDraft(DAY, words('Newer'));
    J.dropDraft(DAY, words('New'));
    expect(J.draftOf(DAY)?.summary).toBe('Newer');
    J.dropDraft(DAY, words('Newer'));
    expect(J.draftOf(DAY)).toBeNull();
    expect(mem.size).toBe(0);
  });
  it('survives a store that can’t be read', () => {
    mem.set('orbit_journal_drafts', '{not json');
    expect(J.draftOf(DAY)).toBeNull();
    J.keepDraft(DAY, words('Fine'));
    expect(J.draftOf(DAY)?.summary).toBe('Fine');
  });
});

describe('saving as it’s typed', () => {
  const S = base();
  let said: SaveStatus[];
  let got: SavedEntry[];
  let answer: (e: SavedEntry) => Promise<AppState>;
  const saver = () =>
    J.entrySaver(
      DAY,
      (e) => {
        got.push(e);
        return answer(e);
      },
      (s) => said.push(s)
    );

  beforeEach(() => {
    vi.useFakeTimers();
    said = [];
    got = [];
    answer = async () => S;
  });
  afterEach(() => void vi.useRealTimers());

  it('is on the phone at once, and sent when the typing pauses', async () => {
    const s = saver();
    s.change(words('S'));
    expect(J.draftOf(DAY)?.summary).toBe('S');
    s.change(words('Sl'));
    s.change(words('Slow'));
    expect(J.draftOf(DAY)?.summary).toBe('Slow');
    expect(got).toEqual([]);
    await vi.advanceTimersByTimeAsync(J.PAUSE_MS);
    expect(got.map((e) => e.summary)).toEqual(['Slow']);
    expect(said).toEqual(['saving', 'saved']);
    // Sent, but the phone's own copy of the account hasn't heard yet.
    expect(J.draftOf(DAY)?.summary).toBe('Slow');
    s.kept();
    expect(J.draftOf(DAY)).toBeNull();
  });

  it('sends one at a time, the newest words last', async () => {
    let done: (s: AppState) => void = () => {};
    answer = () => new Promise((r) => (done = r));
    const s = saver();
    s.change(words('One'));
    await vi.advanceTimersByTimeAsync(J.PAUSE_MS);
    s.change(words('One two'));
    await vi.advanceTimersByTimeAsync(J.PAUSE_MS * 3);
    expect(got).toHaveLength(1);
    done(S);
    await vi.advanceTimersByTimeAsync(400);
    expect(got.map((e) => e.summary)).toEqual(['One', 'One two']);
  });

  it('leaving sends what was typed last, after anything on its way', async () => {
    let done: (s: AppState) => void = () => {};
    answer = () => new Promise((r) => (done = r));
    const s = saver();
    s.change(words('One'));
    s.flush();
    s.change(words('One two three'));
    const left = s.leave();
    await vi.advanceTimersByTimeAsync(5000);
    expect(got.map((e) => e.summary)).toEqual(['One']);
    done(S);
    await vi.advanceTimersByTimeAsync(0);
    expect(got.map((e) => e.summary)).toEqual(['One', 'One two three']);
    expect(J.draftOf(DAY)?.summary).toBe('One two three');
    done(S);
    await expect(left).resolves.toBe(S);
    expect(J.draftOf(DAY)).toBeNull();
    // And nothing more goes from a page that's gone.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(got).toHaveLength(2);
  });

  it('offline, the queue has it: that’s safe', async () => {
    answer = async () => {
      throw new OfflineQueuedError();
    };
    const s = saver();
    s.change(words('No signal'));
    await vi.advanceTimersByTimeAsync(J.PAUSE_MS);
    expect(said).toEqual(['saving', 'queued']);
    await expect(s.leave()).rejects.toBeInstanceOf(OfflineQueuedError);
    expect(J.draftOf(DAY)).toBeNull();
  });

  it('turned away by the server, it keeps the words and tries again', async () => {
    let fail = true;
    answer = async () => {
      if (fail) throw new Error('500');
      return S;
    };
    const s = saver();
    s.change(words('Stubborn'));
    await vi.advanceTimersByTimeAsync(J.PAUSE_MS);
    s.kept();
    expect(said).toEqual(['saving', 'error']);
    expect(J.draftOf(DAY)?.summary).toBe('Stubborn');
    fail = false;
    await vi.advanceTimersByTimeAsync(4000);
    expect(said.at(-1)).toBe('saved');
    expect(J.draftOf(DAY)).toBeNull();
    // Leaving on an error keeps them too, for the next time the app opens.
    fail = true;
    s.change(words('Stubborn still'));
    await expect(s.leave()).rejects.toThrow('500');
    expect(J.leftDrafts().map((d) => d.entry.summary)).toEqual(['Stubborn still']);
  });

  it('never sends one person’s words to another’s account', async () => {
    signIn(7);
    const s = saver();
    s.change(words('Mine'));
    signIn(8);
    await vi.advanceTimersByTimeAsync(J.PAUSE_MS * 2);
    await expect(s.leave()).rejects.toThrow();
    expect(got).toEqual([]);
  });
});

describe('a day’s entry', () => {
  it('goes into the account in its place, and out of it when emptied', () => {
    const s = base({ reflections: [{ day: '2026-12-19', summary: 'b', body: null, ts: 0 }, { day: '2026-12-17', summary: 'a', body: null, ts: 0 }] });
    const on = J.withEntry(s, DAY, words('  Two\nlines ', { mood: 5, good: 'Ran' }), 5);
    expect(on.reflections!.map((r) => r.day)).toEqual(['2026-12-19', DAY, '2026-12-17']);
    expect(on.reflections![1]).toEqual({ day: DAY, mood: 5, summary: 'Two lines', good: 'Ran', body: null, ts: 5 });
    expect(J.withEntry(on, DAY, words('  ')).reflections!.map((r) => r.day)).toEqual(['2026-12-19', '2026-12-17']);
  });
  it('a face alone is an entry, but Today still asks for the words', () => {
    const s = J.withEntry(base(), DAY, words('', { mood: 3 }));
    expect(s.reflections).toHaveLength(1);
    expect(R.reflectionDue(s, at(2026, 11, 18, 21))).toBe(DAY);
    expect(R.reflectionDue(J.withEntry(s, DAY, words('', { mood: 3, good: 'Slept' })), at(2026, 11, 18, 21))).toBeNull();
  });
  it('counts the days in a row, today not held against anyone', () => {
    const s = ['2026-12-17', '2026-12-16', '2026-12-14'].reduce((a, d) => J.withEntry(a, d, words('x')), base());
    expect(R.daysInARow(s, at(2026, 11, 18))).toBe(2);
    expect(R.daysInARow(J.withEntry(s, DAY, words('x')), at(2026, 11, 18))).toBe(3);
    expect(R.daysInARow(s, at(2026, 11, 19))).toBe(0);
  });
  it('brings back what was promised the night before', () => {
    const s = J.withEntry(base(), '2026-12-17', words('', { body: 'Bed by 11' }));
    expect(J.lastNightsWords(s, DAY)).toBe('Bed by 11');
    expect(J.lastNightsWords(s, '2026-12-19')).toBeNull();
  });
  it('can’t be written for a day to come, or before they had Orpit', () => {
    const s = base();
    const now = at(2026, 11, 18);
    expect(J.canWrite(s, DAY, now)).toBe(true);
    expect(J.canWrite(s, '2026-12-19', now)).toBe(false);
    expect(J.canWrite(s, '2026-11-19', now)).toBe(false);
  });
  it('says what the day held, and nothing it didn’t', () => {
    expect(J.dayFacts(base(), DAY)).toEqual([]);
    const s = base({ workouts: [{ id: '1', name: 'Leg day', cat: 'x', dur: 65, ts: at(2026, 11, 18, 9) } as any], steps: [{ day: DAY, count: 5848 } as any] });
    expect(J.dayFacts(s, DAY).map((f) => f.key)).toEqual(['workout', 'steps']);
    expect(J.dayFacts(s, '2026-12-17')).toEqual([]);
  });
});

describe('the guest store', () => {
  it('keeps the face and what went well, and takes them to the account', () => {
    const NOW = at(2026, 11, 18, 21);
    const db = freshGuestState(NOW);
    handleGuest(db, 'PUT', `/reflections/${DAY}`, { mood: 4, summary: null, good: 'Called Mum', body: null }, NOW);
    expect(db.reflections![0]).toMatchObject({ day: DAY, mood: 4, good: 'Called Mum', summary: null });
    expect(toBackup(db, NOW).reflections[0]).toMatchObject({ day: DAY, mood: 4, good: 'Called Mum' });
    handleGuest(db, 'PUT', `/reflections/${DAY}`, { mood: null, summary: null, good: null, body: null }, NOW);
    expect(db.reflections).toEqual([]);
  });
});
