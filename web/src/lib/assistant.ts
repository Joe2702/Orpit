// The morning brief Claude writes and delivers with the person's key: whether
// it's been read on this phone, and whether this phone has set a key up.

import type { AssistantBrief } from '../types';
import { getLang, type Lang } from '../i18n';

const READ = 'orbit_assistant_read';
const SET_UP = 'orbit_assistant_on';

const get = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const put = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* without storage the brief just shows as new again */
  }
};

/** A brief that came in after the last one read here. */
export const assistantUnread = (b: AssistantBrief | null | undefined): b is AssistantBrief => !!b && b.ts > Number(get(READ) || 0);
export const markAssistantRead = (b: AssistantBrief | null | undefined) => b && put(READ, String(b.ts));

/** Remembered so the brief can say "not here yet" rather than nothing. */
export const assistantSetUp = () => get(SET_UP) === '1';
export const setAssistantSetUp = (on: boolean) => put(SET_UP, on ? '1' : null);

// The key itself is never kept anywhere (the server stores only its hash), so
// its last four characters are remembered here when it's made, to tell keys
// apart later: "Key ending 7Qx2". Stored with the key's creation time and shown
// only while the server still reports that key, so a newer key made on
// another phone (or by another account) never shows this one's ending.
const LAST4 = 'orbit_assistant_last4';
export const rememberKey = (key: string | null, createdAt?: number) =>
  put(LAST4, key && createdAt ? `${createdAt}|${key.slice(-4)}` : null);
export const keyLast4 = (createdAt?: number): string | null => {
  const [at, last4] = (get(LAST4) || '').split('|');
  return createdAt != null && last4 && Number(at) === createdAt ? last4 : null;
};

// Waiting for the first brief a new key brings: the time the key was made.
// Cleared when a brief newer than that arrives (App says so with a toast) or
// when the key is turned off.
const AWAIT = 'orbit_assistant_await';
export const awaitFirstBrief = (since: number | null) => put(AWAIT, since == null ? null : String(since));

/**
 * Whether the brief that just synced is the first one since a key was made
 * here. Only a brief newer than the key counts, so an older brief still on
 * screen from a previous key doesn't.
 */
export function firstBriefArrived(b: AssistantBrief | null | undefined, since: number | null): boolean {
  return since != null && !!b && b.ts > since;
}
export const awaitingSince = (): number | null => {
  const v = Number(get(AWAIT));
  return v > 0 ? v : null;
};

/**
 * Forget what this phone remembers about the account's key, on sign-out, so
 * the next account on the phone doesn't see its ending or its "first brief".
 */
export function forgetAssistantKey() {
  put(LAST4, null);
  put(AWAIT, null);
  put(SET_UP, null);
}

// The brief lands inside Orpit, so it is written in Orpit's language (audit
// VOI-08): an Arabic app showed English section titles under an Arabic header.
const BRIEF_LANG: Record<Lang, string> = {
  en: 'Write the brief, its title and its headings in English: my Orpit app is in English.',
  ar: 'Write the brief, its title and its headings in Arabic (Modern Standard Arabic): my Orpit app is in Arabic. Keep names of people, products and places as they are usually written.',
};

/** What to hand Claude: where to send the brief, the key, the shape, and the language. */
export function claudeSetup(key: string, base: string, lang: Lang = getLang()): string {
  return [
    'After writing the morning brief, also deliver it to my Orpit app:',
    '',
    `POST ${base}/api/assistant/brief`,
    `Header  X-Orpit-Key: ${key}`,
    'Header  Content-Type: application/json',
    'Body    {"title": "Morning brief", "sections": [{"heading": "Today\'s post", "body": "Markdown text"}, …]}',
    '',
    'One section per heading of the brief (up to 12), each body in Markdown (up to 8000 characters).',
    'The server may take up to a minute to wake: wait 90 seconds, and retry once if it fails.',
    BRIEF_LANG[lang],
  ].join('\n');
}
