import { describe, it, expect, vi } from 'vitest';

// The phone's own menu for an item held (lib/hold.ts): lifted off the page
// while its menu is up, and always put back, however quickly the next one is held.

vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({}), Capacitor: { getPlatform: () => 'ios' } }));
vi.mock('../lib/nativeBar', () => ({ onScreen: (r: unknown) => r }));
import { answer, arm, type HoldItem } from '../lib/hold';

const row = () => {
  const has = new Set<string>();
  const el = { setAttribute: (k: string) => void has.add(k), removeAttribute: (k: string) => void has.delete(k) } as unknown as HTMLElement;
  return { el, gone: () => has.has('data-lifted') };
};
const items = (run = () => {}): HoldItem[] => [{ label: 'Edit', icon: 'edit', run }];

describe('An item held for its menu', () => {
  it('is off the page while the menu is up, and back after', () => {
    const a = row();
    const id = arm(a.el, items());
    expect(a.gone()).toBe(false);
    answer(id, 'open');
    expect(a.gone()).toBe(true);
    answer(id, 'end');
    expect(a.gone()).toBe(false);
  });

  it('comes back when the next one is held before it has settled', () => {
    const [a, b] = [row(), row()];
    const first = arm(a.el, items());
    answer(first, 'open');
    const second = arm(b.el, items());
    answer(first, 'end');
    expect(a.gone()).toBe(false);
    answer(second, 'open');
    expect([a.gone(), b.gone()]).toEqual([false, true]);
    answer(second, 'end');
    expect(b.gone()).toBe(false);
  });

  it('comes back when its menu goes after the next one’s has opened', () => {
    const [a, b] = [row(), row()];
    const first = arm(a.el, items());
    answer(first, 'open');
    const second = arm(b.el, items());
    answer(second, 'open');
    answer(first, 'end');
    expect([a.gone(), b.gone()]).toEqual([false, true]);
  });

  it('can be held again straight away: seen for its picture, then lifted until its own menu goes', () => {
    const a = row();
    const first = arm(a.el, items());
    answer(first, 'open');
    const again = arm(a.el, items());
    expect(a.gone()).toBe(false);
    answer(again, 'open');
    answer(first, 'end');
    expect(a.gone()).toBe(true);
    answer(again, 'end');
    expect(a.gone()).toBe(false);
  });

  it('does what was picked, though another has been touched since', () => {
    const run = vi.fn();
    const first = arm(row().el, items(run));
    answer(first, 'open');
    arm(row().el, items());
    answer(first, 'pick', 0);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
