import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { one } from './db.js';

const SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

// The fallback is in this public repository, so on a real server anyone could
// sign a login with it. Say so loudly in the logs if it's ever in use there.
if (!process.env.JWT_SECRET && (process.env.RENDER || process.env.NODE_ENV === 'production'))
  console.error('[security] JWT_SECRET is not set: sign-ins use a public default. Set JWT_SECRET in the host’s environment.');

export interface AuthedRequest extends Request {
  userId?: number;
}

/**
 * `ver` is the account's token version. "Sign out other devices" bumps it,
 * which makes every previously issued token stop validating.
 */
export function signToken(userId: number, ver = 0): string {
  return jwt.sign({ uid: userId, ver }, SECRET, { expiresIn: '30d' });
}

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
  let payload: { uid: number; ver?: number };
  try {
    payload = jwt.verify(token, SECRET) as { uid: number; ver?: number };
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
  try {
    // Reject tokens issued before the last "sign out everywhere else".
    const row = await one<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [payload.uid]);
    if (!row) return res.status(401).json({ error: 'Invalid token' });
    if ((row.token_version ?? 0) !== (payload.ver ?? 0)) {
      return res.status(401).json({ error: 'Session ended on this device' });
    }
  } catch {
    // Database hiccup shouldn't log everyone out — fall through on the token alone.
  }
  req.userId = payload.uid;
  next();
}
