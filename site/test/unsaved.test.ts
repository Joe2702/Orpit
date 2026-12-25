import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// A click outside a form, Esc or its × never takes typed words with it
// (web/src/lib/unsaved.ts): each form tells its dialog what it holds.

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

const forms = ['../src/forms/forms.tsx', '../src/forms/WorkoutForm.tsx', '../src/forms/sleep.tsx']
  .flatMap((f) => read(f).split(/^(?=export function )/m))
  .filter((s) => /<(Dialog|Drawer)\b/.test(s))
  .map((s) => ({ name: s.match(/^export function (\w+)/)?.[1], says: /\bunsaved=\{unsaved\}/.test(s) && /const unsaved = useUnsaved\(\[/.test(s) }));

describe('forms', () => {
  it('are all found', () => expect(forms.length).toBeGreaterThanOrEqual(16));
  it('say what would be lost', () => {
    // The journal saves what's in it however it's closed; a night is only looked at.
    expect(forms.filter((f) => !f.says).map((f) => f.name)).toEqual(['ReflectForm', 'NightView']);
  });
});

describe('the dialog and the side panel', () => {
  const kit = read('../src/ui/kit.tsx');
  it('close by a touch only through the question', () => {
    expect(kit).not.toMatch(/onMouseDown=\{onClose\}|useEsc\(true, onClose|title=\{t\('Close'\)\} onClick=\{onClose\}/);
    expect(kit.match(/useCloseByHand\(unsaved, onClose\)/g)).toHaveLength(2);
  });
});
