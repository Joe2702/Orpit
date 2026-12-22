// The export file, both ways: "Export data" and "Import data", on the phone
// and the website. A zip with the account's JSON (server/src/backup.ts), a
// spreadsheet per area, and each receipt as a photo anyone can open.

import type { AppState } from '../types';
import { EXPORT_JSON, type FullExport } from './exportFiles';
import { fromBase64, toBase64, unzipFolder, unzipStored, type ZipEntry } from './zip';
import { t } from '../i18n';

export type Receipt = { txnId: string; data: string };
export type FullFile = FullExport & Record<string, unknown>;
type Answer = { added: number; skipped: number; failed: number; state: AppState };

const FOLDER = 'receipts/';
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic' };

/**
 * Everything, from the server: the entries, then the receipts a few at a
 * time. All or nothing: a file missing some of it looks complete.
 */
export async function fetchBackup(api: {
  exportAll: () => Promise<Record<string, unknown>>;
  exportReceipts: (after: string) => Promise<{ receipts: Receipt[]; next: string | null }>;
}): Promise<{ all: FullFile; receipts: Receipt[] }> {
  const all = (await api.exportAll()) as FullFile;
  if (!all || !Array.isArray(all.txns)) throw new Error('incomplete');
  const receipts: Receipt[] = [];
  for (let after: string | null = '0'; after; ) {
    const page: { receipts: Receipt[]; next: string | null } = await api.exportReceipts(after);
    receipts.push(...page.receipts);
    after = page.next;
  }
  return { all, receipts };
}

/** Each receipt as a photo: "receipts/2026-12-01 Groceries #123.jpg". The number is the entry it belongs to. */
export function receiptFiles(receipts: Receipt[], txns: { id: string; name: string; ts: number }[], day: (ts: number) => string): ZipEntry[] {
  const byId = new Map(txns.map((x) => [x.id, x]));
  return receipts.flatMap((r) => {
    const m = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(r.data);
    if (!m) return [];
    const ext = Object.keys(TYPES).find((k) => TYPES[k] === m[1]) || 'jpg';
    const x = byId.get(r.txnId);
    // No characters a file system refuses, on any system.
    const name = (x?.name || '').replace(/[\\/:*?"<>|#\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
    return [{ name: `${FOLDER}${[x ? day(x.ts) : '', name, `#${r.txnId}`].filter(Boolean).join(' ')}.${ext}`, data: fromBase64(m[2]) }];
  });
}

/** What's in a file someone chose: the zip as it was saved, or the JSON out of it. */
export function readBackupFile(bytes: Uint8Array): Record<string, unknown> {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const json = isZip ? unzipStored(bytes, EXPORT_JSON) : bytes;
  let data: unknown = null;
  try {
    if (json) data = JSON.parse(new TextDecoder().decode(json));
  } catch {
    /* said below */
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(t('That file couldn\'t be read'));
  const photos = isZip
    ? unzipFolder(bytes, FOLDER).flatMap((f): Receipt[] => {
        const m = /#(\d+)\.(\w+)$/.exec(f.name);
        const type = m && TYPES[m[2].toLowerCase()];
        return m && type ? [{ txnId: m[1], data: `data:${type};base64,${toBase64(f.data)}` }] : [];
      })
    : [];
  const file = data as Record<string, unknown>;
  return photos.length ? { ...file, receipts: photos } : file;
}

/** The most receipts sent at once, in characters: well inside what the server takes. */
const PER_REQUEST = 8_000_000;

/**
 * The file in the pieces it's sent in: the entries first, then the receipts
 * with just the entries they belong to, which is how the server knows where
 * each goes. Every piece is safe to send again.
 */
export function importParts(file: Record<string, unknown>, most = PER_REQUEST): Record<string, unknown>[] {
  const { receipts, ...rest } = file;
  const parts: Record<string, unknown>[] = [rest];
  const txns = new Map((Array.isArray(file.txns) ? (file.txns as { id: string }[]) : []).map((x) => [String(x?.id), x]));
  let batch: Receipt[] = [];
  let size = 0;
  const close = () => {
    if (!batch.length) return;
    parts.push({ version: file.version, accounts: file.accounts, txns: batch.map((r) => txns.get(String(r.txnId))).filter(Boolean), receipts: batch });
    batch = [];
    size = 0;
  };
  for (const r of Array.isArray(receipts) ? (receipts as Receipt[]) : []) {
    const n = String(r?.data ?? '').length;
    if (size + n > most) close();
    batch.push(r);
    size += n;
  }
  close();
  return parts;
}

/** Send a file up, piece by piece, and say what came of it as one import. */
export async function importBackup(file: Record<string, unknown>, send: (data: unknown) => Promise<Answer>): Promise<Answer> {
  const [entries, ...photos] = importParts(file);
  const out = { ...(await send(entries)) };
  for (const part of photos) {
    const r = await send(part);
    // `skipped` stays the first piece's: the later ones repeat entries it counted.
    out.added += r.added;
    out.failed += r.failed;
    out.state = r.state;
  }
  return out;
}
