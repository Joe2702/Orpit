import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, dosTime, toBase64, unzipStored, zipStore } from '../lib/zip';

// The export's zip writer: a stored zip any unzip tool opens, with the right
// checksums, UTF-8 names, and the bytes it was given.

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { ignoreBOM: true });

describe('crc32', () => {
  it('matches the standard check values', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(enc.encode('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });
});

describe('dosTime', () => {
  it('packs local date and time in two-second steps', () => {
    const d = dosTime(new Date(2026, 11, 4, 14, 5, 33));
    expect(d.date).toBe(((2026 - 1980) << 9) | (12 << 5) | 4);
    expect(d.time).toBe((14 << 11) | (5 << 5) | 16);
  });
  it('clamps dates before 1980', () => {
    expect(dosTime(new Date(1970, 0, 1)).date >> 9).toBe(0);
  });
});

describe('zipStore', () => {
  const files = [
    { name: 'orpit-data.json', data: '{"a":1}' },
    { name: 'العادات.csv', data: '﻿يوم,عادة\r\n' },
    { name: 'empty.csv', data: new Uint8Array() },
  ];
  const zip = zipStore(files, new Date(2026, 11, 4, 9, 0, 0));
  const view = new DataView(zip.buffer);

  it('lays out headers, directory and end record', () => {
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true) & 0x0800).toBe(0x0800); // UTF-8 names
    expect(view.getUint16(8, true)).toBe(0); // stored
    expect(view.getUint32(14, true)).toBe(crc32(enc.encode('{"a":1}')));
    const end = zip.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(3);
    expect(view.getUint32(view.getUint32(end + 16, true), true)).toBe(0x02014b50);
  });

  it('gives back every file it stored', () => {
    for (const f of files) {
      const got = unzipStored(zip, f.name);
      expect(got).not.toBeNull();
      expect(typeof f.data === 'string' ? dec.decode(got!) : got!.length).toEqual(typeof f.data === 'string' ? f.data : 0);
    }
    expect(unzipStored(zip, 'missing.csv')).toBeNull();
    expect(unzipStored(enc.encode('not a zip at all, just some text here'), 'orpit-data.json')).toBeNull();
  });

  it('opens with the system unzip, checksums and all', () => {
    let ok = true;
    try {
      execFileSync('unzip', ['-v'], { stdio: 'ignore' });
    } catch {
      ok = false;
    }
    if (!ok) return; // no unzip on this machine: the checks above still ran
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orpit-zip-'));
    const file = path.join(dir, 'Orpit export 2026-12-04.zip');
    fs.writeFileSync(file, zip);
    const out = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
    expect(out).toMatch(/No errors detected/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('toBase64', () => {
  it('encodes bytes, including ones past a slice boundary', () => {
    expect(toBase64(enc.encode('Orpit'))).toBe('T3JwaXQ=');
    const big = new Uint8Array(0x8000 * 2 + 5).map((_, i) => i % 251);
    expect(Buffer.from(toBase64(big), 'base64').equals(Buffer.from(big))).toBe(true);
  });
});
