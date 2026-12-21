// A zip file with nothing compressed ("stored"), for the data export.
//
// The export is a handful of small text files, so compression would save
// little and cost a dependency; a stored zip is a header, the bytes and a
// CRC-32 per file, then a directory at the end. Every zip tool opens it:
// Files on Android and iOS, Finder, Windows Explorer and Excel.
//
// Format: PKWARE APPNOTE.TXT, sections 4.3.7 (local header), 4.3.12 (central
// directory) and 4.3.16 (end of central directory). Names are UTF-8, flagged
// with general-purpose bit 11, so Arabic file names survive.

let table: Uint32Array | null = null;

/** CRC-32 (IEEE 802.3, the zip and PNG one) of some bytes. */
export function crc32(bytes: Uint8Array): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array | string;
}

/** The date and time in the two 16-bit MS-DOS fields zip uses (local time, 2-second steps). */
export function dosTime(d: Date): { time: number; date: number } {
  // DOS dates start in 1980; anything earlier is clamped rather than wrapped.
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Builds a stored (uncompressed) zip of the entries, in order. */
export function zipStore(entries: ZipEntry[], when: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const { time, date } = dosTime(when);
  const files = entries.map((e) => {
    const data = typeof e.data === 'string' ? enc.encode(e.data) : e.data;
    return { name: enc.encode(e.name), data, crc: crc32(data) };
  });

  const localSize = files.reduce((s, f) => s + 30 + f.name.length + f.data.length, 0);
  const centralSize = files.reduce((s, f) => s + 46 + f.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const view = new DataView(out.buffer);
  let at = 0;
  const u16 = (v: number) => {
    view.setUint16(at, v, true);
    at += 2;
  };
  const u32 = (v: number) => {
    view.setUint32(at, v >>> 0, true);
    at += 4;
  };
  const bytes = (b: Uint8Array) => {
    out.set(b, at);
    at += b.length;
  };
  // Version 2.0, UTF-8 names, stored, then time, date, CRC and both sizes:
  // the part the local header and the directory entry share.
  const common = (f: (typeof files)[number]) => {
    u16(20);
    u16(0x0800);
    u16(0);
    u16(time);
    u16(date);
    u32(f.crc);
    u32(f.data.length);
    u32(f.data.length);
    u16(f.name.length);
  };

  const offsets: number[] = [];
  for (const f of files) {
    offsets.push(at);
    u32(0x04034b50);
    common(f);
    u16(0); // extra field length
    bytes(f.name);
    bytes(f.data);
  }
  const centralAt = at;
  files.forEach((f, i) => {
    u32(0x02014b50);
    u16(20); // made by: version 2.0
    common(f);
    u16(0); // extra
    u16(0); // comment
    u16(0); // disk number
    u16(0); // internal attributes
    u32(0); // external attributes
    u32(offsets[i]);
    bytes(f.name);
  });
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(files.length);
  u16(files.length);
  u32(centralSize);
  u32(centralAt);
  u16(0); // comment length
  return out;
}

/** Bytes as base64, for the native file plugin, in slices so a large file doesn't overflow the call stack. */
export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The other way: base64 back into bytes. */
export function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Every file in a zip's directory: its name, and its bytes unless something else compressed them. */
function* zipFiles(zip: Uint8Array): Generator<{ name: string; data: Uint8Array | null }> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end-of-directory record is the last 22 bytes when there's no comment;
  // search back a little in case another tool added one.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return;
  const dec = new TextDecoder();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0 && at + 46 <= zip.length; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) return;
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const skip = nameLen + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    let data: Uint8Array | null = null;
    if (method === 0 && local + 30 <= zip.length && view.getUint32(local, true) === 0x04034b50) {
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      data = zip.subarray(start, start + size);
    }
    yield { name: dec.decode(zip.subarray(at + 46, at + 46 + nameLen)), data };
    at += 46 + skip;
  }
}

/**
 * One file out of a zip this module wrote (stored, not compressed), by name;
 * null if it isn't there or was compressed by something else. Lets Import
 * data take the export zip as it is, without unzipping it first.
 */
export function unzipStored(zip: Uint8Array, name: string): Uint8Array | null {
  for (const f of zipFiles(zip)) if (f.name === name) return f.data;
  return null;
}

/** Every stored file under a folder ("receipts/"). */
export function unzipFolder(zip: Uint8Array, folder: string): { name: string; data: Uint8Array }[] {
  const out: { name: string; data: Uint8Array }[] = [];
  for (const f of zipFiles(zip)) if (f.data && f.name.startsWith(folder)) out.push({ name: f.name, data: f.data });
  return out;
}
