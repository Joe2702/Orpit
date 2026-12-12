import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AppState } from '../types';

// Which phone app this is decides what's offered: bank SMS only on Android,
// the App Group widgets only on iOS. isNativePlatform() is true on both, so
// these ask Capacitor.getPlatform().

const as = async (platform: string) => {
  vi.resetModules();
  const setData = vi.fn(async () => ({ ok: true }));
  const prefsSet = vi.fn(async () => {});
  vi.doMock('@capacitor/core', () => ({
    Capacitor: { isNativePlatform: () => platform !== 'web', getPlatform: () => platform },
    registerPlugin: () => ({ setData }),
  }));
  vi.doMock('@capacitor/preferences', () => ({ Preferences: { set: prefsSet } }));
  const [platformMod, sms, widget] = await Promise.all([import('../lib/platform'), import('../lib/smsSync'), import('../lib/widget')]);
  return { ...platformMod, smsSupported: sms.smsSupported, updateWidget: widget.updateWidget, setData, prefsSet };
};

const state = {
  profile: { createdAt: 0, currency: 'EGP' },
  habits: [], checkins: [], wCats: [], workouts: [], nights: [], txns: [], steps: [],
  accounts: [], fcats: [], budgets: [], goals: [], recurring: [], counters: [], countLogs: [], wTemplates: [],
  archive: { workouts: 0, nights: 0, txns: 0, countLogs: 0, checkins: 0, txnSum: 0, activeDays: 0, earliestTs: null, accSums: {} },
} as unknown as AppState;

afterEach(() => {
  vi.doUnmock('@capacitor/core');
  vi.doUnmock('@capacitor/preferences');
});

describe('the platform', () => {
  it('tells the two phone apps apart', async () => {
    expect((await as('ios')).platform()).toBe('ios');
    expect((await as('android')).isAndroid()).toBe(true);
    expect((await as('web')).platform()).toBe('web');
    expect((await as('electron')).platform()).toBe('web');
  });

  it('offers bank messages on Android only, never on an iPhone', async () => {
    expect((await as('android')).smsSupported()).toBe(true);
    expect((await as('ios')).smsSupported()).toBe(false);
    expect((await as('web')).smsSupported()).toBe(false);
  });
});

describe('the widgets’ data, by platform', () => {
  it('goes to the App Group on an iPhone', async () => {
    const m = await as('ios');
    await m.updateWidget(state);
    expect(m.setData).toHaveBeenCalledOnce();
    expect(JSON.parse((m.setData.mock.calls[0] as unknown as [{ json: string }])[0].json).v).toBe(2);
    expect(m.prefsSet).not.toHaveBeenCalled();
  });

  it('goes to the Preferences file on Android, as before', async () => {
    const m = await as('android');
    await m.updateWidget(state);
    expect(m.prefsSet).toHaveBeenCalledWith({ key: 'widget_v2', value: expect.stringContaining('"v":2') });
    expect(m.setData).not.toHaveBeenCalled();
  });

  it('writes nothing in a browser', async () => {
    const m = await as('web');
    await m.updateWidget(state);
    expect(m.setData).not.toHaveBeenCalled();
    expect(m.prefsSet).not.toHaveBeenCalled();
  });
});
