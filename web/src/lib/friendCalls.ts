import type { PartnerState } from '../types';
import type { Area, Board, FriendsInfo, Match, News, SharedNote, SharedNoteFull } from './friends';
import type { PageLook, Stroke } from '../types';

// Every request about friends, partners and shared notes, once, for both apps:
// each hands over its own way of asking the server (api.ts, site/src/api.ts).

type Ask = <T>(path: string, method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown) => Promise<T>;
export type NoteBody = Partial<PageLook> & { title?: string | null; body?: string; strokes?: Stroke[] };
type Notes = { notes: SharedNote[] };
const id = encodeURIComponent;

export const friendCalls = (ask: Ask) => ({
  friends: () => ask<FriendsInfo>('/friends'),
  friendNews: () => ask<News>('/friends/news'),
  friendsSeen: () => ask<{ ok: boolean }>('/friends/seen', 'POST'),
  /** What friends see (choosing turns Friends on), and who can find them. `phone` is +20…, or null to stop. */
  setFriends: (b: { shows?: Area[]; findEmail?: boolean; phone?: string | null }) => ask<FriendsInfo>('/friends/me', 'PATCH', b),
  newFriendCode: () => ask<FriendsInfo>('/friends/code', 'POST'),
  friendByCode: (code: string) => ask<{ name: string; avatar: string | null; self: boolean; friends: boolean }>(`/friends/code/${id(code)}`),
  matchContacts: (b: { phones: string[]; emails: string[] }) => ask<{ matches: Match[] }>('/friends/match', 'POST', b),
  askFriend: (b: { code: string } | { pass: string }) => ask<FriendsInfo & { status: 'asked' | 'friends'; name: string }>('/friends/ask', 'POST', b),
  acceptFriend: (who: string) => ask<FriendsInfo>(`/friends/${id(who)}/accept`, 'POST'),
  declineFriend: (who: string) => ask<FriendsInfo>(`/friends/${id(who)}/decline`, 'POST'),
  /** Stop being friends, or take back a request. */
  removeFriend: (who: string) => ask<FriendsInfo>(`/friends/${id(who)}`, 'DELETE'),
  blockFriend: (who: string) => ask<FriendsInfo>(`/friends/${id(who)}/block`, 'POST'),
  reportFriend: (who: string, b: { reason: string; detail?: string }) => ask<FriendsInfo>(`/friends/${id(who)}/report`, 'POST', b),
  blockedFriends: () => ask<{ people: { id: string; name: string }[] }>('/friends/blocked'),
  unblockFriend: (who: string) => ask<{ ok: boolean }>(`/friends/blocked/${id(who)}`, 'DELETE'),
  cheerFriend: (who: string) => ask<{ ok: boolean }>(`/friends/${id(who)}/cheer`, 'POST'),
  friendsBoard: (days: 7 | 30) => ask<Board>(`/friends/board?days=${days}`),

  // ---- Accountability partner ----
  partner: () => ask<PartnerState>('/partner?v=2'),
  /** `shares` is what they'd see from the start, as {tracker: level}. */
  askPartner: (b: { id: string; shares: Record<string, number> }) => ask<{ status: 'asked' | 'partners' }>('/partner/ask', 'POST', b),
  answerPartner: (b: { id: string; yes: boolean; shares?: Record<string, number> }) => ask<{ status: 'partners' | 'declined' }>('/partner/answer', 'POST', b),
  unaskPartner: (who: string) => ask<{ ok: boolean }>('/partner/unask', 'POST', { id: who }),
  /** `module` is a tracker name, or 'chat' with `on`. */
  setPartnerShare: (b: { module: string; level?: number; on?: boolean }) => ask<{ ok: boolean }>('/partner/share', 'PATCH', b),
  sendPartnerNote: (b: { module: string | null; body: string }) => ask<{ ok: boolean }>('/partner/note', 'POST', b),
  markPartnerSeen: () => ask<{ ok: boolean }>('/partner/seen', 'POST'),
  endPartnership: () => ask<{ ok: boolean }>('/partner/end', 'POST'),

  // ---- Shared notes ----
  sharedNotes: () => ask<Notes>('/shared-notes'),
  sharedNote: (note: string) => ask<SharedNoteFull>(`/shared-notes/${id(note)}`),
  /** With a `day`, that journal page's one copy: sharing it again brings the copy up to date. */
  shareNote: (b: NoteBody & { day?: string | null; people: string[] }) => ask<Notes & { id: string }>('/shared-notes', 'POST', b),
  editSharedNote: (note: string, b: NoteBody & { people?: string[] }) => ask<Notes & { id: string }>(`/shared-notes/${id(note)}`, 'PUT', b),
  /** The owner's own goes for everyone; someone else's leaves this box. */
  dropSharedNote: (note: string) => ask<Notes>(`/shared-notes/${id(note)}`, 'DELETE'),
  replyToNote: (note: string, body: string) => ask<SharedNoteFull>(`/shared-notes/${id(note)}/replies`, 'POST', { body }),
  dropReply: (note: string, reply: string) => ask<SharedNoteFull>(`/shared-notes/${id(note)}/replies/${id(reply)}`, 'DELETE'),
});
