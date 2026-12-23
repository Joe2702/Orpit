import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Pages go up and down, never sideways.
//
// CSS turns `overflow-y: auto` alone into scrolling both ways, so one thing a
// few points wider than the screen lets the whole page slide left and right.
// Whatever scrolls down has to say it doesn't scroll across.

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lines: { at: string; text: string }[] = [];
const walk = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name !== '__tests__' && e.name !== 'i18n') walk(p);
    } else if (/\.tsx$/.test(e.name)) {
      fs.readFileSync(p, 'utf8').split('\n').forEach((text, i) => lines.push({ at: `${path.relative(SRC, p)}:${i + 1}`, text }));
    }
  }
};
walk(SRC);

describe('nothing that scrolls down also scrolls across', () => {
  it('locks sideways wherever it scrolls up and down', () => {
    const down = lines.filter((l) => /overflowY: '(auto|scroll)'/.test(l.text));
    expect(down.length).toBeGreaterThan(1);
    expect(down.filter((l) => !/overflowX: 'hidden'/.test(l.text)).map((l) => l.at)).toEqual([]);
  });
  it('never scrolls both ways at once', () => {
    expect(lines.filter((l) => /overflow: '(auto|scroll)'/.test(l.text)).map((l) => l.at)).toEqual([]);
  });
});
