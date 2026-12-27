import type { Board, FriendsInfo, Match, Part, SharedNote, SharedNoteFull } from './lib/friends';
import type { Page, PartnerCard, PartnerState } from './types';

// Friends, a partner and shared notes for the demo build (demo.ts, and the
// website's), made up and kept in memory: enough to use every page without a
// server. Never in the real apps.

const DAY = 86_400_000;
const now = Date.now();
const MARIAM = { id: '11', name: 'Mariam Adel', avatar: null };
const OMAR = { id: '12', name: 'Omar Khaled', avatar: null };
const SARA = { id: '13', name: 'Sara Nabil', avatar: null };
const HANA = { id: '14', name: 'Hana Samir', avatar: null };
const KARIM = { id: '15', name: 'Karim Fathy', avatar: null };
const MY_NAME = 'You';

let friends: FriendsInfo = {
  started: true,
  shows: ['habits', 'workouts', 'steps'],
  findEmail: false,
  phoneHint: null,
  code: 'K7WPM4XZ',
  emailOk: true,
  friends: [
    { ...MARIAM, since: now - 60 * DAY, partner: true },
    { ...OMAR, since: now - 40 * DAY, partner: false },
    { ...SARA, since: now - 9 * DAY, partner: false },
  ],
  asks: [{ ...HANA, ts: now - 3 * 3_600_000 }],
  asked: [],
  cheers: [{ id: OMAR.id, name: OMAR.name, ts: now - 5 * 3_600_000, fresh: true }],
};

const part = (week: (number | null)[], n: Record<string, number>, pct = Math.round((100 * week.reduce((a: number, v) => a + (v ?? 0), 0)) / Math.max(1, week.filter((v) => v != null).length))): Part => ({ pct, week, n });
const cheered = new Set<string>();
function board(days: 7 | 30): Board {
  const x = days / 7;
  const times = (n: number) => Math.round(n * x);
  return {
    days,
    rows: [
      { id: '1', me: true, score: 81, streak: 6, cheered: false, parts: {
        ...(friends.shows.includes('habits') ? { habits: part([1, 0.75, 1, 1, 0.5, 1, 0.75], { done: times(24), planned: times(28) }) } : {}),
        ...(friends.shows.includes('workouts') ? { workouts: part([1, 0, 1, 0, 0, 1, 0], { sessions: times(3), mins: times(146), goal: 4 }, 75) } : {}),
        ...(friends.shows.includes('steps') ? { steps: part([0.9, 1, 0.7, 1, 0.8, 1, 0.6], { avg: 7340, goal: 8000 }, 82) } : {}),
      } },
      { id: MARIAM.id, me: false, score: 92, streak: 14, cheered: cheered.has(MARIAM.id), parts: { habits: part([1, 1, 1, 0.8, 1, 1, 0.8], { done: times(33), planned: times(35) }, 94), workouts: part([0, 1, 0, 1, 0, 1, 1], { sessions: times(4), mins: times(212), goal: 4 }, 100), sleep: part([1, 0.9, 1, 0.8, 1, 0.9, 1], { avg: 452, reached: times(5), days: times(7) }, 82) } },
      { id: OMAR.id, me: false, score: 81, streak: 3, cheered: cheered.has(OMAR.id), parts: { workouts: part([1, 1, 0, 1, 1, 0, 1], { sessions: times(5), mins: times(301), goal: 5 }, 100), steps: part([0.5, 0.7, 0.6, 0.9, 0.4, 0.8, 0.5], { avg: 6210, goal: 10000 }, 62) } },
      { id: SARA.id, me: false, score: 57, streak: 0, cheered: cheered.has(SARA.id), parts: { habits: part([0.5, 0.5, 1, 0, 0.5, 1, 0.5], { done: times(8), planned: times(14) }, 57) } },
    ].filter((r) => r.me || friends.friends.some((f) => f.id === r.id)),
  };
}

const cards: PartnerCard[] = [
  { module: 'habits', level: 3, today: true, week: [true, true, true, true, true, true, true], streak: 14, nums: { done: 4, total: 5, week: 33 } },
  { module: 'workouts', level: 3, today: true, week: [false, true, false, true, false, true, true], streak: 0, nums: { sessions: 4, mins: 212 } },
  { module: 'sleep', level: 2, today: true, week: [true, true, true, false, true, true, true], streak: 3, nums: { avg: 452, reached: 5, nights: 6 } },
];
let partner: PartnerState = {
  recent: null,
  asks: [],
  asked: [],
  partner: {
    pshipId: '1', ...MARIAM, since: now - 22 * DAY, cards, myLevels: { habits: 3, workouts: 3, steps: 2 }, chat: { mine: true, theirs: true, open: true }, unread: 1,
    notes: [
      { id: '1', module: null, body: 'Gym tomorrow morning?', mine: true, ts: now - 1.2 * DAY },
      { id: '2', module: null, body: 'Yes! 7 am, don’t let me snooze.', mine: false, ts: now - 1.19 * DAY },
      { id: '3', module: 'workouts', body: 'Four this week, you’re on fire.', mine: true, ts: now - 0.4 * DAY },
      { id: '4', module: 'habits', body: 'You’re one reading day away from a full week.', mine: false, ts: now - 2 * 3_600_000 },
    ],
  },
};

type Full = SharedNoteFull;
const look = { typeface: 'serif', size: 'md', ink: 'ink', paper: 'white' } as const;
let notes: Full[] = [
  {
    id: '1', mine: false, ownerId: MARIAM.id, ownerName: MARIAM.name, ownerAvatar: null, day: null, title: 'Our plan for January', preview: 'Three workouts each, phones down by eleven, and a walk on Fridays.', marks: 1, ...look, paper: 'amber', ts: now - 5 * 3_600_000, fresh: true, replies: 1, people: null,
    body: 'Three workouts each, phones down by eleven, and a walk on Fridays.\n\nWhoever misses more buys breakfast.', strokes: [{ t: 'hl', c: 'amber', w: 44, p: [70, 118, 480, 120] }],
    thread: [{ id: '1', mine: true, name: MY_NAME, body: 'Deal. Breakfast is on you then.', ts: now - 4 * 3_600_000 }],
  },
  {
    id: '2', mine: true, ownerId: '1', ownerName: MY_NAME, ownerAvatar: null, day: null, title: null, preview: 'What helped me sleep this week: no coffee after three.', marks: 0, ...look, ts: now - 2 * DAY, fresh: false, replies: 0, people: [{ id: OMAR.id, name: OMAR.name, seen: true }, { id: SARA.id, name: SARA.name, seen: false }],
    body: 'What helped me sleep this week: no coffee after three.\nReading instead of scrolling. A colder room.', strokes: [], thread: [],
  },
];
const listed = (n: Full): SharedNote => {
  const { body: _b, strokes: _s, size: _z, thread, ...rest } = n;
  return { ...rest, replies: thread.length };
};
const list = () => ({ notes: [...notes].sort((a, b) => b.ts - a.ts).map(listed) });
const readers = (ids: unknown) => friends.friends.filter((f) => Array.isArray(ids) && ids.map(String).includes(f.id)).map((f) => ({ id: f.id, name: f.name, seen: false }));

let next = 100;
const drop = (id: string) => {
  friends = { ...friends, friends: friends.friends.filter((f) => f.id !== id), asks: friends.asks.filter((f) => f.id !== id), asked: friends.asked.filter((f) => f.id !== id) };
  if (partner.partner?.id === id) partner = { ...partner, partner: null };
};

/** The answer to a friends, partner or shared-notes request, or null when it isn't one. */
export function demoFriends(method: string, url: string, body: any): { status: number; json: unknown } | null {
  const ok = (json: unknown) => ({ status: 200, json });
  const no = (status: number, error: string) => ({ status, json: { error } });
  const [path, search] = url.split('?');
  const [area, a, b, c] = path.split('/').filter(Boolean);

  if (area === 'friends') {
    if (!a) return ok(friends);
    if (a === 'news') {
      return ok({ friends: friends.friends.length, asks: friends.asks.length, partnerAsks: partner.asks.length, cheers: friends.cheers.filter((x) => x.fresh).length, joined: 0, notes: notes.filter((n) => n.fresh).length, messages: partner.partner?.unread ?? 0 });
    }
    if (a === 'seen') {
      friends = { ...friends, cheers: friends.cheers.map((x) => ({ ...x, fresh: false })) };
      return ok({ ok: true });
    }
    if (a === 'me') {
      const { phone, ...rest } = body ?? {};
      friends = { ...friends, ...rest, started: true, ...(phone === undefined ? {} : { phoneHint: phone ? String(phone).slice(-3) : null }) };
      return ok(friends);
    }
    if (a === 'board') return ok(board(search === 'days=30' ? 30 : 7));
    if (a === 'blocked') return ok(b ? { ok: true } : { people: [] });
    if (a === 'code') {
      if (!b) {
        friends = { ...friends, code: friends.code === 'K7WPM4XZ' ? 'R3HNT8QD' : 'K7WPM4XZ' };
        return ok(friends);
      }
      return b === friends.code ? ok({ name: MY_NAME, avatar: null, self: true, friends: false }) : b === 'KAR2MFTY' ? ok({ ...KARIM, self: false, friends: friends.friends.some((f) => f.id === KARIM.id) }) : no(404, 'That invite doesn’t work any more. Ask them for a new one.');
    }
    if (a === 'match') {
      const via = [...(body?.phones ?? []), ...(body?.emails ?? [])].find((x: string) => /1001234567$|karim/i.test(x));
      const state: Match['state'] = friends.friends.some((f) => f.id === KARIM.id) ? 'friend' : friends.asked.some((f) => f.id === KARIM.id) ? 'asked' : 'new';
      return ok({ matches: via ? [{ via, name: KARIM.name, avatar: null, state, pass: 'demo' }] : [] });
    }
    if (a === 'ask') {
      if (!friends.asked.some((f) => f.id === KARIM.id)) friends = { ...friends, asked: [{ ...KARIM, ts: Date.now() }, ...friends.asked] };
      return ok({ ...friends, status: 'asked', name: KARIM.name });
    }
    if (b === 'accept') {
      const who = friends.asks.find((f) => f.id === a);
      if (!who) return no(404, 'That request isn’t there any more');
      friends = { ...friends, asks: friends.asks.filter((f) => f.id !== a), friends: [...friends.friends, { id: who.id, name: who.name, avatar: null, since: Date.now(), partner: false }] };
      return ok(friends);
    }
    if (b === 'cheer') {
      cheered.add(a);
      return ok({ ok: true });
    }
    drop(a);
    return ok(friends);
  }

  if (area === 'partner') {
    const p = partner.partner;
    if (!a) return ok(partner);
    if (a === 'ask') {
      const who = friends.friends.find((f) => f.id === String(body?.id));
      if (who) partner = { ...partner, asked: [{ id: who.id, name: who.name, avatar: null }] };
      return ok({ status: 'asked' });
    }
    if (a === 'unask') partner = { ...partner, asked: [] };
    if (a === 'end') {
      partner = { ...partner, partner: null };
      friends = { ...friends, friends: friends.friends.map((f) => ({ ...f, partner: false })) };
    }
    if (p && a === 'seen') partner = { ...partner, partner: { ...p, unread: 0 } };
    if (p && a === 'note') partner = { ...partner, partner: { ...p, notes: [...p.notes, { id: String(++next), module: body.module ?? null, body: String(body.body), mine: true, ts: Date.now() }] } };
    if (p && a === 'share') {
      partner = { ...partner, partner: body.module === 'chat' ? { ...p, chat: { ...p.chat, mine: !!body.on, open: !!body.on && p.chat.theirs } } : { ...p, myLevels: { ...p.myLevels, [body.module]: body.level } } };
    }
    return ok({ ok: true });
  }

  if (area === 'shared-notes') {
    const fields = (x: any): Partial<Full> => {
      const text = String(x?.body ?? '');
      return { title: x?.title || null, body: text, preview: text.slice(0, 160), strokes: x?.strokes ?? [], marks: (x?.strokes ?? []).length, typeface: x?.typeface, size: x?.size as Page['size'], ink: x?.ink, paper: x?.paper, ts: Date.now() };
    };
    if (!a) {
      if (method !== 'POST') return ok(list());
      const day: string | null = body?.day ?? null;
      const had = day ? notes.find((n) => n.mine && n.day === day) : undefined;
      const id = had?.id ?? String(++next);
      const n = { ...look, thread: [], ...had, id, mine: true, ownerId: '1', ownerName: MY_NAME, ownerAvatar: null, day, fresh: false, replies: 0, ...fields(body), people: readers(body?.people) } as Full;
      notes = [n, ...notes.filter((x) => x.id !== id)];
      return ok({ id, ...list() });
    }
    const n = notes.find((x) => x.id === a);
    if (!n) return no(404, 'That note isn’t shared with you any more');
    const put = (x: Full) => {
      notes = notes.map((y) => (y.id === a ? x : y));
      return x;
    };
    if (b === 'replies') return ok(put({ ...n, thread: c ? n.thread.filter((r) => r.id !== c) : [...n.thread, { id: String(++next), mine: true, name: MY_NAME, body: String(body.body), ts: Date.now() }] }));
    if (method === 'GET') return ok(put({ ...n, fresh: false }));
    if (method === 'PUT') {
      put({ ...n, ...('body' in (body ?? {}) ? fields(body) : {}), ...(Array.isArray(body?.people) ? { people: readers(body.people) } : {}) });
      return ok({ id: a, ...list() });
    }
    notes = notes.filter((x) => x.id !== a);
    return ok(list());
  }
  return null;
}
