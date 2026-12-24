import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { asTyped } from '../lib/unsaved';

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
    expect(sheets.filter((s) => !s.says).map((s) => s.name)).toEqual(['CurrencySheet']);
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
