import { registerPlugin } from '@capacitor/core';
import { homeCountry, toInternational } from './phones';
import { isIOS, platform } from './platform';
import type { Match } from './friends';

// The phone's contacts, for finding friends already on Orpit and inviting the
// rest (OrbitContacts: ios/App/App/Plugins/OrbitContacts.swift and
// android/.../OrbitContacts.java). Read only when someone taps to, used
// for that one look, and never kept: not on the phone and not on the server.

interface OrbitContactsPlugin {
  /** Asks the phone's own permission question the first time. */
  read(): Promise<{ denied?: boolean; region?: string; people?: { name: string; phones: string[]; emails: string[] }[] }>;
  /** The phone's settings for Orpit, for someone who said no and changed their mind. */
  settings(): Promise<void>;
}
const OrbitContacts = registerPlugin<OrbitContactsPlugin>('OrbitContacts');

export interface Person {
  name: string;
  /** In the international form; the first is the one an invite goes to. */
  phones: string[];
  emails: string[];
}

/** A browser can't read contacts; there, a friend is found by a link, a code, a number or an address. */
export const canReadContacts = (): boolean => platform() !== 'web';
export const openContactsSettings = (): void => void OrbitContacts.settings().catch(() => {});

/** Each contact once, with what they can be found by. Null when the phone said no. */
export async function readContacts(currency?: string | null): Promise<Person[] | null> {
  const r = await OrbitContacts.read();
  if (r.denied || !r.people) return null;
  const home = homeCountry(r.region, currency);
  return cleanPeople(r.people, home);
}

export function cleanPeople(list: { name: string; phones: string[]; emails: string[] }[], home: string): Person[] {
  const out: Person[] = [];
  const had = new Set<string>();
  for (const p of list) {
    const phones = [...new Set(p.phones.map((x) => toInternational(x, home)).filter((x): x is string => !!x))];
    const emails = [...new Set(p.emails.map((x) => x.trim().toLowerCase()).filter((x) => x.includes('@')))];
    const name = p.name.trim() || phones[0] || emails[0];
    // The same person saved twice (the SIM and the phone) shows once.
    const key = phones[0] ?? emails[0];
    if (!key || had.has(key)) continue;
    had.add(key);
    out.push({ name, phones, emails });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Everyone's numbers and addresses, to look up in one go. */
export const askFor = (people: Person[]): { phones: string[]; emails: string[] } => ({
  phones: [...new Set(people.flatMap((p) => p.phones))],
  emails: [...new Set(people.flatMap((p) => p.emails))],
});

/** Who of them is on Orpit, with the name they're saved under, and who isn't. */
export function sortOut(people: Person[], matches: Match[]): { on: { person: Person; match: Match }[]; off: Person[] } {
  const by = new Map(matches.map((m) => [m.via.toLowerCase(), m]));
  const on: { person: Person; match: Match }[] = [];
  const off: Person[] = [];
  for (const person of people) {
    const match = [...person.phones, ...person.emails].map((x) => by.get(x)).find(Boolean);
    if (match) on.push({ person, match });
    else if (person.phones.length) off.push(person);
  }
  return { on, off };
}

/** The phone's Messages, open on an invite to one person. They read it and send it themselves. */
export function textInvite(phone: string, text: string): void {
  window.location.href = `sms:${phone}${isIOS() ? '&' : '?'}body=${encodeURIComponent(text)}`;
}
