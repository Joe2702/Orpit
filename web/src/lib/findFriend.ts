import { digitsOf, toInternational } from './phones';
import { readInvite, type Match } from './friends';
import type { friendCalls } from './friendCalls';

export type Found = { name: string; avatar: string | null; state: Match['state'] | 'self'; ask: { code: string } | { pass: string } };

/**
 * Whoever a typed code, link, number or address belongs to, or null. A number
 * or an address only finds someone who chose to be found by it.
 */
export async function findFriend(api: Pick<ReturnType<typeof friendCalls>, 'friendByCode' | 'matchContacts'>, typed: string, country: string): Promise<Found | null> {
  const code = readInvite(typed);
  if (code) {
    try {
      const p = await api.friendByCode(code);
      return { name: p.name, avatar: p.avatar, state: p.self ? 'self' : p.friends ? 'friend' : 'new', ask: { code } };
    } catch (e) {
      // Eight digits could be either a code or a number.
      if ((e as { status?: number }).status !== 404) throw e;
      if (!/^\d+$/.test(digitsOf(typed)) || /[a-z]/i.test(typed)) return null;
    }
  }
  const email = typed.trim().toLowerCase();
  const phone = email.includes('@') ? null : toInternational(typed, country);
  if (!phone && !/^\S+@\S+\.\S+$/.test(email)) return null;
  const m = (await api.matchContacts({ phones: phone ? [phone] : [], emails: phone ? [] : [email] })).matches[0];
  return m ? { name: m.name, avatar: m.avatar, state: m.state, ask: { pass: m.pass } } : null;
}
