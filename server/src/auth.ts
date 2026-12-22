import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { DB_ASLEEP, one } from './db.js';

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// The fallback is in this public repository, so on a real server anyone could
// sign a login with it. Say so loudly in the logs if it's ever in use there.
if (!process.env.JWT_SECRET && (process.env.RENDER || process.env.NODE_ENV === 'production'))
  console.error('[security] JWT_SECRET is not set: sign-ins use a public default. Set JWT_SECRET in the host’s environment.');

export interface AuthedRequest extends Request {
  userId?: number;
}

/**
 * `ver` is the account's token version. "Sign out other devices", a new
 * password and a reset bump it, which makes every previously issued token stop
 * validating. Required, so a caller can't hand out a token that's already dead.
 */
export function signToken(userId: number, ver: number): string {
  return jwt.sign({ uid: userId, ver }, SECRET, { expiresIn: '90d' });
}

/** A sign-in is renewed once it's this old, so someone who uses Orpit is never signed out by the calendar. */
const RENEW_AFTER = Number(process.env.TOKEN_RENEW_AFTER_S) || 7 * 86_400;
/** The answer header a renewed sign-in travels in (allowed through CORS in index.ts). */
export const RENEWED = 'X-Orpit-Token';

/**
 * A short-lived signed note that makes a round trip through another site (an
 * OAuth `state`). Signed with a key of its own, so a note can never pass as a
 * sign-in token, and stamped with what it's for.
 */
export function signNote(data: Record<string, unknown>, purpose: string, ttl = '20m'): string {
  return jwt.sign({ ...data, p: purpose }, `${SECRET}:note`, { expiresIn: ttl } as jwt.SignOptions);
}

export function readNote<T>(token: string, purpose: string): T | null {
  try {
    const v = jwt.verify(token, `${SECRET}:note`) as Record<string, unknown>;
    return v?.p === purpose ? (v as T) : null;
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  let payload: { uid: number; ver?: number; iat?: number };
  try {
    payload = jwt.verify(token, SECRET) as { uid: number; ver?: number; iat?: number };
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
  let ver: number;
  try {
    // Reject tokens issued before the last "sign out everywhere else".
    const row = await one<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [payload.uid]);
    if (!row) return res.status(401).json({ error: 'Invalid token' });
    ver = row.token_version ?? 0;
    if (ver !== (payload.ver ?? 0)) return res.status(401).json({ error: 'Session ended on this device' });
  } catch (e) {
    // A database out of reach must not sign anyone out, and nothing behind this
    // could answer without it either: say so now rather than wait for it twice.
    console.error('[auth]', e instanceof Error ? e.message : e);
    return res.status(503).json({ error: DB_ASLEEP });
  }
  if (payload.iat && Date.now() / 1000 - payload.iat > RENEW_AFTER) res.setHeader(RENEWED, signToken(payload.uid, ver));
  req.userId = payload.uid;
  next();
}
