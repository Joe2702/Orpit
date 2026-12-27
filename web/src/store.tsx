import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useSyncExternalStore } from 'react';
import { focusNow, onFocus } from './lib/modules';
import { deepStack, nextHistory, owningTab } from './lib/nav';
import { api, flushQueue, getToken, setToken, clearToken, ApiError, probeServer, whenSessionOver } from './api';
import {
  OfflineQueuedError,
  account,
  cacheState as cacheOffline,
  readCachedState,
  clearCache,
  clearCachedState,
  pending as pendingOps,
  subscribe as subscribeOffline,
  isOnline,
  connectivity,
  noteBrowserOnline,
  queuedMessage,
  watchConnectivity,
  type Connectivity,
} from './lib/offline';
import { setCurrency } from './lib/format';
import { reportError } from './lib/crash';
import { buzz, type Pattern } from './lib/haptics';
import { BADGES_ANNOUNCED_KEY } from './lib/badges';
import { forgetPeople } from './lib/live';
import { keepInvite, readInvite } from './lib/friends';
import { sweepExports } from './lib/exportCache';
import { forgetPages } from './lib/pages';
import { dropDraft, forgetJournal, leftDrafts, savedEntry, withEntry } from './lib/journal';
import { forgetDrafts } from './lib/gymStore';
import { forgetPast } from './lib/pastWorkouts';
import { forgetBankHeard } from './lib/bankSetup';
import { forgetPay } from './lib/applePay';
import { forgetWidgetQueue } from './lib/widgetQueue';
import { forgetLive } from './lib/liveSync';
import { forgetPhone } from './lib/phone';
import { isIOS } from './lib/platform';
import { discardQuestion, pageGuard } from './lib/unsaved';
import { AccountNeededError, bootGuest, endGuest, guestMode, guestOwner, isGuest, parkGuest, readGuestState, recoverGuest, startGuest as beginGuest } from './lib/guest';
import { importPlan, uploadGuest, withGuestPrefs } from './lib/guestImport';
import type { AppState, Range } from './types';
import { t, tn } from './i18n';

/** What plays full screen over the app: a report, or a month's recap. */
export type StoryOpen = { kind: 'week' | 'month' | 'year'; offset: number } | { kind: 'recap'; year: number; month: number };

export type Screen =
  | 'welcome'
  | 'signin'
  | 'forgot'
  | 'reset'
  | 'home'
  | 'workouts'
  | 'habits'
  | 'sleep'
  | 'night'
  | 'finances'
  | 'analytics'
  | 'you'
  | 'settings'
  | 'counters'
  | 'achievements'
  | 'faddtx'
  | 'ftxns'
  | 'faccounts'
  | 'networth'
  | 'fcats'
  | 'fbudgets'
  | 'fgoals'
  | 'frecurring'
  | 'finsights'
  | 'freview'
  | 'weekreview'
  | 'notes'
  | 'notesYear'
  | 'notesMonth'
  | 'page'
  | 'reflections'
  | 'reflect'
  | 'recap'
  | 'todos'
  | 'todolist'
  | 'feedbackInbox'
  | 'privacy'
  | 'insights'
  | 'search'
  | 'verify'
  | 'partner'
  | 'partnerThread'
  // Friends, the leaderboard and shared notes (screens/friends).
  | 'friends'
  | 'addFriends'
  | 'friend'
  | 'sharedNotes'
  | 'sharedNote'
  | 'sharedNoteEdit'
  // Workouts' own pages (screens/workouts).
  | 'wlive'
  | 'wfinish'
  | 'wlog'
  | 'wsession'
  | 'wroutines'
  | 'wroutine'
  | 'wroutineEdit'
  | 'wexercises'
  | 'wpick'
  | 'wexercise'
  | 'wexerciseEdit'
  | 'whistory'
  | 'wrecords'
  | 'wmuscles'
  | 'wbody'
  | 'wbodyLog'
  | 'wplans'
  | 'wplan'
  | 'wtools'
  | 'wsettings'
  | 'wimport';

export type SheetKind =
  | 'chooser'
  | 'wmenu'
  | 'sleep'
  | 'sleepPlan'
  | 'expense'
  | 'habit'
  | 'edit'
  | 'wcats'
  | 'wcat'
  | 'profile'
  | 'counter'
  | 'milestone'
  | 'countlog'
  | 'countpick'
  | 'account'
  | 'fcat'
  | 'budget'
  | 'goal'
  | 'recurring'
  | 'feedback'
  | 'habitcal'
  | 'catchup'
  | 'partnerReport'
  | 'friendShows'
  | 'shareNote'
  | 'smsFound'
  | 'bankAsk'
  | 'iosBank'
  | 'applePay'
  | 'todo'
  | 'todolistEdit'
  | 'health'
  | 'theme'
  | 'currency'
  | 'steps'
  | 'times'
  | null;

interface StoreCtx {
  // session / data
  ready: boolean;
  booting: boolean;
  bootError: boolean;
  retryBoot: () => void;
  authed: boolean;
  /** Using Orpit on this phone without an account (lib/guest). */
  guest: boolean;
  /** Signed in, with entries from before still on the phone, waiting for Add. */
  guestPending: boolean;
  /** Welcome's "Get started": use Orpit on this phone, no account. */
  startGuest: () => void;
  /** For something only an account can do: a calm offer to back up and sync, which opens sign-in. */
  needAccount: () => Promise<void>;
  /** Add the phone's entries from before signing in to the account (You's card). */
  addGuestEntries: () => Promise<void>;
  /** Remove the waiting entries from this phone, after asking. */
  dropGuestEntries: () => Promise<void>;
  state: AppState | null;
  // navigation
  screen: Screen;
  screenData: any;
  /** The tab lit on the tab bar: the one this screen's stack belongs to. */
  tab: string;
  /** The screens Back returns through, newest last. A new array whenever it changes. */
  history: { s: Screen; data: any }[];
  sheet: SheetKind;
  sheetData: any;
  range: Range;
  /** How many periods back from the current one: 0 = this week/month/year. */
  rangeOffset: number;
  setRangeOffset: (n: number) => void;
  emptyMode: boolean;
  toast: string;
  authMode: 'signup' | 'signin';
  setAuthMode: (m: 'signup' | 'signin') => void;
  // setters
  go: (s: Screen, data?: any) => void;
  /** Back to the screen this one was opened from (Today if none). */
  back: () => void;
  /** Open a screen from outside the app (a notification, a widget, a shortcut), under its usual tab. */
  jump: (s: Screen, data?: any) => void;
  open: (s: SheetKind, data?: any) => void;
  closeSheet: () => void;
  /** Whether the page's own form holds something unsaved: leaving then asks first (lib/unsaved). */
  tellPage: (unsaved: boolean) => void;
  setRange: (r: Range) => void;
  setEmptyMode: (b: boolean) => void;
  // Pass `undo` to offer an Undo action in the toast, 'lock' for a padlock
  // instead of the tick when the message says something was refused, and
  // 'trophy' for a badge just earned.
  showToast: (msg: string, undo?: () => void, icon?: ToastIcon) => void;
  toastUndo?: () => void;
  toastIcon: ToastIcon;
  runUndo: () => void;
  // auth
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name: string, dob?: string) => Promise<void>;
  googleAuth: (credential: string) => Promise<void>;
  appleAuth: (identityToken: string, name?: string | null) => Promise<void>;
  resetPassword: (resetToken: string, password: string) => Promise<void>;
  signOut: () => void;
  // data mutation: pass a function returning the new AppState from the API
  mutate: (fn: () => Promise<AppState>, toast?: string) => Promise<void>;
  // Optimistic mutation: apply a predicted state instantly, then reconcile with
  // the server. Rapid successive calls are ordered so a slow earlier response
  // can't clobber a newer one (fixes fast-tap flicker on habit check-offs and
  // makes theme/currency switches feel instant).
  mutateOpt: (
    optimistic: (s: AppState) => AppState,
    fn: () => Promise<AppState>,
    toast?: string
  ) => Promise<void>;
  /** `fromServer` false for a local edit of the state (the intro flag), which isn't the server's answer. */
  applyState: (s: AppState, fromServer?: boolean) => void;
  // Achievement badges the user has "claimed" (revealed). Stored on the account
  // so reveals follow the user across devices and reinstalls.
  claimedBadges: string[];
  /** Marks badges seen (one id or several at once). */
  claimBadge: (ids: string | string[]) => void;
  /**
   * True while the screen shows this phone's saved copy and the server hasn't
   * answered yet this session (opening offline or while the host wakes).
   * Anything that compares against the account, like a badge already
   * celebrated on another phone, waits for this to clear.
   */
  cachedOnly: boolean;
  // Offline logging: how many writes are waiting, and whether we have a link.
  pendingCount: number;
  online: boolean;
  /** Why we're not online: the phone has no connection, or Orpit isn't answering. */
  connection: Connectivity;
  isSyncing: boolean;
  sync: () => Promise<void>;
  // Reusable confirmation dialog. Resolves true if the user confirms.
  confirm: (opts: ConfirmOpts) => Promise<boolean>;
  confirmState: (ConfirmOpts & { resolve: (v: boolean) => void }) | null;
  closeConfirm: (v: boolean) => void;
  // Password re-entry, for actions too destructive to take on a tap alone.
  /** Asks in a masked dialog; true once `submit` went through, false if they changed their mind. */
  askPassword: (opts: PasswordOpts) => Promise<boolean>;
  passwordState: (PasswordOpts & { resolve: (v: boolean) => void }) | null;
  closePassword: (v: boolean) => void;
  // Full-screen story: a report (offset 0 = current period, 1 = previous, …) or a month's recap (month 0 to 11).
  report: StoryOpen | null;
  openReport: (k: 'week' | 'month' | 'year', offset?: number) => void;
  openRecap: (year: number, month: number) => void;
  closeReport: () => void;
  // fire device vibration when the user has haptics enabled (no-op otherwise)
  haptic: (pattern?: Pattern) => void;
}

const CLAIMED_KEY = 'orbit_claimed_badges';

/** The offline copy is an account's; a guest's state already lives on the phone (lib/guest). */
const cacheState = (s: AppState) => {
  if (!isGuest()) cacheOffline(s);
};

/** Whether the phone's copy is this account's to add: the one it was signed into, or a guest signing in now. */
const ownsGuest = (s: AppState): boolean => {
  const mode = guestMode();
  return mode === 'on' || (mode === 'pending' && guestOwner() === (s.profile.email || '').toLowerCase());
};
type ToastIcon = 'tick' | 'lock' | 'trophy';

export interface ConfirmOpts {
  title: string;
  message?: string;
  confirmLabel?: string;
  /** Instead of Cancel, for a choice rather than a warning ("Not now"). */
  cancelLabel?: string;
  danger?: boolean;
}

export interface PasswordOpts {
  title: string;
  message?: string;
  confirmLabel?: string;
  /** Which passwords to ask for: the current one, a new one, or both. */
  ask: 'current' | 'new' | 'both';
  /** What's asked can't be undone, so its button is red. */
  danger?: boolean;
  /** Does it. A failure is shown in the dialog, which stays open to try again. */
  submit: (a: { current: string; next: string }) => Promise<unknown>;
}

const Ctx = createContext<StoreCtx | null>(null);

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore must be used within StoreProvider');
  return v;
}

/**
 * Shows its children the store as it was at one moment. A sheet sliding away
 * after it closed keeps showing what it showed, even though the entry it was
 * editing may already be gone.
 */
export function StoreSnapshot({ value, children }: { value: StoreCtx; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// If the user arrived via a password-reset email link (/reset?token=…), grab it.
const initialResetToken =
  typeof window !== 'undefined' && window.location.pathname === '/reset'
    ? new URLSearchParams(window.location.search).get('token')
    : null;

// Same for the email-confirmation link (/verify?token=…).
const initialVerifyToken =
  typeof window !== 'undefined' && window.location.pathname === '/verify'
    ? new URLSearchParams(window.location.search).get('token')
    : null;

// A friend's invite link (/add/CODE), opened in a browser: kept until there's
// an account to connect with, and out of the address so a reload doesn't ask again.
const initialInvite = typeof window !== 'undefined' && window.location.pathname.startsWith('/add/') ? readInvite(window.location.pathname) : null;
if (initialInvite) {
  keepInvite(initialInvite);
  window.history.replaceState(null, '', '/');
}
/** Whether this visit began with an invite link. */
export const invitedHere = !!initialInvite;

/** Whose sign-in ran out on this phone, until someone signs in again. */
const LAST_ACCOUNT_KEY = 'orbit_last_account';

/** What an account leaves on the phone beside its cached copy. */
function forgetLast(): void {
  // Notes opened on this phone are kept beside it (lib/pages.ts).
  forgetPages();
  forgetPeople();
  forgetJournal();
  // A workout half done or half typed (lib/gymStore), and the older ones it had read.
  forgetDrafts();
  forgetPast();
  forgetBankHeard();
  forgetPay();
  void sweepExports();
  // The iPhone's widgets and Siri: nothing waiting goes to the next account,
  // and the Home Screen stops showing this one's habits and money.
  forgetWidgetQueue(isIOS());
  forgetLive();
  forgetPhone();
}

/** Fill in lists that a cached or older-server state may not have. */
export function withDefaults(s: AppState | null): AppState | null {
  if (!s || (Array.isArray(s.todoLists) && Array.isArray(s.todos))) return s;
  return { ...s, todoLists: s.todoLists ?? [], todos: s.todos ?? [] };
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [state, setStateRaw] = useState<AppState | null>(null);
  // Every state that arrives passes through here: a copy cached by an older
  // version, or a server not yet updated, can lack lists added since, and a
  // screen reading one would crash on `undefined`.
  const setState = useCallback((v: AppState | null | ((cur: AppState | null) => AppState | null)) => {
    setStateRaw((cur) => withDefaults(typeof v === 'function' ? v(cur) : v));
  }, []);
  const [screen, setScreen] = useState<Screen>(
    initialResetToken ? 'reset' : initialVerifyToken ? 'verify' : 'welcome'
  );
  const [screenData, setScreenData] = useState<any>(
    initialResetToken ? { token: initialResetToken } : initialVerifyToken ? { token: initialVerifyToken } : null
  );
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [sheetData, setSheetData] = useState<any>(null);
  const [range, setRangeState] = useState<Range>('Week');
  const [rangeOffset, setRangeOffsetState] = useState(0);
  const [emptyMode, setEmptyMode] = useState(false);
  const [toast, setToast] = useState('');
  const [toastUndo, setToastUndo] = useState<(() => void) | undefined>(undefined);
  const [toastIcon, setToastIcon] = useState<ToastIcon>('tick');
  const [cachedOnly, setCachedOnly] = useState(false);
  const toastUndoRef = useRef<(() => void) | undefined>(undefined);
  toastUndoRef.current = toastUndo;
  const [authMode, setAuthMode] = useState<'signup' | 'signin'>('signup');
  const [booting, setBooting] = useState<boolean>(!initialResetToken && !initialVerifyToken && !!getToken());
  const [bootError, setBootError] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  // Latest committed state (for optimistic rollback) and a monotonic counter so
  // out-of-order server responses from rapid mutations don't overwrite newer UI.
  const stateRef = useRef<AppState | null>(null);
  const seqRef = useRef(0);
  // Saves in flight, and whether any of them overlapped. Each answer is the
  // whole account at one moment, so two that cross can each miss the other's
  // change; once the last is back, the account is fetched again (settle).
  const inFlight = useRef(0);
  const crossed = useRef(false);
  /** `sync`, defined further down, for what runs before it. */
  const syncRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const cachedOnlyRef = useRef(false);
  useEffect(() => {
    cachedOnlyRef.current = cachedOnly;
  }, [cachedOnly]);

  const authed = !!state;
  const [guest, setGuest] = useState(() => isGuest());
  const [guestPending, setGuestPending] = useState(() => guestMode() === 'pending');

  const showToast = useCallback((msg: string, undo?: () => void, icon: ToastIcon = 'tick') => {
    setToast(msg);
    setToastIcon(icon);
    setToastUndo(() => undo);
    clearTimeout(toastTimer.current);
    // Undo toasts linger a little so there's time to hit them, and a longer
    // message gets time to be read (about a second per eight words).
    const words = msg.split(/\s+/).length;
    toastTimer.current = setTimeout(
      () => {
        setToast('');
        setToastUndo(undefined);
      },
      Math.max(undo ? 5000 : 2200, Math.min(7000, words * 130 + 1200))
    );
  }, []);

  const runUndo = useCallback(() => {
    const fn = toastUndoRef.current;
    setToast('');
    setToastUndo(undefined);
    clearTimeout(toastTimer.current);
    fn?.();
  }, []);

  /**
   * The server no longer accepts this phone's sign-in: it ran out, the password
   * was changed, or the account is gone. Back to signing in, said plainly. What
   * was logged and not sent yet stays on the phone, marked as this account's
   * (lib/offline), and goes up when the same person signs in again.
   */
  const sessionOver = useCallback(() => {
    if (!getToken()) return; // already dealt with
    const waiting = pendingOps();
    try {
      const who = account();
      if (who) localStorage.setItem(LAST_ACCOUNT_KEY, who);
    } catch {
      /* private mode */
    }
    clearToken();
    clearCachedState();
    seqRef.current++; // an answer still on its way isn't shown to nobody
    setState(null);
    setCachedOnly(false);
    setSheet(null);
    // A fresh stack: nothing to go (or swipe) back to from here.
    hist.current = [];
    setAuthMode('signin');
    setScreen('signin');
    showToast(
      waiting
        ? tn(waiting, 'Please sign in again. {n} entry is kept on this phone and will sync after.', 'Please sign in again. {n} entries are kept on this phone and will sync after.')
        : t('Please sign in again')
    );
  }, [showToast]);
  useEffect(() => {
    whenSessionOver(sessionOver);
  }, [sessionOver]);

  /**
   * Quietly bring the cached state up to date after a cache-first open.
   *
   * Retries while the free host wakes, but never blocks the UI and never shows
   * an error: the user is already using the app. Only an explicit 401 acts, by
   * signing them out.
   */
  // One refresh at a time: coming back online can ask again while one retries.
  const refreshing = useRef(false);
  const refreshInBackground = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const delays = [0, 2000, 5000, 10000, 20000];
      for (const wait of delays) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        if (!getToken()) return; // signed out while we waited
        // Entries waiting from before go first: the account fetched without them
        // would take them off the screen.
        if (pendingOps() > 0) await syncRef.current();
        if (pendingOps() > 0) continue; // still waiting: keep showing them
        const at = seqRef.current;
        const busy = inFlight.current > 0;
        try {
          const s = await api.getState();
          // A save crossed this: its own answer is newer, or the next try is.
          if (busy || seqRef.current !== at) continue;
          setState(s);
          cacheState(s);
          setCachedOnly(false);
          return;
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) return; // sessionOver has it
        }
      }
    } finally {
      refreshing.current = false;
    }
  }, []);

  // Restore session on first load — and keep retrying while the (free) server
  // wakes up, instead of dropping a logged-in user back to the welcome screen.
  const restore = useCallback(async () => {
    // Password-reset link takes priority — show that screen, don't auto-load.
    if (initialResetToken) {
      setBooting(false);
      setReady(true);
      return;
    }
    const token = getToken();
    if (!token) {
      // No account: Orpit runs on the phone's own copy, if there is one. Its
      // native mirror brings it back if the WebView's storage was cleared.
      let mode = guestMode();
      // Missing or unreadable here: the mirror may still hold a good copy, and
      // it must be read before anything writes a fresh one over it.
      if (!mode || !readGuestState()) mode = (await recoverGuest()) ?? mode;
      if (mode === 'on') {
        try {
          setState(bootGuest());
          setGuest(true);
          setScreen('home');
        } catch {
          /* unreadable: Welcome, and Get started picks up what it can */
        }
      }
      setGuestPending(mode === 'pending');
      setBooting(false);
      setReady(true);
      return;
    }
    setBooting(true);
    setBootError(false);

    // Cache-first: if we have the user's data, show it immediately and refresh
    // behind the scenes. Nobody should watch a spinner to see numbers the phone
    // already has — and on a free host that spinner used to run for over a
    // minute before falling back to exactly this. Being genuinely offline is
    // then indistinguishable from a fast start, which is the point.
    const cached = readCachedState();
    if (cached) {
      setState(cached);
      setCachedOnly(true);
      setScreen('home');
      setBooting(false);
      setReady(true);
      refreshInBackground();
      return;
    }
    const delays = [800, 1500, 2500, 4000, 6000, 8000, 8000, 10000, 10000, 12000, 12000];
    for (let i = 0; i <= delays.length; i++) {
      try {
        const s = await api.getState();
        setState(s);
        cacheState(s);
        setScreen('home');
        setBooting(false);
        setReady(true);
        return;
      } catch (e) {
        // Only an explicit "bad token" logs the user out; everything else
        // (server waking up, network blip) is retried.
        if (e instanceof ApiError && e.status === 401) {
          setBooting(false); // sessionOver has signed out and shows Sign in
          setReady(true);
          return;
        }
        // A sleeping server still answers, eventually — no radio doesn't. Once
        // two attempts have failed at the socket level there is nothing to wake
        // up, so stop spending a minute implying otherwise.
        if (i >= 1 && !isOnline()) break;
        if (i < delays.length) await new Promise((r) => setTimeout(r, delays[i]));
      }
    }
    // Server still unreachable. A cached state beats a dead end: let the user
    // in and keep logging, and sync whenever the connection returns.
    const fallback = readCachedState();
    if (fallback) {
      setState(fallback);
      setCachedOnly(true);
      setScreen('home');
      setBooting(false);
      setReady(true);
      return;
    }
    setBootError(true);
  }, [refreshInBackground]);

  useEffect(() => {
    watchConnectivity(); // native radio state, not navigator.onLine
    restore();
  }, [restore]);

  const applyState = useCallback((s: AppState, fromServer = true) => {
    setState(s);
    cacheState(s);
    // A server answer ends the offline copy's reign (BadgeWatcher waits for it).
    if (fromServer) setCachedOnly(false);
  }, []);

  const [report, setReport] = useState<StoryOpen | null>(null);
  const openReport = useCallback((kind: 'week' | 'month' | 'year', offset = 0) => setReport({ kind, offset }), []);
  const openRecap = useCallback((year: number, month: number) => setReport({ kind: 'recap', year, month }), []);
  const closeReport = useCallback(() => setReport(null), []);

  const [confirmState, setConfirmState] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const confirm = useCallback(
    (opts: ConfirmOpts) =>
      new Promise<boolean>((resolve) =>
        setConfirmState((cur) => {
          // One question at a time: the one it takes the place of gets its "no".
          cur?.resolve(false);
          return { ...opts, resolve };
        })
      ),
    []
  );
  const [passwordState, setPasswordState] = useState<(PasswordOpts & { resolve: (v: boolean) => void }) | null>(null);
  const askPassword = useCallback(
    (opts: PasswordOpts) => new Promise<boolean>((resolve) => setPasswordState({ ...opts, resolve })),
    []
  );
  const closePassword = useCallback((v: boolean) => {
    setPasswordState((cur) => {
      cur?.resolve(v);
      return null;
    });
  }, []);

  const closeConfirm = useCallback((v: boolean) => {
    setConfirmState((cur) => {
      cur?.resolve(v);
      return null;
    });
  }, []);

  // Claimed badges live on the account. Reveal instantly, persist in the
  // background, and migrate anything claimed before this synced (localStorage).
  const claimedBadges = state?.profile.claimedBadges ?? [];
  const claimBadge = useCallback(
    (ids: string | string[]) => {
      const cur = stateRef.current?.profile.claimedBadges ?? [];
      const add = (Array.isArray(ids) ? ids : [ids]).filter((id) => !cur.includes(id));
      if (!add.length) return;
      const next = [...cur, ...add];
      // Into the offline copy too, or reopening before the save lands would
      // bring the badge back as unseen.
      setState((s) => {
        const n = s ? { ...s, profile: { ...s.profile, claimedBadges: next } } : s;
        if (n) cacheState(n);
        return n;
      });
      api.updateMe({ claimedBadges: next }).catch(() => {});
    },
    []
  );

  // One-time migration: fold any locally-claimed badges into the account.
  const migratedRef = useRef(false);
  useEffect(() => {
    if (migratedRef.current || !state) return;
    migratedRef.current = true;
    let local: string[] = [];
    try {
      local = JSON.parse(localStorage.getItem(CLAIMED_KEY) || '[]');
    } catch {
      /* ignore */
    }
    if (!Array.isArray(local) || !local.length) return;
    const merged = Array.from(new Set([...(state.profile.claimedBadges || []), ...local]));
    if (merged.length === (state.profile.claimedBadges || []).length) return;
    setState((s) => (s ? { ...s, profile: { ...s.profile, claimedBadges: merged } } : s));
    api.updateMe({ claimedBadges: merged }).catch(() => {});
    try {
      localStorage.removeItem(CLAIMED_KEY);
    } catch {
      /* ignore */
    }
  }, [state]);

  // ---- From the phone's copy to an account (lib/guestImport) ----
  // The copy is kept until its entries are in the account, so nothing is lost
  // on any path: a failed upload, "Not now", an app closed halfway.
  const adopting = useRef(false);
  // The quiet retry at launch runs once, and not over a sign-in that just asked.
  const adoptTried = useRef(false);
  /** how: 'ask' right after signing in; 'quiet' at launch (never asks); 'now' when the person tapped Add. */
  const adoptGuest = useCallback(
    async (account: AppState, how: 'ask' | 'quiet' | 'now') => {
      if (adopting.current) return;
      // Only the account the copy was signed into is ever offered it: someone
      // else may sign in on this phone after a sign-out. Theirs stays waiting.
      if (!ownsGuest(account)) {
        setGuestPending(false);
        return;
      }
      let phone = readGuestState();
      // Unreadable here: try the native mirror before letting the copy go.
      if (!phone && (await recoverGuest())) phone = readGuestState();
      const plan = importPlan(account, phone);
      if (!phone || (plan.upload === 'none' && !plan.prefs)) {
        endGuest();
        setGuestPending(false);
        return;
      }
      setGuestPending(true);
      if (plan.upload === 'ask' && how !== 'now') {
        if (how === 'quiet') return; // You shows the card
        const yes = await confirm({
          title: t('Add this phone’s entries to your account?'),
          message: t('What you logged here before signing in. Nothing already in your account changes.'),
          confirmLabel: t('Add'),
          cancelLabel: t('Not now'),
          danger: false,
        });
        if (!yes) return;
      }
      adopting.current = true;
      try {
        const { state: s, failed } = await uploadGuest(phone, account, plan.prefs, api);
        applyState(s);
        if (failed) {
          // Entries the server couldn't read stay on the phone rather than vanish.
          showToast(t('Couldn’t add this phone’s entries yet. They’re kept here; add them from You.'));
          return;
        }
        endGuest();
        setGuestPending(false);
        if (plan.upload !== 'none') showToast(t('This phone’s entries are in your account'));
      } catch {
        // Kept on the phone; the import is safe to send again.
        if (plan.upload !== 'none') showToast(t('Couldn’t add this phone’s entries yet. They’re kept here; add them from You.'));
      } finally {
        adopting.current = false;
      }
    },
    [applyState, showToast, confirm]
  );

  /** Every sign-in ends here: the account's state on screen, and the phone's copy offered to it. */
  const finishAuth = useCallback(
    (token: string, s: AppState) => {
      const fromGuest = guestMode();
      // From here requests go to the server; the copy waits for its answer,
      // marked as this account's.
      if (fromGuest === 'on') parkGuest(s.profile.email);
      setToken(token);
      // After a sign-in that ran out, someone else may be the one signing in:
      // nothing the last person left on this phone is shown to them.
      try {
        const last = localStorage.getItem(LAST_ACCOUNT_KEY);
        if (last && last !== account()) forgetLast();
        localStorage.removeItem(LAST_ACCOUNT_KEY);
      } catch {
        /* private mode: nothing was kept */
      }
      setGuest(false);
      const mine = !!fromGuest && ownsGuest(s);
      // A new account shows the phone's settings (intro done, the look) at
      // once, not its own defaults until the upload answers.
      const phone = mine ? readGuestState() : null;
      const shown = phone && importPlan(s, phone).prefs ? withGuestPrefs(s, phone) : s;
      setState(shown);
      cacheState(shown);
      setCachedOnly(false);
      hist.current = [];
      setScreen('home');
      adoptTried.current = true;
      setGuestPending(mine);
      if (mine) void adoptGuest(s, 'ask');
      // Logged before the last sign-in ran out, and waiting for this one.
      void syncRef.current();
    },
    [adoptGuest]
  );

  const login = useCallback(async (email: string, password: string) => {
    const { token, state: s } = await api.login(email, password);
    finishAuth(token, s);
  }, [finishAuth]);

  const signup = useCallback(async (email: string, password: string, name: string, dob?: string) => {
    const { token, state: s } = await api.signup(email, password, name, dob);
    finishAuth(token, s);
  }, [finishAuth]);

  const googleAuth = useCallback(async (credential: string) => {
    const { token, state: s } = await api.google(credential);
    finishAuth(token, s);
  }, [finishAuth]);

  const appleAuth = useCallback(async (identityToken: string, name?: string | null) => {
    const { token, state: s } = await api.apple(identityToken, name);
    finishAuth(token, s);
  }, [finishAuth]);

  // Launched signed in with the phone's entries still waiting: once the
  // account has answered, add them if that needs no question (a retry after a
  // failed upload); otherwise You's card asks.
  useEffect(() => {
    if (adoptTried.current || !guestPending || !state || cachedOnly || guest || !getToken()) return;
    adoptTried.current = true;
    void adoptGuest(state, 'quiet');
  }, [guestPending, state, cachedOnly, guest, adoptGuest]);

  const addGuestEntries = useCallback(async () => {
    if (stateRef.current && !guest) await adoptGuest(stateRef.current, 'now');
  }, [adoptGuest, guest]);

  /** Entries from before signing in, turned down for good (asked first: they exist nowhere else). */
  const dropGuestEntries = useCallback(async () => {
    const yes = await confirm({
      title: t('Remove them from this phone?'),
      message: t('These entries are only on this phone. This cannot be undone.'),
      confirmLabel: t('Remove'),
      danger: true,
    });
    if (!yes) return;
    endGuest();
    setGuestPending(false);
  }, [confirm]);

  const startGuest = useCallback(() => {
    try {
      setState(beginGuest());
      setGuest(true);
      // A copy left waiting from before is this one again, not a separate card.
      setGuestPending(false);
      setCachedOnly(false);
      hist.current = [];
      setScreen('home');
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
  }, [showToast]);

  const resetPassword = useCallback(async (resetToken: string, password: string) => {
    const { token, state: s } = await api.resetPassword(resetToken, password);
    finishAuth(token, s);
    if (typeof window !== 'undefined') window.history.replaceState(null, '', '/');
  }, [finishAuth]);

  const signOut = useCallback(() => {
    const email = stateRef.current?.profile.email;
    // Never leave one account's cached data (or unsent writes) on a device
    // where someone else might sign in next. Before the token goes: it says
    // whose writes they are.
    clearCache();
    clearToken();
    forgetLast();
    try {
      if (email) {
        localStorage.removeItem(BADGES_ANNOUNCED_KEY + email);
        // From when the partner row on You came and went.
        localStorage.removeItem(`orbit_partner_row:${email}`);
      }
    } catch {
      /* private mode: nothing was kept */
    }
    setState(null);
    setCachedOnly(false);
    setSheet(null);
    // Nothing of the last account's to go (or swipe) back to.
    hist.current = [];
    setScreen('welcome');
    setEmptyMode(false);
    setRangeState('Week');
    setRangeOffsetState(0);
  }, []);

  // ---- Offline sync ----
  // `pendingCount` drives the status pill; `syncing` stops overlapping flushes.
  const [pendingCount, setPendingCount] = useState<number>(() => pendingOps());
  const [connection, setConnection] = useState<Connectivity>(() => connectivity());
  const online = connection === 'online';
  const syncing = useRef<Promise<void> | null>(null);
  // Reactive counterpart to the `syncing` ref, so the status pill can say
  // "syncing" only while a flush is genuinely in flight.
  const [isSyncing, setIsSyncing] = useState(false);

  // Both the queue and the connection state live in the offline module; mirror
  // them here on every change. Mirroring only the count was half of the old
  // "stuck on Offline" bug — a successful request flipped the module back to
  // online and nothing on screen heard about it.
  useEffect(
    () =>
      subscribeOffline(() => {
        setPendingCount(pendingOps());
        setConnection(connectivity());
      }),
    []
  );

  const runSync = useCallback(async () => {
    setIsSyncing(true);
    // A flush returns the server's view as of its last replayed request. If the
    // user logged something while it was running, that snapshot is already
    // stale — applying it would make the new entry vanish until the next
    // refresh. Same sequence discipline the mutations use.
    const startSeq = seqRef.current;
    try {
      const r = await flushQueue();
      if (r.state && seqRef.current === startSeq) {
        setState(r.state);
        cacheState(r.state);
        setCachedOnly(false);
      }
      if (r.synced > 0) {
        showToast(r.failed ? t('Synced {synced} · {failed} couldn\'t be saved', { synced: r.synced, failed: r.failed }) : tn(r.synced, 'Synced {n} entry', 'Synced {n} entries'));
      } else if (r.failed > 0) {
        // Nothing went through and something was abandoned — say so, because
        // the alternative is entries disappearing without a word, and because
        // the previous behaviour here was a queue that sat there for days.
        showToast(tn(r.failed, "{n} entry couldn't be saved and was discarded", "{n} entries couldn't be saved and were discarded"));
      }
      // Report what beat the queue, so a stuck sync leaves a trail instead of
      // needing a screenshot to diagnose.
      r.gaveUp.forEach((op) =>
        reportError(
          new Error(
            `Offline op abandoned after ${op.tries} attempts: ${op.method} ${op.path} — ${op.lastError || 'unknown'}`
          )
        )
      );
    } catch {
      /* still unreachable — the queue keeps everything for the next attempt */
    } finally {
      setIsSyncing(false);
      setPendingCount(pendingOps());
    }
  }, [showToast]);
  /** Send what's waiting. Asked again while it runs, it's the same run. */
  const sync = useCallback((): Promise<void> => {
    if (syncing.current) return syncing.current;
    if (!getToken() || pendingOps() === 0) return Promise.resolve();
    syncing.current = runSync().finally(() => (syncing.current = null));
    return syncing.current;
  }, [runSync]);
  syncRef.current = sync;

  // Flush on every signal that the connection may be usable again.
  //
  // `online` alone isn't enough: it fires when a link is regained, not when it
  // starts working, and it often doesn't fire at all for a phone waking in your
  // pocket. Coming back to the app is the strongest hint there is — and the
  // interval below can't cover it, because WebView timers are throttled while
  // the app is backgrounded. Without the resume hook, reopening the app can sit
  // on a full queue for half a minute.
  useEffect(() => {
    // With nothing queued, sync has nothing to send. But an app still on its
    // offline copy (the opening refresh gave up while offline) needs the
    // account itself, or it stays on that copy until the next save.
    const catchUp = () => {
      sync();
      if (cachedOnlyRef.current && pendingOps() === 0) refreshInBackground();
    };
    const up = () => {
      noteBrowserOnline(true);
      catchUp();
    };
    const down = () => noteBrowserOnline(false);
    const resumed = () => {
      // Re-ask rather than trust a verdict from before the phone slept.
      if (isOnline()) {
        catchUp();
        return;
      }
      probeServer().then((ok) => {
        if (ok) catchUp();
      });
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') resumed();
    };
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    document.addEventListener('visibilitychange', onVisible);

    // Native resume. The web `visibilitychange` above covers browsers; this
    // covers the Android app, where it is the reliable signal.
    let removeNative: (() => void) | undefined;
    import('@capacitor/app')
      .then(({ App }) =>
        App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) resumed();
        })
      )
      .then((h) => {
        removeNative = () => h.remove();
      })
      .catch(() => {
        /* not running natively — the web listeners are enough */
      });

    // Anything still queued gets another go every half minute. Not gated on
    // being online: that gate was the other half of the "stuck on Offline"
    // bug, since the only way back online was a request it then never made.
    const iv = setInterval(() => connectivity() !== 'offline' && sync(), 30_000);
    sync();
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
      document.removeEventListener('visibilitychange', onVisible);
      removeNative?.();
      clearInterval(iv);
    };
  }, [sync, refreshInBackground]);

  // While the phone is connected but Orpit isn't answering, keep asking — on a
  // short fuse at first, since the usual cause is a cold start measured in
  // seconds, then backing off. The probe hits an endpoint that never touches
  // the database. The moment it answers, the queue drains.
  useEffect(() => {
    if (connection !== 'unreachable' || !authed) return;
    let wait = 4000;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      if (document.visibilityState !== 'hidden' && (await probeServer())) return; // flips `connection`
      wait = Math.min(wait * 1.6, 30_000);
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, wait);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [connection, authed]);

  // Back online after any kind of outage: send what's waiting straight away.
  useEffect(() => {
    if (online) sync();
  }, [online, sync]);

  // needAccount is defined with navigation, further down; the saves above reach it here.
  const needAccountRef = useRef<() => Promise<void>>(async () => {});

  const settle = useCallback(() => {
    inFlight.current--;
    if (inFlight.current > 0 || !crossed.current) return;
    crossed.current = false;
    // Entries waiting to go out aren't on the server yet: its copy would hide
    // them. The sync that sends them brings the account back anyway.
    if (pendingOps() > 0) return;
    const at = seqRef.current;
    api
      .getState()
      .then((s) => {
        // A save started meanwhile has its own answer coming.
        if (seqRef.current !== at) return;
        setState(s);
        cacheState(s);
      })
      .catch(() => {});
  }, []);

  const mutate = useCallback(
    async (fn: () => Promise<AppState>, toastMsg?: string) => {
      // Takes a sequence number like mutateOpt, so a slow response here can't
      // overwrite a newer one that has already landed.
      const mySeq = ++seqRef.current;
      if (++inFlight.current > 1) crossed.current = true;
      try {
        const s = await fn();
        setState((cur) => (seqRef.current === mySeq ? s : cur));
        // Keep the offline cache current on every accepted write, or reopening
        // without a network would show a stale snapshot.
        cacheState(s);
        // Only an answer that's kept: one superseded leaves the screen as it was.
        if (seqRef.current === mySeq) setCachedOnly(false);
        if (toastMsg) showToast(toastMsg);
      } catch (e) {
        // A queued op isn't a failure — it's a deferred success. There's no
        // optimistic state here, so say plainly that it will appear on sync.
        if (e instanceof OfflineQueuedError) {
          showToast(queuedMessage());
          throw e;
        }
        // Not a failure: something only an account does. Offer one.
        if (e instanceof AccountNeededError) {
          void needAccountRef.current();
          throw e;
        }
        showToast(e instanceof Error ? e.message : t('Something went wrong'));
        throw e;
      } finally {
        settle();
      }
    },
    [showToast, settle]
  );

  const mutateOpt = useCallback(
    async (
      optimistic: (s: AppState) => AppState,
      fn: () => Promise<AppState>,
      toastMsg?: string
    ) => {
      const mySeq = ++seqRef.current;
      const prev = stateRef.current;
      if (++inFlight.current > 1) crossed.current = true;
      // Apply the predicted state immediately for instant feedback, and keep it:
      // an app closed before the server answers opens again with the entry there
      // (it's waiting in the queue, lib/offline).
      setState((cur) => {
        const next = cur ? optimistic(cur) : cur;
        if (next) cacheState(next);
        return next;
      });
      try {
        const s = await fn();
        // Reconcile with the server only if we're still the latest mutation.
        setState((cur) => (seqRef.current === mySeq ? s : cur));
        cacheState(s);
        // Only an answer that's kept: one superseded leaves the screen as it was.
        if (seqRef.current === mySeq) setCachedOnly(false);
        if (toastMsg) showToast(toastMsg);
      } catch (e) {
        // Queued offline: the prediction is what the server will eventually
        // agree with, so keep it on screen and persist it. Rolling back here
        // would make a successful offline log look like it vanished.
        if (e instanceof OfflineQueuedError) {
          setState((cur) => {
            if (cur) cacheState(cur);
            return cur;
          });
          // The pill under the header carries the detail; the toast should
          // still read as the success it is.
          showToast(toastMsg ? `${toastMsg} · ${connectivity() === 'offline' ? t('syncing when online') : t('syncing shortly')}` : queuedMessage());
          throw e;
        }
        // Roll back to the pre-mutation state, unless something newer
        // supersedes it, or another save crossed this one: then the state from
        // before may itself be out of date, and the fetch once they're all back
        // puts the screen right.
        const alone = !crossed.current;
        setState((cur) => {
          if (seqRef.current !== mySeq || !alone) return cur;
          if (prev) cacheState(prev);
          return prev;
        });
        if (e instanceof AccountNeededError) {
          void needAccountRef.current();
          throw e;
        }
        showToast(e instanceof Error ? e.message : t('Something went wrong'));
        throw e;
      } finally {
        settle();
      }
    },
    [showToast, settle]
  );

  // Journal words typed just before the app was closed, and not yet known to be
  // safe: they go back where they were, and on to the server.
  useEffect(() => {
    if (!authed) return;
    for (const { day, entry } of leftDrafts()) {
      const safe = () => dropDraft(day, entry);
      mutateOpt((s) => withEntry(s, day, entry), () => api.saveReflection(day, savedEntry(entry))).then(safe, (e) => e instanceof OfflineQueuedError && safe());
    }
  }, [authed, mutateOpt]);

  const haptic = useCallback(
    (pattern: Pattern = 12) => {
      // Native haptics in the app, navigator.vibrate in a browser (lib/haptics).
      if (state?.profile.haptics) buzz(pattern);
    },
    [state]
  );

  // Where each screen was opened from, so Back returns there: Trends →
  // Workouts → Back is Trends again, not Today. The tabs are roots and
  // start afresh; going to the screen just below on the stack (a list's back
  // arrow naming its parent) steps back rather than piling up a loop.
  const hist = useRef<{ s: Screen; data: any }[]>([]);
  const cur = useRef<{ s: Screen; data: any }>({ s: screen, data: screenData });
  cur.current = { s: screen, data: screenData };
  // With something typed on the page that isn't saved, every way off it (Back,
  // a swipe, a tab, a widget) asks first.
  const [page] = useState(() =>
    pageGuard(
      () => {
        const q = discardQuestion();
        return confirm({ title: q.title, message: q.message, confirmLabel: q.discard, cancelLabel: q.keep, danger: true });
      },
      () => closeConfirm(false)
    )
  );
  const move = useCallback(
    (s: Screen, data: any, stack: () => { s: string; data: unknown }[]) => {
      const to = () => {
        hist.current = stack() as { s: Screen; data: any }[];
        setScreenData(data);
        setScreen(s);
        setSheet(null);
      };
      // The same page again (the widget's "Add expense" while adding one) stays as it is.
      const about = (d: any) => d?.edit?.id ?? d?.id ?? null;
      if (s === cur.current.s && about(data) === about(cur.current.data)) to();
      else page.leave(to);
    },
    [page]
  );
  const go = useCallback((s: Screen, data: any = null) => move(s, data, () => nextHistory(hist.current, cur.current, s)), [move]);
  const jump = useCallback((s: Screen, data: any = null) => move(s, data, () => deepStack(s)), [move]);
  const back = useCallback(
    () =>
      page.leave(() => {
        // A new array rather than pop(): the screen transitions compare the stack
        // before and after to tell a pop from a push.
        const prev = hist.current[hist.current.length - 1];
        hist.current = hist.current.slice(0, -1);
        setScreenData(prev ? prev.data : null);
        setScreen(prev ? prev.s : 'home');
        setSheet(null);
      }),
    [page]
  );
  const open = useCallback(
    (s: SheetKind, data: any = null) =>
      page.after(() => {
        setSheetData(data);
        setSheet(s);
      }),
    [page]
  );
  // Calm, never an error: what it would do, and the way to it. Sign-in comes
  // back here (finishAuth) and brings the phone's entries along.
  const needAccount = useCallback(async () => {
    const yes = await confirm({
      title: t('Back up and sync to use this'),
      message: t('An account keeps a copy of Orpit safe and on your other devices. Everything on this phone comes with you.'),
      // Short, so it fits one line on a 320pt phone in either language; the title says what.
      confirmLabel: t('Continue'),
      cancelLabel: t('Not now'),
      danger: false,
    });
    if (!yes) return;
    setAuthMode('signup');
    go('signin');
  }, [confirm, go]);
  needAccountRef.current = needAccount;
  const closeSheet = useCallback(() => setSheet(null), []);
  // Switching between week, month and year starts from the current one again;
  // "three weeks back" means nothing once you're looking at years.
  const setRange = useCallback((r: Range) => {
    setRangeState(r);
    setRangeOffsetState(0);
  }, []);
  const setRangeOffset = useCallback((n: number) => setRangeOffsetState(Math.max(0, Math.floor(n))), []);

  const value: StoreCtx = {
    ready,
    booting,
    bootError,
    retryBoot: restore,
    authed,
    guest,
    // Never another account's: someone else's copy may wait on this phone.
    guestPending: guestPending && !!state && ownsGuest(state),
    startGuest,
    needAccount,
    addGuestEntries,
    dropGuestEntries,
    state,
    screen,
    screenData,
    tab: owningTab(hist.current, screen),
    history: hist.current,
    sheet,
    sheetData,
    range,
    emptyMode,
    toast,
    authMode,
    setAuthMode,
    go,
    back,
    jump,
    open,
    closeSheet,
    tellPage: page.tell,
    setRange,
    rangeOffset,
    setRangeOffset,
    setEmptyMode,
    showToast,
    toastUndo,
    toastIcon,
    runUndo,
    cachedOnly,
    login,
    signup,
    googleAuth,
    appleAuth,
    resetPassword,
    signOut,
    mutate,
    mutateOpt,
    applyState,
    claimedBadges,
    claimBadge,
    confirm,
    pendingCount,
    online,
    connection,
    isSyncing,
    sync,
    confirmState,
    askPassword,
    passwordState,
    closePassword,
    closeConfirm,
    report,
    openReport,
    openRecap,
    closeReport,
    haptic,
  };

  // What a Focus on the phone hides is asked for everywhere (lib/modules.enabled).
  useSyncExternalStore(onFocus, focusNow);

  // Keep the money formatter in sync with the user's chosen currency.
  setCurrency(state?.profile.currency);

  // Screenshot tours (tools/tour.mjs) drive navigation through this handle.
  // VITE_TOUR is only set for those builds, so a release bundle compiles the
  // whole block away.
  if (import.meta.env.VITE_TOUR) (window as any).__orbit = { go, open, openReport, closeReport, setRange, closeSheet, showToast };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
