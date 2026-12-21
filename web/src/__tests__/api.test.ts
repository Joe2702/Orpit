import { describe, it, expect, beforeEach, vi } from 'vitest';

// A minimal localStorage so the modules under test run unmodified in node.
const mem: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => void (mem[k] = v),
  removeItem: (k: string) => void delete mem[k],
};

import { api, flushQueue, probeServer, whenSessionOver, ApiError } from '../api';
import { connectivity, clearQueue, flush, noteDevice, noteReachable, OfflineQueuedError, pending, queuedOps, TOKEN_KEY } from '../lib/offline';

const respond = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

beforeEach(() => {
  clearQueue();
  noteDevice(true);
  noteReachable(true);
});

describe('requests while Orpit is waking up', () => {
  it('queues a log on a 503 instead of losing it', async () => {
    // The readiness gate answers 503 while the database wakes. The request
    // never reached the handler, so the entry is as safe to defer as with no
    // signal — rolling it back with "try again" was the old behaviour.
    globalThis.fetch = respond(503, { error: 'Starting up — the database is still waking. Try again in a moment.' }) as any;
    await expect(api.addNight({} as any)).rejects.toBeInstanceOf(OfflineQueuedError);
    expect(pending()).toBe(1);
    expect(connectivity()).toBe('unreachable');
  });

  // An action from the iPhone's widgets or Siri carries its own op id, so a
  // second try after a crash is one the server recognises.
  it('sends and queues a write under the op id the caller gives', async () => {
    const f = respond(503, {});
    globalThis.fetch = f as any;
    await expect(api.addTxn({ cat: 'Food', amount: 5, income: false }, 'widget-abc')).rejects.toBeInstanceOf(OfflineQueuedError);
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ 'x-orbit-op-id': 'widget-abc' });
    expect(queuedOps().map((op) => op.id)).toEqual(['widget-abc']);
  });

  it("never shows the server's own words for a 5xx", async () => {
    globalThis.fetch = respond(503, { error: 'Starting up — the database is still waking. Try again in a moment.' }) as any;
    const err = await api.getState().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).not.toMatch(/database/i);
  });

  it("keeps the server's words for a 4xx, which are written for people", async () => {
    globalThis.fetch = respond(400, { error: 'That password is incorrect' }) as any;
    const err = await api.login('a@b.c', 'x').catch((e) => e);
    expect(err.message).toBe('That password is incorrect');
    expect(connectivity()).toBe('online');
  });

  it('replaces "Failed to fetch" with something a person would say', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as any;
    const err = await api.getState().catch((e) => e);
    expect(err.message).not.toMatch(/fetch/i);
    expect(err.message).toMatch(/reach Orpit/);
  });
});

describe('probeServer', () => {
  it('brings the app back online once the server answers — the old deadlock', async () => {
    // Before: one failed request marked the app offline, and the retry timer
    // only ran while online, so nothing ever cleared it.
    noteReachable(false);
    expect(connectivity()).toBe('unreachable');
    globalThis.fetch = respond(200, { ok: true, schema: true }) as any;
    expect(await probeServer()).toBe(true);
    expect(connectivity()).toBe('online');
  });

  it('stays unreachable while the database is still waking', async () => {
    globalThis.fetch = respond(200, { ok: true, schema: false }) as any;
    expect(await probeServer()).toBe(false);
    expect(connectivity()).toBe('unreachable');
  });

  it('asks the endpoint that never touches the database', async () => {
    const f = respond(200, { ok: true, schema: true });
    globalThis.fetch = f as any;
    await probeServer();
    const url = String((f.mock.calls[0] as unknown[])[0]);
    expect(url).toMatch(/\/api\/health$/);
  });
});

/** A sign-in for account `uid`, shaped like the server's (only the middle is read here). */
const tokenFor = (uid: number, n = 1) => `h.${btoa(JSON.stringify({ uid, ver: 0, n }))}.sig`;
const waitingOnDisk = () => JSON.parse(mem.orbit_offline_queue || '[]') as { id: string; path: string; sending?: string; who?: string }[];

describe('an entry is written down before it is sent', () => {
  it('is on the phone while the server thinks about it, and gone once it answers', async () => {
    let answer: (r: Response) => void = () => {};
    globalThis.fetch = vi.fn(() => new Promise<Response>((r) => (answer = r))) as any;
    const saving = api.addNight({} as any);
    // Closing the app now would leave this behind for the next opening to send.
    expect(waitingOnDisk().map((o) => o.path)).toEqual(['/nights']);
    // But it isn't "waiting to sync": it's on its way.
    expect(pending()).toBe(0);
    answer(new Response('{"ok":1}', { status: 200 }));
    await saving;
    expect(waitingOnDisk()).toEqual([]);
  });

  it('is sent by the next run of the app when this one was closed first', async () => {
    mem.orbit_offline_queue = JSON.stringify([{ id: 'left', path: '/nights', method: 'POST', body: '{}', at: Date.now(), sending: 'an earlier run' }]);
    expect(pending()).toBe(1);
    const f = respond(200, { profile: {} });
    globalThis.fetch = f as any;
    expect((await flushQueue()).synced).toBe(1);
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ 'x-orbit-op-id': 'left' });
    expect(waitingOnDisk()).toEqual([]);
  });

  it('is not sent twice at once by a sync that runs meanwhile', async () => {
    let answer: (r: Response) => void = () => {};
    globalThis.fetch = vi.fn(() => new Promise<Response>((r) => (answer = r))) as any;
    const saving = api.addNight({} as any);
    const send = vi.fn(async () => ({}) as any);
    await flush(send);
    expect(send).not.toHaveBeenCalled();
    answer(new Response('{}', { status: 200 }));
    await saving;
  });

  it('is dropped, and the person told, when the server says no', async () => {
    globalThis.fetch = respond(400, { error: 'Unknown category' }) as any;
    await expect(api.addNight({} as any)).rejects.toBeInstanceOf(ApiError);
    expect(waitingOnDisk()).toEqual([]);
  });

  it('waits when the answer is cut off, or never comes', async () => {
    globalThis.fetch = vi.fn(async () => new Response('{"txns":[', { status: 200 })) as any;
    await expect(api.addNight({} as any)).rejects.toBeInstanceOf(OfflineQueuedError);
    expect(pending()).toBe(1);

    clearQueue();
    vi.useFakeTimers();
    try {
      globalThis.fetch = vi.fn((_u: string, o: RequestInit) => new Promise((_r, no) => o.signal!.addEventListener('abort', () => no(new Error('aborted'))))) as any;
      const saving = api.addNight({} as any).catch((e) => e);
      await vi.advanceTimersByTimeAsync(24_000);
      expect(pending()).toBe(0);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await saving).toBeInstanceOf(OfflineQueuedError);
      expect(pending()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when the phone is full and could not keep it', async () => {
    const set = localStorage.setItem;
    localStorage.setItem = (k: string, v: string) => {
      if (k === 'orbit_offline_queue' && v !== '[]') throw new Error('QuotaExceededError');
      set.call(localStorage, k, v);
    };
    try {
      globalThis.fetch = vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }) as any;
      const e = await api.addNight({} as any).catch((x) => x);
      expect(e).not.toBeInstanceOf(OfflineQueuedError);
      expect(e.message).toMatch(/reach Orpit|No connection/);
    } finally {
      localStorage.setItem = set;
    }
  });
});

describe('when a sign-in runs out', () => {
  let over = 0;
  beforeEach(() => {
    over = 0;
    whenSessionOver(() => {
      over++;
      delete mem[TOKEN_KEY]; // what the store does
    });
    mem.orbit_offline_queue = '[]';
    mem[TOKEN_KEY] = tokenFor(7);
  });
  const offline = async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as any;
    await api.addNight({} as any).catch(() => {});
  };

  it('keeps what was waiting for the same person, and never gives it to someone else', async () => {
    await offline();
    await offline();
    expect(pending()).toBe(2);
    globalThis.fetch = respond(401, { error: 'Invalid token' }) as any;
    const r = await flushQueue();
    expect(r).toMatchObject({ synced: 0, failed: 0 });
    expect(over).toBe(1);
    expect(waitingOnDisk()).toHaveLength(2);

    mem[TOKEN_KEY] = tokenFor(8); // someone else, on the same phone
    expect(pending()).toBe(0);
    const f = respond(200, { profile: {} });
    globalThis.fetch = f as any;
    expect((await flushQueue()).synced).toBe(0);
    clearQueue(); // and they sign out
    expect(waitingOnDisk()).toHaveLength(2);

    mem[TOKEN_KEY] = tokenFor(7, 2);
    expect(pending()).toBe(2);
    expect((await flushQueue()).synced).toBe(2);
    expect(waitingOnDisk()).toEqual([]);
  });

  it('keeps the entry that found out', async () => {
    globalThis.fetch = respond(401, { error: 'Session ended on this device' }) as any;
    await expect(api.addNight({} as any)).rejects.toMatchObject({ status: 401 });
    expect(over).toBe(1);
    mem[TOKEN_KEY] = tokenFor(7, 2);
    expect(pending()).toBe(1);
  });

  it('is not what a wrong password means', async () => {
    globalThis.fetch = respond(401, { error: 'Current password is incorrect' }) as any;
    await expect(api.changePassword('x', 'long-enough')).rejects.toMatchObject({ status: 401 });
    expect(over).toBe(0);
    expect(mem[TOKEN_KEY]).toBe(tokenFor(7));
  });

  it('takes a renewed one, unless they signed out or changed it meanwhile', async () => {
    const fresh = tokenFor(7, 3);
    const answer = () => new Response('{}', { status: 200, headers: { 'X-Orpit-Token': fresh } });
    globalThis.fetch = vi.fn(async () => answer()) as any;
    await api.getState();
    expect(mem[TOKEN_KEY]).toBe(fresh);

    mem[TOKEN_KEY] = tokenFor(7);
    globalThis.fetch = vi.fn(async () => {
      delete mem[TOKEN_KEY];
      return answer();
    }) as any;
    await api.getState();
    expect(mem[TOKEN_KEY]).toBeUndefined();
  });
});
