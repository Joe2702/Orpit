import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mem: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => void (mem[k] = v),
  removeItem: (k: string) => void delete mem[k],
};

import { freshGuestState, handleGuest } from '../lib/guest';
import { BACKUP_VERSION, guestPrefs, hasEntries, importPlan, milestonesToAdd, toBackup, uploadGuest, withGuestPrefs } from '../lib/guestImport';
import type { AppState } from '../types';

// From the phone's copy into an account (lib/guestImport.ts). The file must be
// exactly what the server's export writes, since its import is what reads it;
// server/test/guestImport.test.ts sends one to a real server.

const NOW = Date.UTC(2026, 11, 11, 10);
const backupSrc = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../server/src/backup.ts'), 'utf8');

/** A phone with a bit of everything on it, made the way the app makes it. */
function busyPhone(): AppState {
  const db = freshGuestState(NOW);
  const go = (method: string, p: string, b: Record<string, unknown> = {}) => handleGuest(db, method, p, b, NOW);
  go('POST', '/habits', { name: 'Stretch', color: 'teal', target: 'Daily', days: '1111111' });
  go('POST', `/habits/${db.habits.find((h) => h.name === 'Stretch')!.id}/toggle`, { day: '2026-12-11' });
  go('POST', '/workouts', { catId: db.wCats[0].id, dur: 30, sets: [{ ex: 'Squat', reps: 5, weight: 100 }] });
  go('POST', '/nights', { hours: 7, quality: 8, bedH: 23, wakeH: 6 });
  go('POST', '/accounts', { name: 'Bank', type: 'Bank', color: 'blue', opening: 0 });
  const bank = db.accounts.find((a) => a.name === 'Bank')!.id;
  go('PATCH', `/accounts/${bank}`, { name: 'Bank', type: 'Bank', color: 'blue', opening: 0, balanceNow: 5000 });
  go('POST', '/txns', { name: 'Lunch', cat: 'Food', amount: 120, accId: db.accounts[0].id });
  go('POST', '/todo-lists', { name: 'Errands' });
  go('POST', '/todos', { listId: db.todoLists[0].id, title: 'Post office' });
  go('POST', `/todos/${db.todos[0].id}/done`, { done: true });
  go('POST', '/counters', { name: 'Coffee' });
  go('POST', `/counters/${db.counters[0].id}/log`, { amount: 2 });
  go('POST', '/milestones', { name: 'No smoking', since: '2026-01-01' });
  go('POST', '/steps', { days: [{ day: '2026-12-11', count: 4000 }] });
  return db;
}

describe('the phone’s copy as an export file', () => {
  it('has the server’s version and every list its export has', () => {
    expect(backupSrc).toContain(`BACKUP_VERSION = ${BACKUP_VERSION}`);
    const block = backupSrc.slice(backupSrc.indexOf('version: BACKUP_VERSION,'), backupSrc.indexOf('exportedAt: new Date()'));
    const serverKeys = block.replace('version: BACKUP_VERSION,', '').split(/[\s,]+/).filter(Boolean).sort();
    const ours = Object.keys(toBackup(busyPhone(), NOW)).filter((k) => k !== 'version' && k !== 'exportedAt').sort();
    expect(ours).toEqual(serverKeys);
  });

  it('writes each entry with the fields the import reads', () => {
    const f = toBackup(busyPhone(), NOW);
    expect(f.version).toBe(2);
    const stretch = f.habits.find((h) => h.name === 'Stretch')!;
    expect(stretch.createdAt).toBeTypeOf('number');
    expect(f.checkins).toContainEqual({ habitId: stretch.id, day: '2026-12-11' });
    expect(f.workouts[0]).toMatchObject({ dur: 30, sets: [{ ex: 'Squat', reps: 5, weight: 100 }], ts: NOW });
    expect(f.txns[0]).toMatchObject({ name: 'Lunch', amount: -120, income: false, adjust: false });
    // Done tasks as the export writes them: an ISO time.
    expect(f.todos[0].doneAt).toBe(new Date(NOW).toISOString());
    expect(f.countLogs[0]).toMatchObject({ amount: 2, ts: NOW });
    expect(f.steps).toEqual([{ day: '2026-12-11', count: 4000, source: null }]);
    // Every id a row points at is in the file, so nothing lands untied.
    const ids = (k: 'accounts' | 'habits' | 'counters' | 'todoLists') => new Set(f[k].map((x) => x.id));
    expect(f.txns.every((x) => !x.accId || ids('accounts').has(x.accId))).toBe(true);
    expect(f.checkins.every((c) => ids('habits').has(c.habitId))).toBe(true);
    expect(f.countLogs.every((l) => ids('counters').has(l.counterId))).toBe(true);
    expect(f.todos.every((x) => ids('todoLists').has(x.listId))).toBe(true);
  });

  it('carries a balance someone typed as the opening that gives the same figure', () => {
    const f = toBackup(busyPhone(), NOW);
    expect(f.accounts.find((a) => a.name === 'Bank')!.opening).toBe(5000);
    const s = busyPhone();
    s.accounts[0] = { ...s.accounts[0], smsBalance: 900, smsBalanceTs: NOW };
    // 900 after the 120 lunch means it opened at 1,020.
    expect(toBackup(s, NOW).accounts[0].opening).toBe(1020);
  });
});

describe('what to do when someone signs in', () => {
  const fresh = () => freshGuestState(NOW);

  it('only the starting habits, types and Cash is nothing of one’s own', () => {
    expect(hasEntries(fresh())).toBe(false);
    expect(hasEntries(busyPhone())).toBe(true);
    const renamed = fresh();
    renamed.habits[2] = { ...renamed.habits[2], name: 'Floss' };
    expect(hasEntries(renamed)).toBe(true);
    const opened = fresh();
    opened.accounts[0] = { ...opened.accounts[0], opening: 200 };
    expect(hasEntries(opened)).toBe(true);
  });

  it('an empty account takes the phone’s entries and settings without asking', () => {
    expect(importPlan(fresh(), busyPhone())).toEqual({ upload: 'quiet', prefs: true });
  });

  it('an account with its own entries is asked first, and keeps its settings', () => {
    expect(importPlan(busyPhone(), busyPhone())).toEqual({ upload: 'ask', prefs: false });
  });

  it('a phone with nothing on it adds nothing', () => {
    expect(importPlan(busyPhone(), fresh())).toEqual({ upload: 'none', prefs: false });
    expect(importPlan(fresh(), fresh())).toEqual({ upload: 'none', prefs: true });
    expect(importPlan(fresh(), null)).toEqual({ upload: 'none', prefs: false });
  });

  it('the phone’s settings never overwrite a name or photo the account has', () => {
    const phone = { ...fresh().profile, name: 'Phone', theme: 'light' as const, claimedBadges: ['a'], introDone: true, accent: 'coral', shareUsage: false };
    const account = { ...fresh().profile, name: 'Youssef', avatar: 'data:image/png;base64,x', claimedBadges: ['b'] };
    const p = guestPrefs(phone, account);
    expect(p.name).toBeUndefined();
    expect(p.avatar).toBeUndefined();
    expect(p.theme).toBe('light');
    expect(p.introDone).toBe(true);
    expect(p.accent).toBe('coral');
    expect(p.shareUsage).toBe(false);
    expect([...(p.claimedBadges || [])].sort()).toEqual(['a', 'b']);
    expect(guestPrefs(phone, { ...account, name: '' }).name).toBe('Phone');
  });

  it('“Counting since” dates go up one by one, skipping ones already there', () => {
    const phone = busyPhone();
    expect(milestonesToAdd(phone, fresh())).toHaveLength(1);
    expect(milestonesToAdd(phone, phone)).toHaveLength(0);
  });

  it('a new account shows the phone’s settings at once, intro done, without losing its own fields', () => {
    const phone = fresh();
    phone.profile = { ...phone.profile, introDone: true, theme: 'light', modules: ['habits'], layout: null };
    const account = { ...fresh(), profile: { ...fresh().profile, email: 'a@b.co', layout: 'x' } };
    const shown = withGuestPrefs(account, phone);
    expect(shown.profile.introDone).toBe(true);
    expect(shown.profile.theme).toBe('light');
    expect(shown.profile.modules).toEqual(['habits']);
    expect(shown.profile.email).toBe('a@b.co');
    // A setting the phone doesn't have leaves the account's as it is.
    expect(shown.profile.layout).toBe('x');
  });
});

describe('sending it up', () => {
  const server = () => ({
    importData: vi.fn(async (_d: unknown) => ({ added: 9, skipped: 0, failed: 0, state: freshGuestState(NOW) })),
    addMilestone: vi.fn(async () => freshGuestState(NOW)),
    updateMe: vi.fn(async () => freshGuestState(NOW)),
  });

  it('sends the settings when asked to, then the export file, then the dates', async () => {
    const api = server();
    const phone = busyPhone();
    const r = await uploadGuest(phone, freshGuestState(NOW), true, api as any);
    expect(api.importData).toHaveBeenCalledWith(expect.objectContaining({ version: 2, habits: expect.any(Array) }));
    expect(api.addMilestone).toHaveBeenCalledTimes(1);
    expect(api.updateMe).toHaveBeenCalledTimes(1);
    // Settings first, so the intro is marked done even if the import fails.
    expect(api.updateMe.mock.invocationCallOrder[0]).toBeLessThan(api.importData.mock.invocationCallOrder[0]);
    expect(r.failed).toBe(0);
  });

  it('skips dates an earlier, interrupted attempt already added', async () => {
    const api = server();
    const phone = busyPhone();
    // The import's answer is the account now, which already holds the date.
    api.importData.mockResolvedValueOnce({ added: 0, skipped: 9, failed: 0, state: { ...freshGuestState(NOW), milestones: phone.milestones } });
    await uploadGuest(phone, freshGuestState(NOW), false, api as any);
    expect(api.addMilestone).not.toHaveBeenCalled();
  });

  it('leaves the account’s settings alone when it has its own', async () => {
    const api = server();
    await uploadGuest(busyPhone(), busyPhone(), false, api as any);
    expect(api.updateMe).not.toHaveBeenCalled();
  });

  it('reports entries the server couldn’t read, so the phone keeps them', async () => {
    const api = server();
    api.importData.mockResolvedValueOnce({ added: 3, skipped: 0, failed: 2, state: freshGuestState(NOW) });
    expect((await uploadGuest(busyPhone(), freshGuestState(NOW), false, api as any)).failed).toBe(2);
  });

  it('fails as a whole when the upload does, so nothing is dropped', async () => {
    const api = server();
    api.importData.mockRejectedValueOnce(new Error('offline'));
    await expect(uploadGuest(busyPhone(), freshGuestState(NOW), true, api as any)).rejects.toThrow('offline');
    expect(api.addMilestone).not.toHaveBeenCalled();
    // The settings went first and are in: sending them again is harmless.
    expect(api.updateMe).toHaveBeenCalledTimes(1);
  });
});
