// Times of day for habits ("Wake up from 05:00, Morning from 08:00…").
//
// A person's day is split into sections, each from its start time until the
// next one starts (the last until midnight); each habit can belong to one, or
// to none ("All day"). The app works out what's due when and whether a habit's
// time has passed (web/src/lib/sections.ts); the server only keeps the list
// tidy and the ids safe.

export interface DaySection {
  id: string;
  name: string;
  start: string;
}

const ID = /^[a-z0-9-]{1,24}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_SECTIONS = 8;

/** A habit's section id, or null for All day; undefined when it isn't one. */
export function cleanSlot(v: unknown): string | null | undefined {
  if (v === null || v === '') return null;
  return typeof v === 'string' && ID.test(v) ? v : undefined;
}

/**
 * The sections a person sent, cleaned: valid ids, names and HH:MM starts, no
 * two with the same id or start, at most eight, earliest first. Null when the
 * list isn't usable at all, so a bad request changes nothing.
 */
export function cleanSections(v: unknown): DaySection[] | null {
  if (!Array.isArray(v) || v.length > MAX_SECTIONS) return null;
  const out: DaySection[] = [];
  for (const x of v) {
    if (!x || typeof x !== 'object') return null;
    const id = (x as { id?: unknown }).id;
    const start = (x as { start?: unknown }).start;
    const name = String((x as { name?: unknown }).name ?? '').trim().slice(0, 40);
    if (typeof id !== 'string' || !ID.test(id) || typeof start !== 'string' || !HM.test(start) || !name) return null;
    if (out.some((s) => s.id === id || s.start === start)) return null;
    out.push({ id, name, start });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** The stored list back as sections, or null for "not set up". */
export function readSections(raw: unknown): DaySection[] | null {
  if (raw == null) return null;
  try {
    return cleanSections(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    return null;
  }
}
