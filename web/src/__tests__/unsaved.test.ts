import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { asTyped, pageGuard } from '../lib/unsaved';

// A touch outside a sheet, a pull or Back never takes typed words with it
// (lib/unsaved): each form says what it holds, and what closes it asks first.

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

describe('what counts as typed', () => {
  it('is anything that differs from how the form opened', () => {
    expect(asTyped(['Gym', 5, null])).toBe(asTyped(['Gym', 5, null]));
    expect(asTyped(['Gym'])).not.toBe(asTyped(['Gym bag']));
    expect(asTyped([false])).not.toBe(asTyped([true]));
    expect(asTyped([[{ id: 'a', name: 'Dawn' }]])).not.toBe(asTyped([[{ id: 'a', name: 'Morning' }]]));
  });

  it('is not a space, nor nothing said another way', () => {
    expect(asTyped(['  '])).toBe(asTyped(['']));
    expect(asTyped(['Gym '])).toBe(asTyped(['Gym']));
    expect(asTyped([undefined])).toBe(asTyped([null]));
  });
});

describe('every sheet with something to type in', () => {
  const dir = fileURLToPath(new URL('../sheets/', import.meta.url));
  // Each sheet by itself: a file can hold several.
  const sheets = readdirSync(dir)
    .filter((f) => f.endsWith('.tsx'))
    .flatMap((f) => read(`../sheets/${f}`).split(/^(?=export function )/m))
    .filter((s) => s.startsWith('export function ') && /<(input|textarea)\b/.test(s))
    .map((s) => ({ name: s.match(/^export function (\w+)/)![1], says: s.includes('useUnsaved(') }));

  it('is found', () => expect(sheets.length).toBeGreaterThanOrEqual(16));

  it('says what would be lost', () => {
    // Nothing typed in the list of currencies is worth keeping: it's a search.
    // The sleep goal saves each choice as it's made.
    expect(sheets.filter((s) => !s.says).map((s) => s.name)).toEqual(['CurrencySheet', 'SleepPlanSheet']);
  });

  it('counts the amount tapped in on the money keypad, and the one on a counter', () => {
    expect(read('../TxnComposer.tsx')).toMatch(/useUnsaved\(\[amount, /);
    expect(read('../sheets/CounterSheets.tsx')).toMatch(/useUnsaved\(\[amount\]\)/);
  });
});

describe('what closes a sheet', () => {
  const app = read('../App.tsx');

  it('asks first, for a tap outside, a pull and Back', () => {
    expect(app).toMatch(/ref=\{sheetBackdrop\} onClick=\{dismissSheet\}/);
    expect(app).toMatch(/useSheetDrag\([^)]*, dismissSheet, .*stay: unsaved/);
    expect(app).toMatch(/step === 'sheet'\) dismissSheet\(\)/);
    expect(app).toMatch(/<NativeSheet on=\{!!sheet\}[^>]*stay=\{unsaved\} onTried=\{dismissSheet\}/);
  });

  it('hears from the iPhone when its own sheet was held up', () => {
    const swift = read('../../ios/App/App/Plugins/OrbitSheet.swift');
    expect(swift).toMatch(/func presentationControllerDidAttemptToDismiss/);
    expect(swift).toMatch(/notifyListeners\("tried"/);
    expect(read('../lib/nativeSheet.tsx')).toMatch(/addListener\('tried'/);
  });
});

describe('leaving a page', () => {
  const setup = () => {
    let answer: (yes: boolean) => void = () => {};
    const ask = vi.fn(() => new Promise<boolean>((r) => (answer = r)));
    const went: string[] = [];
    const page = pageGuard(ask, () => answer(false));
    return { page, ask, went, to: (s: string) => () => void went.push(s), say: async (yes: boolean) => (answer(yes), await Promise.resolve()) };
  };

  it('is at once with nothing typed', () => {
    const { page, ask, went, to } = setup();
    page.leave(to('back'));
    page.after(to('sheet'));
    expect(went).toEqual(['back', 'sheet']);
    expect(ask).not.toHaveBeenCalled();
  });

  it('waits for a yes with something typed, and what follows waits with it', async () => {
    const { page, ask, went, to, say } = setup();
    page.tell(true);
    page.leave(to('list'));
    page.after(to('task'));
    expect(went).toEqual([]);
    await say(true);
    expect(went).toEqual(['list', 'task']);
    // Gone: the next page starts with nothing to ask about.
    page.leave(to('home'));
    expect(went).toEqual(['list', 'task', 'home']);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('stays on a no, and asks again the next time', async () => {
    const { page, ask, went, to, say } = setup();
    page.tell(true);
    page.leave(to('list'));
    page.after(to('task'));
    await say(false);
    expect(went).toEqual([]);
    // A sheet over the page isn't leaving it.
    page.after(to('sheet'));
    expect(went).toEqual(['sheet']);
    page.leave(to('back'));
    expect(ask).toHaveBeenCalledTimes(2);
    await say(true);
    expect(went).toEqual(['sheet', 'back']);
  });

  it('asks one question, and goes where it was last sent', async () => {
    const { page, ask, went, to, say } = setup();
    page.tell(true);
    page.leave(to('one'));
    page.leave(to('two'));
    expect(ask).toHaveBeenCalledTimes(1);
    await say(true);
    expect(went).toEqual(['two']);
  });

  it('goes without a question once saved, and stops asking when the page goes by itself', async () => {
    const { page, ask, went, to } = setup();
    page.tell(true);
    page.tell(false);
    page.leave(to('list'));
    expect(ask).not.toHaveBeenCalled();
    page.tell(true);
    page.leave(to('back'));
    page.tell(false);
    await Promise.resolve();
    expect(went).toEqual(['list']);
  });
});

describe('a form on a page of its own', () => {
  const store = read('../store.tsx');

  it('is asked about on every way off the page', () => {
    expect(store).toMatch(/const go = useCallback\([^\n]*=> move\(/);
    expect(store).toMatch(/const jump = useCallback\([^\n]*=> move\(/);
    expect(store).toMatch(/const back = useCallback\(\s*\(\) =>\s*page\.leave\(/);
    expect(read('../App.tsx')).toMatch(/<UnsavedContext\.Provider value=\{tellPage\}>\s*<Suspense[^>]*>\s*<CurrentScreen/);
  });

  it('says what would be lost, and leaves without a question once saved or deleted', () => {
    const forms = [
      { form: read('../TxnComposer.tsx'), ways: 1 },
      { form: read('../screens/workouts/Exercises.tsx').split('export function WExerciseEdit')[1], ways: 2 },
      { form: read('../screens/workouts/Body.tsx').split('export function WBodyLog')[1], ways: 2 },
    ];
    for (const { form, ways } of forms) {
      expect(form).toMatch(/useUnsaved\(\[/);
      expect(form.match(/\n\s+saved\(\);/g)).toHaveLength(ways);
    }
  });
});
