import type { PoolClient } from 'pg';
import { one, query } from './db.js';
import { dayIn } from './friendRules.js';
import type { AuthedRequest } from './auth.js';

// What friends, partners and shared notes all ask: are these two connected,
// and what day is it where someone is.

/** The two sides of a pair, smaller id first, as every table of pairs stores them. */
export const pair = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

/** Someone's id as an app sends it back, or null. */
export const idOf = (v: unknown): number | null => (/^\d{1,15}$/.test(String(v ?? '')) ? Number(v) : null);

export async function areFriends(a: number, b: number): Promise<boolean> {
  return a !== b && !!(await one('SELECT 1 FROM friendships WHERE a_id = $1 AND b_id = $2 AND accepted_at IS NOT NULL', pair(a, b)));
}

/** Whether either of them has blocked the other. */
export async function blocked(a: number, b: number): Promise<boolean> {
  return !!(await one('SELECT 1 FROM friend_blocks WHERE (user_id = $1 AND other_id = $2) OR (user_id = $2 AND other_id = $1)', [a, b]));
}

/** SQL for "the person in `col` is a friend of $1", so a row left behind by an older friendship opens nothing. */
export const FRIEND_OF_ME = (col: string) =>
  `EXISTS (SELECT 1 FROM friendships fr WHERE fr.accepted_at IS NOT NULL AND fr.a_id = LEAST($1::bigint, ${col}) AND fr.b_id = GREATEST($1::bigint, ${col}))`;

/**
 * The two of them are no longer connected: no partnership, no requests, and
 * neither can open a note the other shared. The friendship row goes too, so
 * they could connect again; a block is what stops that.
 */
export async function disconnect(c: PoolClient, uid: number, other: number): Promise<void> {
  const two = pair(uid, other);
  await c.query('UPDATE partnerships SET ended_at = now(), ended_by = $3 WHERE a_id = $1 AND b_id = $2 AND ended_at IS NULL', [...two, uid]);
  await c.query('DELETE FROM friendships WHERE a_id = $1 AND b_id = $2', two);
  await c.query('DELETE FROM partner_asks WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', two);
  await c.query('DELETE FROM friend_cheers WHERE (from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1)', two);
  await c.query(
    `DELETE FROM shared_note_people p USING shared_notes n
     WHERE n.id = p.note_id AND ((n.owner_id = $1 AND p.user_id = $2) OR (n.owner_id = $2 AND p.user_id = $1))`,
    two
  );
}

/** The day it is where the caller is, as the apps send it: only a day next to the server's own can be real. */
export function callerDay(req: AuthedRequest): string {
  const today = new Date().toISOString().slice(0, 10);
  const day = String(req.headers['x-orpit-day'] || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return today;
  return Math.abs(Date.parse(day) - Date.parse(today)) <= 86_400_000 ? day : today;
}

/** The day it is where each of them is. Someone whose time zone isn't known is taken to be where the caller is. */
export async function todays(ids: number[], fallback: string): Promise<Map<number, string>> {
  const rows = await query<{ id: string; tz: string | null }>('SELECT id::text, reminder_tz AS tz FROM users WHERE id = ANY($1::bigint[])', [ids]);
  return new Map(rows.map((r) => [Number(r.id), dayIn(r.tz) ?? fallback]));
}
