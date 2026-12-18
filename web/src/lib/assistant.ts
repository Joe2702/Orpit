// The brief an assistant (Claude) delivered with a key made in an older Orpit.
// The phone app no longer offers or shows it; the website still shows the
// newest one, and this is whether it has been read there.

import type { AssistantBrief } from '../types';

const READ = 'orbit_assistant_read';

const get = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const put = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* without storage the brief just shows as new again */
  }
};

/** A brief that came in after the last one read here. */
export const assistantUnread = (b: AssistantBrief | null | undefined): b is AssistantBrief => !!b && b.ts > Number(get(READ) || 0);
export const markAssistantRead = (b: AssistantBrief | null | undefined) => b && put(READ, String(b.ts));
