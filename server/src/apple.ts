import { createPublicKey, verify, type KeyObject } from 'node:crypto';

// Sign in with Apple: checking the identity token the phone hands over.
//
// The token is a JWT that Apple signs with one of the RSA keys it publishes at
// https://appleid.apple.com/auth/keys. Checking it needs nothing beyond
// node:crypto: find the key the token names (kid), check the RS256 signature,
// then the claims: issued by Apple, meant for one of our client ids (the iOS
// bundle id, or the Services ID used on the web), and not expired.
// https://developer.apple.com/documentation/signinwithapple/verifying-a-user

export const APPLE_ISSUER = 'https://appleid.apple.com';

/** Our client ids from APPLE_CLIENT_IDS (comma separated). Empty means Apple sign-in is off. */
export function appleClientIds(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.APPLE_CLIENT_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface AppleJwk {
  kty: string;
  kid: string;
  alg?: string;
  use?: string;
  n: string;
  e: string;
}

/** A token that is not a good Apple sign-in. Anything else thrown is a failure to check it. */
export class AppleTokenError extends Error {}

const fetchJwks = async (): Promise<AppleJwk[]> => {
  // Overridable so the tests can serve their own keys from this machine; only
  // under NODE_ENV=test, so a stray setting can never make production trust
  // someone else's keys.
  const url = (process.env.NODE_ENV === 'test' && process.env.APPLE_JWKS_URL) || 'https://appleid.apple.com/auth/keys';
  // Bounded: a hanging Apple would otherwise hold every sign-in waiting on it.
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`Apple keys answered ${r.status}`);
  const j = (await r.json()) as { keys?: unknown };
  return Array.isArray(j.keys) ? (j.keys as AppleJwk[]) : [];
};

/**
 * Apple's public keys, fetched once and kept. Apple rotates them rarely, so a
 * token naming a key we don't have refetches, but at most once a minute, so a
 * stream of forged tokens can't make us hammer Apple.
 */
export class AppleKeys {
  private keys = new Map<string, KeyObject>();
  private fetchedAt = 0;
  /** After a failed fetch with keys still in hand: not before this. */
  private retryAt = 0;
  private inflight: Promise<void> | null = null;
  constructor(
    private fetcher: () => Promise<AppleJwk[]> = fetchJwks,
    private ttlMs = 12 * 3600_000,
    private retryMs = 60_000
  ) {}

  private load(): Promise<void> {
    if (!this.inflight) {
      this.inflight = this.fetcher()
        .then((list) => {
          const next = new Map<string, KeyObject>();
          for (const k of list) {
            if (k && k.kty === 'RSA' && typeof k.kid === 'string' && k.n && k.e) {
              try {
                next.set(k.kid, createPublicKey({ key: { kty: 'RSA', n: k.n, e: k.e }, format: 'jwk' }));
              } catch {
                /* one malformed key doesn't throw away the others */
              }
            }
          }
          this.keys = next;
          this.fetchedAt = Date.now();
        })
        .finally(() => {
          this.inflight = null;
        });
    }
    return this.inflight;
  }

  async get(kid: string): Promise<KeyObject | null> {
    const age = Date.now() - this.fetchedAt;
    const due = !this.fetchedAt || age > this.ttlMs || (!this.keys.has(kid) && age > this.retryMs);
    if (due && Date.now() >= this.retryAt) {
      try {
        await this.load();
      } catch (e) {
        if (!this.keys.size) throw e;
        // Apple's list didn't come: keep signing in with the keys we have,
        // and try again in a minute rather than on every request.
        this.retryAt = Date.now() + this.retryMs;
      }
    }
    return this.keys.get(kid) ?? null;
  }
}

export interface AppleIdentity {
  /** Apple's stable id for this person in our team's apps. */
  sub: string;
  email: string | null;
  /** Apple vouches for the address (true for Hide My Email relays too). */
  emailVerified: boolean;
  /** A privaterelay.appleid.com address that forwards to the real one. */
  privateEmail: boolean;
}

const json = (part: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return v && typeof v === 'object' ? v : {};
  } catch {
    throw new AppleTokenError('Unreadable token');
  }
};
// Apple has sent these as booleans and as the strings "true"/"false".
const yes = (v: unknown) => v === true || v === 'true';

/** Check an identity token; resolves to who it names, or rejects. */
export async function verifyAppleToken(
  token: string,
  opts: { clientIds: string[]; keys: AppleKeys; now?: number }
): Promise<AppleIdentity> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new AppleTokenError('Not a JWT');
  const header = json(parts[0]);
  const claims = json(parts[1]);
  // RS256 only: a token that picks its own algorithm ("none", HS256) is refused.
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') throw new AppleTokenError('Unexpected algorithm');
  const key = await opts.keys.get(header.kid);
  if (!key) throw new AppleTokenError('Unknown key');
  const signed = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
  if (!signed) throw new AppleTokenError('Bad signature');

  if (claims.iss !== APPLE_ISSUER) throw new AppleTokenError('Wrong issuer');
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.some((a) => typeof a === 'string' && opts.clientIds.includes(a))) throw new AppleTokenError('Wrong audience');
  // A minute's grace either way for a phone or server clock that is off.
  const now = (opts.now ?? Date.now()) / 1000;
  if (typeof claims.exp !== 'number' || claims.exp < now - 60) throw new AppleTokenError('Expired');
  if (typeof claims.iat === 'number' && claims.iat > now + 60) throw new AppleTokenError('Issued in the future');
  const sub = typeof claims.sub === 'string' ? claims.sub.trim() : '';
  if (!sub) throw new AppleTokenError('No subject');

  const email = typeof claims.email === 'string' && claims.email.includes('@') ? claims.email.trim().toLowerCase() : null;
  return { sub, email, emailVerified: !!email && yes(claims.email_verified), privateEmail: yes(claims.is_private_email) };
}

/** The name Apple passes the app on the very first sign-in only (never in the token). */
export function appleName(body: { name?: unknown; givenName?: unknown; familyName?: unknown }): string {
  const s = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const whole = s(body.name) || [s(body.givenName), s(body.familyName)].filter(Boolean).join(' ');
  return whole.slice(0, 80);
}
