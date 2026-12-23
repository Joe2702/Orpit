import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ unlock: vi.fn(), available: vi.fn() }));
vi.mock('@capacitor/core', async (orig) => ({ ...(await orig<typeof import('@capacitor/core')>()), registerPlugin: () => phone }));

import { unlock, unlockToOpen } from '../lib/appLock';

beforeEach(() => {
  phone.unlock.mockReset();
});

describe('opening a locked Orpit', () => {
  it('opens when the person passes the phone’s unlock', async () => {
    phone.unlock.mockResolvedValue({ ok: true });
    expect(await unlockToOpen()).toBe(true);
  });

  it('opens when the phone no longer has a screen lock to ask for', async () => {
    phone.unlock.mockResolvedValue({ ok: false, noScreenLock: true });
    expect(await unlockToOpen()).toBe(true);
  });

  it('stays locked when the prompt is cancelled or fails', async () => {
    phone.unlock.mockResolvedValue({ ok: false, message: 'Cancelled' });
    expect(await unlockToOpen()).toBe(false);
    phone.unlock.mockResolvedValue({ ok: false, noScreenLock: false });
    expect(await unlockToOpen()).toBe(false);
  });

  it('stays locked when the phone can’t answer', async () => {
    phone.unlock.mockRejectedValue(new Error('Could not show the unlock prompt'));
    expect(await unlockToOpen()).toBe(false);
  });
});

describe('turning app lock on', () => {
  it('still needs a real unlock: a phone with no screen lock can’t', async () => {
    phone.unlock.mockResolvedValue({ ok: false, noScreenLock: true });
    expect(await unlock('Turn on app lock')).toBe(false);
  });
});
