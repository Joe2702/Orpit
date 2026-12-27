import { describe, expect, it, vi } from 'vitest';
import { FIRST_SHOWS, cardFigures, goalLine, inviteLink, inviteText, newsCount, noteFrom, noteTitle, partLine, ranked, readInvite, showCode, weekDays, type BoardRow, type Match, type Part, type SharedNote } from '../lib/friends';
import { digitsOf, toInternational } from '../lib/phones';
import { askFor, cleanPeople, sortOut } from '../lib/contacts';
import { findFriend } from '../lib/findFriend';
import { parseTarget } from '../lib/shortcuts';
import { deepStack, homeTab } from '../lib/nav';

describe('a phone number, however it was saved', () => {
  it('comes out the same from every way of writing one Egyptian number', () => {
    for (const s of ['0100 123 4567', '+20 100 123 4567', '0020 100-123-4567', '201001234567', '100 123 4567', '(0100) 1234567', '٠١٠٠ ١٢٣ ٤٥٦٧'])
      expect(toInternational(s, 'EG'), s).toBe('+201001234567');
  });

  it('knows each country’s way of dialling at home', () => {
    expect(toInternational('07700 900123', 'GB')).toBe('+447700900123');
    expect(toInternational('(415) 555-2671', 'US')).toBe('+14155552671');
    expect(toInternational('1 415 555 2671', 'US')).toBe('+14155552671');
    expect(toInternational('011 20 100 123 4567', 'US')).toBe('+201001234567');
    expect(toInternational('8 912 345-67-89', 'RU')).toBe('+79123456789');
    expect(toInternational('050 123 4567', 'AE')).toBe('+971501234567');
    // Italy keeps its first 0.
    expect(toInternational('06 1234 5678', 'IT')).toBe('+390612345678');
  });

  it('keeps a number’s own country, whoever saved it', () => {
    expect(toInternational('+44 7700 900123', 'EG')).toBe('+447700900123');
  });

  it('leaves out what isn’t a whole number', () => {
    for (const s of ['', '19777', '*100#', 'Mum', '+', '+12', '+0000000000']) expect(toInternational(s, 'EG'), s).toBe(null);
    expect(toInternational('01001234567', '??')).toBe(null);
  });

  it('drops an extension', () => {
    expect(toInternational('02 2345 6789 ext 12', 'EG')).toBe(toInternational('02 2345 6789', 'EG'));
    expect(digitsOf('+۲۰ ۱۰۰')).toBe('+20100');
  });
});

describe('an invite', () => {
  it('is read out of a code, a link or a whole message', () => {
    for (const s of ['ABCD2345', 'abcd-2345', ' ABCD 2345 ', 'https://orpitapp.com/add/ABCD2345', 'orbit://add/abcd-2345', inviteText('ABCD2345')]) expect(readInvite(s), s).toBe('ABCD2345');
  });

  it('is not made out of something else', () => {
    // 0, 1, I and O are never in a code: they look alike.
    for (const s of ['', null, undefined, 'ABCD234', 'ABCD23456', 'ABCD0123', 'ABCDIOIO', 'sara@example.com', 'https://orpitapp.com/add/']) expect(readInvite(s), String(s)).toBe(null);
  });

  it('is shown in two halves and shared as a link that reads back', () => {
    expect(showCode('ABCD2345')).toBe('ABCD-2345');
    expect(readInvite(showCode('ABCD2345'))).toBe('ABCD2345');
    expect(readInvite(inviteLink('ABCD2345'))).toBe('ABCD2345');
  });

  it('opens the app on the person who sent it', () => {
    expect(parseTarget('orbit://add/ABCD2345')).toEqual({ kind: 'invite', code: 'ABCD2345' });
    expect(parseTarget('orbit://add/nope')).toBe(null);
  });
});

describe('contacts', () => {
  const people = cleanPeople(
    [
      { name: 'Sara', phones: ['0100 123 4567', '+201001234567'], emails: [' Sara@Example.com '] },
      { name: 'Sara (SIM)', phones: ['01001234567'], emails: [] },
      { name: '', phones: ['0122 000 0000'], emails: [] },
      { name: 'Omar', phones: [], emails: ['omar@example.com'] },
      { name: 'Bank', phones: ['19777'], emails: [] },
    ],
    'EG'
  );

  it('count each person once, and leave out who can’t be reached', () => {
    expect(people.map((p) => p.name)).toEqual(expect.arrayContaining(['Sara', 'Omar', '+201220000000']));
    expect(people).toHaveLength(3);
    expect(people.find((p) => p.name === 'Sara')).toEqual({ name: 'Sara', phones: ['+201001234567'], emails: ['sara@example.com'] });
  });

  it('are looked up by numbers and addresses only, never names', () => {
    expect(askFor(people)).toEqual({ phones: expect.arrayContaining(['+201001234567', '+201220000000']), emails: expect.arrayContaining(['sara@example.com', 'omar@example.com']) });
    expect(JSON.stringify(askFor(people))).not.toContain('Sara');
  });

  it('are split into who’s on Orpit and who could be invited', () => {
    const m = { via: 'Omar@example.com', name: 'Omar K', avatar: null, state: 'new', pass: 'p' } as Match;
    const { on, off } = sortOut(people, [m]);
    expect(on.map((x) => [x.person.name, x.match.name])).toEqual([['Omar', 'Omar K']]);
    expect(off.map((p) => p.name).sort()).toEqual(['+201220000000', 'Sara']);
  });
});

describe('looking for someone by what was typed', () => {
  const notFound = Object.assign(new Error('x'), { status: 404 });
  const make = (code: any, match: any) => ({ friendByCode: vi.fn(code), matchContacts: vi.fn(match) }) as any;

  it('asks by code when it is one', async () => {
    const api = make(async () => ({ name: 'Sara', avatar: null, self: false, friends: false }), async () => ({ matches: [] }));
    expect(await findFriend(api, 'abcd-2345', 'EG')).toMatchObject({ name: 'Sara', state: 'new', ask: { code: 'ABCD2345' } });
    expect(api.matchContacts).not.toHaveBeenCalled();
  });

  it('tries eight digits as a number when no code is that', async () => {
    const api = make(async () => { throw notFound; }, async () => ({ matches: [{ via: '+6522345678', name: 'Li', avatar: null, state: 'new', pass: 'p' }] }));
    expect(await findFriend(api, '22345678', 'SG')).toMatchObject({ name: 'Li', ask: { pass: 'p' } });
    expect(api.matchContacts).toHaveBeenCalledWith({ phones: ['+6522345678'], emails: [] });
  });

  it('sends a number in full, an address in small letters, and nothing for a name', async () => {
    const api = make(async () => { throw notFound; }, async () => ({ matches: [] }));
    expect(await findFriend(api, '0100 123 4567', 'EG')).toBe(null);
    expect(api.matchContacts).toHaveBeenLastCalledWith({ phones: ['+201001234567'], emails: [] });
    await findFriend(api, 'Sara@Example.com', 'EG');
    expect(api.matchContacts).toHaveBeenLastCalledWith({ phones: [], emails: ['sara@example.com'] });
    await findFriend(api, 'Sara', 'EG');
    expect(api.matchContacts).toHaveBeenCalledTimes(2);
  });

  it('says when it couldn’t look, rather than that nobody is there', async () => {
    const api = make(async () => { throw Object.assign(new Error('offline'), { status: 0 }); }, async () => ({ matches: [] }));
    await expect(findFriend(api, 'ABCD2345', 'EG')).rejects.toThrow('offline');
  });
});

describe('the leaderboard', () => {
  const part = (pct: number): Part => ({ pct, week: [], n: {} });
  const row = (id: string, score: number | null, streak = 0, steps?: number): BoardRow => ({ id, me: id === 'me', score, streak, parts: steps == null ? {} : { steps: part(steps) }, cheered: false });

  it('puts the most kept first and shares a place between equals', () => {
    const r = ranked([row('a', 60), row('b', 90), row('c', 90, 5), row('d', null), row('me', 40)], 'all');
    expect(r.map((x) => [x.row.id, x.place])).toEqual([['c', 1], ['b', 1], ['a', 3], ['me', 4], ['d', null]]);
  });

  it('puts whoever doesn’t show an area last, with no place', () => {
    const r = ranked([row('a', 99), row('b', 10, 0, 30), row('c', 20, 0, 80)], 'steps');
    expect(r.map((x) => [x.row.id, x.pct, x.place])).toEqual([['c', 80, 1], ['b', 30, 2], ['a', null, null]]);
  });

  it('says each figure in words, with nothing about money', () => {
    expect(partLine('habits', { pct: 86, week: [], n: { done: 18, planned: 21 } })).toBe('18 of 21 check-ins');
    expect(partLine('workouts', { pct: 50, week: [], n: { sessions: 1, mins: 45, goal: 4 } })).toMatch(/^One workout · /);
    expect(partLine('steps', { pct: 50, week: [], n: { avg: 8200, goal: 10000 } })).toBe('8,200 steps a day');
    expect(goalLine('steps', { pct: 50, week: [], n: { avg: 8200, goal: 10000 } })).toBe('Goal 10,000 a day');
    expect(goalLine('habits', part(1))).toBe('');
    expect(FIRST_SHOWS).toEqual(['habits', 'workouts']);
  });

  it('has a week that ends today', () => {
    const now = new Date(2026, 11, 27, 9).getTime();
    expect(weekDays(now).map((d) => d.getDate())).toEqual([21, 22, 23, 24, 25, 26, 27]);
  });
});

describe('a partner’s card', () => {
  it('uses the figures, or an older server’s own words', () => {
    expect(cardFigures({ module: 'habits', nums: { done: 2, total: 5, week: 1 } } as any).map((x) => x.value)).toEqual(['2 of 5', 'One check-in']);
    expect(cardFigures({ module: 'sleep', nums: { nights: 0, avg: 0, reached: 0 } } as any)).toEqual([]);
    const stats = [{ label: 'Today', value: '2/5' }];
    expect(cardFigures({ module: 'habits', stats } as any)).toBe(stats);
  });
});

describe('shared notes', () => {
  const note = (x: Partial<SharedNote>): SharedNote => ({ id: '1', mine: true, ownerId: '1', ownerName: 'Sara Ali', ownerAvatar: null, day: null, title: null, preview: '', marks: 0, typeface: 'serif', ink: 'ink', paper: 'white', ts: Date.now(), fresh: false, replies: 0, people: [], ...x });
  const who = (...names: string[]) => names.map((name, i) => ({ id: String(i), name, seen: false }));

  it('are called by their title, their first line, or what they are', () => {
    expect(noteTitle(note({ title: 'Trip', preview: 'Pack' }))).toBe('Trip');
    expect(noteTitle(note({ preview: '\nPack early\nand light' }))).toBe('Pack early');
    expect(noteTitle(note({ marks: 3 }))).toBe('A drawing');
    expect(noteTitle(note({}))).toBe('Note');
  });

  it('say whose they are or who can read them', () => {
    expect(noteFrom(note({ mine: false, people: null }))).toMatch(/^From Sara · /);
    expect(noteFrom(note({}))).toMatch(/^Only you now · /);
    expect(noteFrom(note({ people: who('Omar K', 'Lina M') }))).toMatch(/^With Omar and Lina · /);
    expect(noteFrom(note({ people: who('A', 'B', 'C') }))).toMatch(/^With 3 friends · /);
  });

  it('have a count apart from what waits on the Friends page', () => {
    expect(newsCount({ friends: 4, asks: 1, partnerAsks: 1, cheers: 2, joined: 0, notes: 9, messages: 1 })).toBe(5);
    expect(newsCount(null)).toBe(0);
  });
});

describe('getting around', () => {
  it('keeps every page of it under You, so closing one goes back there', () => {
    for (const s of ['friends', 'addFriends', 'friend', 'partner', 'partnerThread', 'sharedNotes', 'sharedNote', 'sharedNoteEdit']) {
      expect(homeTab(s), s).toBe('you');
      expect(deepStack(s).length, s).toBeGreaterThan(0);
    }
  });
});
