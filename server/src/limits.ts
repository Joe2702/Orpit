import type { NextFunction, Request, Response } from 'express';

// Simple in-memory rate limiting: enough to stop password guessing, sign-up
// spam and a flood of reports on a single instance.
//
// Two things it has to get right. The address must be one the caller can't
// choose: X-Forwarded-For starts with whatever the caller wrote, so counting by
// it let a script guess passwords without end. And many people share one
// address (a university, a mobile network), so what one address may do is set
// loosely, and the strict limits count the account being tried instead.

/** An IPv6 address as its /64: one connection holds the whole range, and could take a new address for every guess. */
function network(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const full = tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b];
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

/**
 * Where a request really came from. On Render every request passes through
 * Cloudflare, which writes the visitor's address into CF-Connecting-IP and
 * refuses a request that arrives with one of its own (checked: 403, error
 * 1000). Anywhere else there's no such promise, so the connection itself counts.
 */
export function clientIp(req: Request): string {
  const cf = req.headers['cf-connecting-ip'];
  if (process.env.RENDER && typeof cf === 'string' && cf.trim()) return network(cf.trim());
  return network(req.ip || req.socket?.remoteAddress || 'unknown');
}

const hits = new Map<string, { n: number; until: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (v.until < now) hits.delete(k);
}, 60_000).unref?.();

/** Count one use of `key`. Returns the seconds to wait when that is more than `max` in the window, else 0. */
export function take(key: string, max: number, windowMs: number, now = Date.now()): number {
  const cur = hits.get(key);
  if (!cur || cur.until < now) {
    hits.set(key, { n: 1, until: now + windowMs });
    return 0;
  }
  cur.n++;
  return cur.n > max ? Math.max(1, Math.ceil((cur.until - now) / 1000)) : 0;
}

/** Start `key` again from nothing: the right password was typed. */
export const forget = (key: string): void => void hits.delete(key);

export const tooMany = (res: Response, secs: number) => res.status(429).json({ error: `Too many attempts. Try again in ${secs}s.` });

/**
 * At most `max` requests per window. After requireAuth it counts the account,
 * so people on one network never use up each other's; before it, the address.
 * `by: 'address'` counts the address even for someone signed in (the admin
 * password, which a new account must not buy fresh guesses at).
 */
export function rateLimit(bucket: string, max: number, windowMs: number, by: 'account' | 'address' = 'account') {
  return (req: Request & { userId?: number }, res: Response, next: NextFunction) => {
    const who = by === 'account' && req.userId ? `u${req.userId}` : clientIp(req);
    const wait = take(`${bucket}:${who}`, max, windowMs);
    if (wait) return tooMany(res, wait);
    next();
  };
}
