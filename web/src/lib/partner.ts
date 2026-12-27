// The rules behind accountability partners, kept away from the database so they
// can be tested and so there is one place to look when asking "who can see
// what".
//
// Two ideas do most of the work here.
//
// The first is that **sharing is a ladder, per tracker, per direction**. Rung 0
// shares nothing. Each rung above adds exactly one thing: that you tracked it,
// then the numbers, then the right to comment on it. What I show you is
// unrelated to what you show me, and either of us can step down a rung at any
// moment and have it take effect on the next read.
//
// The second is that **each person picks what they start with**. Asking a friend
// to be a partner, or saying yes to one, shows what that shares before anything
// is. Money, and anything new, starts private.

import { t } from '../i18n';

/** How much of one tracker one person shows their partner. */
export const SHARE = {
  /** Not shared. The partner is not told the tracker exists. */
  OFF: 0,
  /** Whether it was tracked, and the streak. No numbers. */
  DONE: 1,
  /** The figures too — the same summary the owner sees on their own card. */
  DETAIL: 2,
  /** …and the partner may leave comments on it. */
  COMMENT: 3,
} as const;

export type ShareLevel = 0 | 1 | 2 | 3;

export const SHARE_LEVELS: { level: ShareLevel; label: string; blurb: string }[] = [
  { level: 0, label: t('Private'), blurb: t('Not shared at all') },
  { level: 1, label: t('Streak only'), blurb: t('They see whether you tracked it, but no numbers') },
  { level: 2, label: t('Full stats'), blurb: t('They see your numbers for this tracker') },
  { level: 3, label: t('Stats + comments'), blurb: t('They can also leave you notes on it') },
];

export const asLevel = (n: unknown): ShareLevel => {
  const v = Math.round(Number(n));
  return (v >= 0 && v <= 3 ? v : 0) as ShareLevel;
};

/** Trackers that can be shared. Ordered as they appear in the app. */
export const PARTNER_MODULES = ['habits', 'workouts', 'steps', 'sleep', 'counters', 'finances'] as const;
export type PartnerModule = (typeof PARTNER_MODULES)[number];

export const isPartnerModule = (s: unknown): s is PartnerModule =>
  typeof s === 'string' && (PARTNER_MODULES as readonly string[]).includes(s);

// ---------------------------------------------------------------------------
// What a level permits
//
// Every read and write on the server asks one of these rather than comparing
// numbers inline, so a rung can never mean one thing in the code that renders a
// card and another in the code that accepts a comment.

/** May the partner see this tracker at all? */
export const canSee = (level: ShareLevel): boolean => level >= SHARE.DONE;
/** May the partner see the actual figures, or only whether it was tracked? */
export const canSeeStats = (level: ShareLevel): boolean => level >= SHARE.DETAIL;
/** May the partner leave a comment on this tracker? */
export const canComment = (level: ShareLevel): boolean => level >= SHARE.COMMENT;

/**
 * Chat is open only when both people have said yes.
 *
 * Unlike a tracker — which is mine to show or hide — a conversation needs two
 * people, so one switch cannot be enough to start one.
 */
export const chatOpen = (mine: boolean, theirs: boolean): boolean => mine && theirs;

/** What someone starts out showing a partner, until they change it: the two that are about keeping a plan. */
export const FIRST_SHARES: Record<string, ShareLevel> = { habits: SHARE.COMMENT, workouts: SHARE.COMMENT };

/** Reasons offered when reporting. Free text is collected separately. */
export const REPORT_REASONS = [
  { key: 'harassment', label: t('Harassment or abuse') },
  { key: 'sexual', label: t('Sexual or inappropriate content') },
  { key: 'spam', label: t('Spam, scams or advertising') },
  { key: 'personal', label: t('Asking for personal or financial details') },
  { key: 'underage', label: t('I think they’re under 13') },
  { key: 'other', label: t('Something else') },
] as const;

export const isReportReason = (s: unknown): boolean =>
  typeof s === 'string' && REPORT_REASONS.some((r) => r.key === s);
