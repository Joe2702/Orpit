import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cornersOf, dragsItself, fillOf, partsOf } from '../lib/nativeSheet';

// Sheets in the phone's own (lib/nativeSheet, OrbitSheet.swift). What the page
// tells the phone about a theme, and which touches the sheet must leave alone.

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');

describe('what a theme asks of the phone', () => {
  it('reads colours the way browsers write them', () => {
    expect(partsOf('rgb(1, 2, 3)')).toEqual([1, 2, 3, 1]);
    expect(partsOf('rgba(8, 13, 9, 0.95)')).toEqual([8, 13, 9, 0.95]);
    expect(partsOf('rgb(8 13 9 / 0.5)')).toEqual([8, 13, 9, 0.5]);
    expect(partsOf('transparent')).toBeNull();
    expect(partsOf('')).toBeNull();
  });

  it('is glass where the theme is glass, and solid where its panels are', () => {
    expect(fillOf('rgba(255, 255, 255, 0.7)')).toBe('');
    expect(fillOf('rgba(28, 28, 34, 0.74)')).toBe('');
    expect(fillOf('rgba(8, 13, 9, 0.95)')).toBe('#080d09f2');
    expect(fillOf('rgb(255, 0, 16)')).toBe('#ff0010ff');
    expect(fillOf('nonsense')).toBe('');
  });

  it("keeps the phone's corners unless the theme's are squarer", () => {
    expect(cornersOf(1)).toBeUndefined();
    expect(cornersOf(1.7)).toBeUndefined();
    expect(cornersOf(NaN)).toBeUndefined();
    expect(cornersOf(0)).toBe(0);
    expect(cornersOf(0.6)).toBe(20);
  });

  it("draws the page's sheet with the same corner", () => {
    expect(read('../theme.css')).toMatch(/--r-sheet: 34px;/);
    expect(cornersOf(0.5)).toBe(17);
  });
});

describe('what a touch lands on', () => {
  const el = (tagName: string, more: object = {}, parentElement: unknown = null, touchAction = 'auto') =>
    ({ nodeType: 1, tagName, dataset: {}, parentElement, ownerDocument: { defaultView: { getComputedStyle: () => ({ touchAction }) } }, ...more }) as unknown as Element;

  it('lets the sheet be pulled from ordinary content', () => {
    expect(dragsItself(el('P', {}, el('DIV')))).toBe(false);
    expect(dragsItself(el('INPUT', { type: 'text' }))).toBe(false);
    expect(dragsItself(null)).toBe(false);
  });

  it('holds it still for sliders, dials and swiped rows, from anywhere inside them', () => {
    expect(dragsItself(el('INPUT', { type: 'range' }))).toBe(true);
    expect(dragsItself(el('circle', {}, el('svg', {}, null, 'none')))).toBe(true);
    expect(dragsItself(el('SPAN', {}, el('DIV', { dataset: { ownSwipe: '' } })))).toBe(true);
  });
});

it('is part of the iPhone app', () => {
  expect(read('../../ios/App/App.xcodeproj/project.pbxproj').match(/OrbitSheet\.swift/g)?.length).toBeGreaterThanOrEqual(4);
  expect(read('../../ios/App/App/OrpitViewController.swift')).toMatch(/OrbitSheetPlugin\(\)/);
});
