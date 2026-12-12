import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The store copy in store/listing.md (Google Play) and store/ios-listing.md
// (App Store) is pasted as it is, so every field has to fit the store's limit,
// in both languages. Characters are counted as the stores count them: one per
// letter, whatever the script.

const STORE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../store');

/** Each language's fields: the bold label before a fenced block, and the block. */
function fields(file: string): { lang: string; label: string; text: string }[] {
  const md = fs.readFileSync(path.join(STORE, file), 'utf8');
  const out: { lang: string; label: string; text: string }[] = [];
  let lang = '';
  let label = '';
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h = l.match(/^## (English|Arabic)/);
    if (h) lang = h[1];
    const b = l.match(/^\*\*([^*]+)\*\*/);
    if (b) label = b[1];
    if (l.startsWith('```') && lang && label) {
      const body: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith('```'); i++) body.push(lines[i]);
      out.push({ lang, label, text: body.join('\n') });
      label = '';
    }
  }
  return out;
}

const length = (s: string) => [...s].length;

function check(file: string, limits: Record<string, number>) {
  const all = fields(file);
  for (const lang of ['English', 'Arabic'])
    for (const label of Object.keys(limits)) expect(all.find((f) => f.lang === lang && f.label === label), `${file}: ${lang} ${label}`).toBeDefined();
  const over = all.filter((f) => f.label in limits && length(f.text) > limits[f.label]).map((f) => `${f.lang} ${f.label}: ${length(f.text)} > ${limits[f.label]}`);
  expect(over).toEqual([]);
  return all;
}

describe('Google Play listing', () => {
  it('fits every field in both languages', () => {
    check('listing.md', { 'App name': 30, 'Short description': 80, 'Full description': 4000, 'Release notes': 500 });
  });
});

describe('App Store listing', () => {
  const all = check('ios-listing.md', { Name: 30, Subtitle: 30, 'Promotional text': 170, Keywords: 100, Description: 4000 });

  it('writes keywords the way Apple reads them: commas, no spaces, no repeats', () => {
    for (const f of all.filter((x) => x.label === 'Keywords')) {
      // Apple counts this field in bytes, and an Arabic letter is two of them.
      expect(Buffer.byteLength(f.text, 'utf8'), `${f.lang} keywords`).toBeLessThanOrEqual(100);
      expect(f.text).not.toMatch(/\s/);
      const words = f.text.split(',');
      expect(new Set(words).size).toBe(words.length);
    }
  });

  it('never mentions text messages: the iPhone cannot read them', () => {
    const md = fs.readFileSync(path.join(STORE, 'ios-listing.md'), 'utf8');
    const copy = all.map((f) => f.text).join('\n');
    expect(copy).not.toMatch(/\bSMS\b|text message|bank message|رسائل البنك|الرسائل النصية/i);
    expect(md).toContain('Orpit: Your Day, Tracked');
  });
});
