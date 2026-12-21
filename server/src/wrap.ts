import type { Response } from 'express';
import type { AuthedRequest } from './auth.js';
import { DB_ASLEEP, isDbDown } from './db.js';

/**
 * Postgres classes 22 (data exception) and 23 (integrity violation) mean the
 * request itself was malformed — a non-numeric id landing in a bigint column,
 * NaN in a numeric one, a foreign key that doesn't exist. Those are the
 * client's fault and will fail identically every time.
 *
 * Reporting them as 500 was quietly serious: the offline queue treats 5xx as
 * "the server is having a moment" and retries forever, so one bad op blocked
 * every entry behind it indefinitely. As a 400 the client drops it and the
 * queue drains.
 */
export const isClientDataError = (e: unknown): boolean =>
  typeof (e as { code?: string })?.code === 'string' && /^(22|23)/.test((e as { code: string }).code);

/** Turn a handler's failure into the answer the apps know what to do with. */
export function answerError(e: unknown, res: Response, tag = ''): void {
  if (isDbDown(e)) {
    // Expected now and then, so one line rather than a stack trace per request.
    console.error(tag || '[db]', 'database out of reach:', e instanceof Error ? e.message : e);
    if (!res.headersSent) res.status(503).json({ error: DB_ASLEEP });
    return;
  }
  console.error(...(tag ? [tag, e] : [e]));
  if (res.headersSent) return;
  if (isClientDataError(e)) res.status(400).json({ error: 'That entry could not be saved' });
  else res.status(500).json({ error: 'Server error' });
}

/** An async handler whose failures are answered, under a tag for the log. */
export const wrapper =
  (tag = '') =>
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) =>
  (req: AuthedRequest, res: Response) =>
    fn(req, res).catch((e) => answerError(e, res, tag));
