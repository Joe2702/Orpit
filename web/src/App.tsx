import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { useSheetDrag } from './lib/sheetDrag';
import { useScreenMotion } from './lib/screenMotion';
import { usePullToRefresh, RING_R } from './lib/pullRefresh';
import { track, flushUsage, setUsageSharing } from './lib/usage';
import { Capacitor } from '@capacitor/core';
import { StoreSnapshot, useStore, type Screen, type SheetKind } from './store';
import { api, API_BASE } from './api';

import { Home } from './screens/Home';
import { Habits } from './screens/Habits';
import { Sleep } from './screens/Sleep';
import { NightPage } from './screens/Night';
import { Finances } from './screens/Finances';
import { HomeEmpty, HabitsEmpty, SleepEmpty, FinancesEmpty } from './screens/Empty';
import { SyncStatus } from './SyncStatus';

import { Chooser } from './sheets/Chooser';
import { MoneyWatcher } from './MoneyWatcher';
import { GymBar, GymWatcher, RestBar } from './GymWatcher';
import { readDraft, useGoing } from './lib/gymStore';
import { nextRoutine } from './lib/training';
import { BadgeWatcher } from './BadgeWatcher';
import { Glyph } from './lib/appIcons';
import { LockScreen } from './LockScreen';
import { lockSupported, lockEnabled, RELOCK_AFTER } from './lib/appLock';
import { SleepSheet } from './sheets/SleepSheet';
import { SleepPlanSheet } from './sheets/SleepPlanSheet';
import { ExpenseSheet } from './sheets/ExpenseSheet';
import { HabitSheet } from './sheets/HabitSheet';
import { EditSheet } from './sheets/EditSheet';
import { syncReminders, scheduleExtras, listenForNotificationActions, scheduleSleep, snoozeDaily, cancelBriefs, type AskedNight } from './lib/notify';
import { OrbitMark } from './OrbitMark';
import { Wordmark } from './Wordmark';
import { syncDue, syncHealth, useHealthOn } from './lib/health';
import { configureSleepWatch, takePhoneNights, usePhoneSleep } from './lib/phoneSleep';
import { configureStepAlerts, milestoneToast, reportSteps, stepPrefs, stepsDue, stepsHabit, syncSteps } from './lib/steps';
import { skinOf, loadSkinFonts, lastSkin, SKIN_KEY } from './lib/skins';
import { ROOTS, backStep, tipsBack, tourBack, sectionOf } from './lib/nav';
import { tourDue } from './lib/quickTour';
import { tipsDue, tipsOn } from './lib/pageTips';
import { whenStill } from './lib/tipRules';
import { TEXT_DEFAULT, applyScale, effectiveScale, lastChoice, lastPhoneScale, phoneScale, rememberChoice, splitScale } from './lib/textScale';
import { plusAction, type PlusAction } from './lib/plus';
import { enabled, focusNow } from './lib/modules';
import { reducedMotion } from './Motion';
import { connectivity, subscribe as subscribeConnectivity, OfflineQueuedError } from './lib/offline';
import { listenForShortcuts, type ShortcutTarget } from './lib/shortcuts';
import { coverOf, paintBars } from './lib/systemBars';
import { dayKey, hm } from './lib/format';
import { askMornings, bedtimeOf, lastNight, nightLine, nightsOnly, sameNight, sleepPrefs, windDownAt } from './lib/nights';
import { setSleeping, SHORTEST, sleepingSince, sleptBetween, useSleepingSince } from './lib/bedtime';
import { useSleepActions } from './lib/sleepActions';
import { updateWidget } from './lib/widget';
import { followFocus, syncPhone } from './lib/phone';
import { ackNativeQueue, applyWidgetQueue, onNativeQueue, takeNativeQueue, type Step } from './lib/widgetQueue';
import { isIOS } from './lib/platform';
import { useNativeBar } from './lib/nativeBar';
import TabLens, { type TabCell } from './TabLens';
import { QuestionBox } from './QuestionBox';
import { HoldMenu } from './HoldMenu';
import { drawn } from './lib/hold';
import { UnsavedContext, discardQuestion } from './lib/unsaved';
import { NativeSheet, overSheet, useNativeQuestion, useNativeSheets, useSheetCover } from './lib/nativeSheet';
import type { AppState, Todo } from './types';
import { noteBankHeard } from './lib/bankSetup';
import { notePay, payRow } from './lib/applePay';
import { ratesFor, syncSms, importBankTexts, removeDeclined, smsEnabled, ensureLiveSms, onSmsArrived, SMS_CHANGED } from './lib/smsSync';
import { num, t, tk, tn } from './i18n';
import { tickBlocked } from './lib/sections';
import { loadFresh } from './lib/freshVersion';
import { keepInvite, waitingInvite } from './lib/friends';
import { askAgain } from './lib/live';
import { InviteLanding } from './screens/friends/InviteLanding';
import { Pressable } from './ui';
import { PasswordDialog } from './PasswordDialog';
import { NetWorthScreen } from './screens/NetWorthCard';
import { fitbitDue, fitbitPending, importedNote, syncFitbit } from './lib/fitbit';

// Screens and sheets that aren't needed to open the app and log something load
// when first used, so a cold start parses less. A few seconds after launch the
// rest are fetched anyway (see warmLazyScreens), so they're instant when
// tapped and, on the website, cached for offline use like everything else.
// The screens go through loadFresh (a tab open across an update reloads into
// the new version); the warm-up doesn't, so it never reloads by itself.
const LOAD = {
  Workouts: () => import('./screens/workouts'),
  FinanceScreens: () => import('./screens/FinanceScreens'),
  Achievements: () => import('./screens/Achievements'),
  Analytics: () => import('./screens/Analytics'),
  Counters: () => import('./screens/Counters'),
  FeedbackInbox: () => import('./screens/FeedbackInbox'),
  ForgotReset: () => import('./screens/ForgotReset'),
  Insights: () => import('./screens/Insights'),
  Intro: () => import('./screens/Intro'),
  QuickTour: () => import('./QuickTour'),
  Partner: () => import('./screens/Partner'),
  PartnerThread: () => import('./screens/PartnerThread'),
  Friends: () => import('./screens/friends/Friends'),
  AddFriends: () => import('./screens/friends/AddFriends'),
  Friend: () => import('./screens/friends/Friend'),
  SharedNotes: () => import('./screens/friends/SharedNotes'),
  SharedNoteEdit: () => import('./screens/friends/SharedNoteEdit'),
  Privacy: () => import('./screens/Privacy'),
  Search: () => import('./screens/Search'),
  Settings: () => import('./screens/Settings'),
  You: () => import('./screens/You'),
  Signin: () => import('./screens/Signin'),
  StoryReport: () => import('./screens/StoryReport'),
  RecapStory: () => import('./screens/RecapStory'),
  VerifyEmail: () => import('./screens/VerifyEmail'),
  WeekReview: () => import('./screens/WeekReview'),
  Notes: () => import('./screens/Notes'),
  PageEditor: () => import('./screens/PageEditor'),
  Reflections: () => import('./screens/Reflections'),
  JournalPage: () => import('./screens/JournalPage'),
  Recap: () => import('./screens/Recap'),
  Welcome: () => import('./screens/Welcome'),
  CatchUpSheet: () => import('./sheets/CatchUpSheet'),
  CategorySheets: () => import('./sheets/CategorySheets'),
  CounterSheets: () => import('./sheets/CounterSheets'),
  FeedbackSheet: () => import('./sheets/FeedbackSheet'),
  FinanceSheets: () => import('./sheets/FinanceSheets'),
  HabitCalendarSheet: () => import('./sheets/HabitCalendarSheet'),
  MilestoneSheet: () => import('./sheets/MilestoneSheet'),
  TodoSheets: () => import('./sheets/TodoSheets'),
  HealthSheet: () => import('./sheets/HealthSheet'),
  StepsSheet: () => import('./sheets/StepsSheet'),
  TimesSheet: () => import('./sheets/TimesSheet'),
  ThemeSheet: () => import('./sheets/ThemeSheet'),
  CurrencySheet: () => import('./sheets/CurrencySheet'),
  Todos: () => import('./screens/Todos'),
  TodoList: () => import('./screens/TodoList'),
  PartnerReportSheet: () => import('./sheets/PartnerReportSheet'),
  FriendShowsSheet: () => import('./sheets/FriendShowsSheet'),
  ShareNoteSheet: () => import('./sheets/ShareNoteSheet'),
  ProfileSheet: () => import('./sheets/ProfileSheet'),
  SmsFoundSheet: () => import('./sheets/SmsFoundSheet'),
  BankAskSheet: () => import('./sheets/BankAskSheet'),
  IosBankSheet: () => import('./sheets/IosBankSheet'),
  ApplePaySheet: () => import('./sheets/ApplePaySheet'),
};
function warmLazyScreens(): void {
  Object.values(LOAD).forEach((load) => load().catch(() => {}));
}
const Workouts = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.Workouts }))));
const WLive = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WLive }))));
const WFinish = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WFinish }))));
const WLog = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WLog }))));
const WSession = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WSession }))));
const WExercises = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WExercises }))));
const WPick = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WPick }))));
const WExercise = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WExercise }))));
const WExerciseEdit = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WExerciseEdit }))));
const WHistory = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WHistory }))));
const WRecords = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WRecords }))));
const WMuscles = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WMuscles }))));
const WRoutines = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WRoutines }))));
const WRoutine = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WRoutine }))));
const WRoutineEdit = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WRoutineEdit }))));
const WPlans = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WPlans }))));
const WPlan = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WPlan }))));
const WBody = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WBody }))));
const WBodyLog = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WBodyLog }))));
const WTools = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WTools }))));
const WSettings = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WSettings }))));
const WImport = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.WImport }))));
const GymMenu = lazy(loadFresh(() => LOAD.Workouts().then((m) => ({ default: m.GymMenu }))));
const FAddTx = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FAddTx }))));
const FTxns = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FTxns }))));
const FBudgets = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FBudgets }))));
const FGoals = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FGoals }))));
const FAccounts = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FAccounts }))));
const FRecurring = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FRecurring }))));
const FCats = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FCats }))));
const FInsights = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FInsights }))));
const FReview = lazy(loadFresh(() => LOAD.FinanceScreens().then((m) => ({ default: m.FReview }))));
const Welcome = lazy(loadFresh(() => LOAD.Welcome().then((m) => ({ default: m.Welcome }))));
const Signin = lazy(loadFresh(() => LOAD.Signin().then((m) => ({ default: m.Signin }))));
const Forgot = lazy(loadFresh(() => LOAD.ForgotReset().then((m) => ({ default: m.Forgot }))));
const Reset = lazy(loadFresh(() => LOAD.ForgotReset().then((m) => ({ default: m.Reset }))));
const Analytics = lazy(loadFresh(() => LOAD.Analytics().then((m) => ({ default: m.Analytics }))));
const Settings = lazy(loadFresh(() => LOAD.Settings().then((m) => ({ default: m.Settings }))));
const You = lazy(loadFresh(() => LOAD.You().then((m) => ({ default: m.You }))));
const Counters = lazy(loadFresh(() => LOAD.Counters().then((m) => ({ default: m.Counters }))));
const Achievements = lazy(loadFresh(() => LOAD.Achievements().then((m) => ({ default: m.Achievements }))));
const FeedbackInbox = lazy(loadFresh(() => LOAD.FeedbackInbox().then((m) => ({ default: m.FeedbackInbox }))));
const Privacy = lazy(loadFresh(() => LOAD.Privacy().then((m) => ({ default: m.Privacy }))));
const Insights = lazy(loadFresh(() => LOAD.Insights().then((m) => ({ default: m.Insights }))));
const Search = lazy(loadFresh(() => LOAD.Search().then((m) => ({ default: m.Search }))));
const VerifyEmail = lazy(loadFresh(() => LOAD.VerifyEmail().then((m) => ({ default: m.VerifyEmail }))));
const RecapStory = lazy(loadFresh(() => LOAD.RecapStory().then((m) => ({ default: m.RecapStory }))));
const StoryReport = lazy(loadFresh(() => LOAD.StoryReport().then((m) => ({ default: m.StoryReport }))));
const Intro = lazy(loadFresh(() => LOAD.Intro().then((m) => ({ default: m.Intro }))));
const QuickTour = lazy(loadFresh(() => LOAD.QuickTour().then((m) => ({ default: m.QuickTour }))));
const PageTips = lazy(loadFresh(() => LOAD.QuickTour().then((m) => ({ default: m.PageTips }))));
const Partner = lazy(loadFresh(() => LOAD.Partner().then((m) => ({ default: m.Partner }))));
const PartnerThread = lazy(loadFresh(() => LOAD.PartnerThread().then((m) => ({ default: m.PartnerThread }))));
const Friends = lazy(loadFresh(() => LOAD.Friends().then((m) => ({ default: m.Friends }))));
const AddFriends = lazy(loadFresh(() => LOAD.AddFriends().then((m) => ({ default: m.AddFriends }))));
const Friend = lazy(loadFresh(() => LOAD.Friend().then((m) => ({ default: m.Friend }))));
const SharedNotes = lazy(loadFresh(() => LOAD.SharedNotes().then((m) => ({ default: m.SharedNotes }))));
const SharedNote = lazy(loadFresh(() => LOAD.SharedNotes().then((m) => ({ default: m.SharedNote }))));
const SharedNoteEdit = lazy(loadFresh(() => LOAD.SharedNoteEdit().then((m) => ({ default: m.SharedNoteEdit }))));
const WeekReview = lazy(loadFresh(() => LOAD.WeekReview().then((m) => ({ default: m.WeekReview }))));
const Notes = lazy(loadFresh(() => LOAD.Notes().then((m) => ({ default: m.Notes }))));
const NotesYear = lazy(loadFresh(() => LOAD.Notes().then((m) => ({ default: m.NotesYear }))));
const NotesMonth = lazy(loadFresh(() => LOAD.Notes().then((m) => ({ default: m.NotesMonth }))));
const PageEditor = lazy(loadFresh(() => LOAD.PageEditor().then((m) => ({ default: m.PageEditor }))));
const Reflections = lazy(loadFresh(() => LOAD.Reflections().then((m) => ({ default: m.Reflections }))));
const JournalPage = lazy(loadFresh(() => LOAD.JournalPage().then((m) => ({ default: m.JournalPage }))));
const Recap = lazy(loadFresh(() => LOAD.Recap().then((m) => ({ default: m.Recap }))));
const CounterSheet = lazy(loadFresh(() => LOAD.CounterSheets().then((m) => ({ default: m.CounterSheet }))));
const CountLogSheet = lazy(loadFresh(() => LOAD.CounterSheets().then((m) => ({ default: m.CountLogSheet }))));
const CountPickSheet = lazy(loadFresh(() => LOAD.CounterSheets().then((m) => ({ default: m.CountPickSheet }))));
const MilestoneSheet = lazy(loadFresh(() => LOAD.MilestoneSheet().then((m) => ({ default: m.MilestoneSheet }))));
const TodoSheet = lazy(loadFresh(() => LOAD.TodoSheets().then((m) => ({ default: m.TodoSheet }))));
const HealthSheet = lazy(loadFresh(() => LOAD.HealthSheet().then((m) => ({ default: m.HealthSheet }))));
const StepsSheet = lazy(loadFresh(() => LOAD.StepsSheet().then((m) => ({ default: m.StepsSheet }))));
const TimesSheet = lazy(loadFresh(() => LOAD.TimesSheet().then((m) => ({ default: m.TimesSheet }))));
const ThemeSheet = lazy(loadFresh(() => LOAD.ThemeSheet().then((m) => ({ default: m.ThemeSheet }))));
const CurrencySheet = lazy(loadFresh(() => LOAD.CurrencySheet().then((m) => ({ default: m.CurrencySheet }))));
const TodoListSheet = lazy(loadFresh(() => LOAD.TodoSheets().then((m) => ({ default: m.TodoListSheet }))));
const Todos = lazy(loadFresh(() => LOAD.Todos().then((m) => ({ default: m.Todos }))));
const TodoList = lazy(loadFresh(() => LOAD.TodoList().then((m) => ({ default: m.TodoList }))));
const AccountSheet = lazy(loadFresh(() => LOAD.FinanceSheets().then((m) => ({ default: m.AccountSheet }))));
const FcatSheet = lazy(loadFresh(() => LOAD.FinanceSheets().then((m) => ({ default: m.FcatSheet }))));
const BudgetSheet = lazy(loadFresh(() => LOAD.FinanceSheets().then((m) => ({ default: m.BudgetSheet }))));
const GoalSheet = lazy(loadFresh(() => LOAD.FinanceSheets().then((m) => ({ default: m.GoalSheet }))));
const RecurringSheet = lazy(loadFresh(() => LOAD.FinanceSheets().then((m) => ({ default: m.RecurringSheet }))));
const SmsFoundSheet = lazy(loadFresh(() => LOAD.SmsFoundSheet().then((m) => ({ default: m.SmsFoundSheet }))));
const BankAskSheet = lazy(loadFresh(() => LOAD.BankAskSheet().then((m) => ({ default: m.BankAskSheet }))));
const ApplePaySheet = lazy(loadFresh(() => LOAD.ApplePaySheet().then((m) => ({ default: m.ApplePaySheet }))));
const IosBankSheet = lazy(loadFresh(() => LOAD.IosBankSheet().then((m) => ({ default: m.IosBankSheet }))));
const WCatsSheet = lazy(loadFresh(() => LOAD.CategorySheets().then((m) => ({ default: m.WCatsSheet }))));
const WCatSheet = lazy(loadFresh(() => LOAD.CategorySheets().then((m) => ({ default: m.WCatSheet }))));
const ProfileSheet = lazy(loadFresh(() => LOAD.ProfileSheet().then((m) => ({ default: m.ProfileSheet }))));
const FeedbackSheet = lazy(loadFresh(() => LOAD.FeedbackSheet().then((m) => ({ default: m.FeedbackSheet }))));
const HabitCalendarSheet = lazy(loadFresh(() => LOAD.HabitCalendarSheet().then((m) => ({ default: m.HabitCalendarSheet }))));
const CatchUpSheet = lazy(loadFresh(() => LOAD.CatchUpSheet().then((m) => ({ default: m.CatchUpSheet }))));
const PartnerReportSheet = lazy(loadFresh(() => LOAD.PartnerReportSheet().then((m) => ({ default: m.PartnerReportSheet }))));
const FriendShowsSheet = lazy(loadFresh(() => LOAD.FriendShowsSheet().then((m) => ({ default: m.FriendShowsSheet }))));
const ShareNoteSheet = lazy(loadFresh(() => LOAD.ShareNoteSheet().then((m) => ({ default: m.ShareNoteSheet }))));


// Screens that keep the tab bar: the tabs and what's pushed under them. The
// rest (forms, sign-in, the intro) take the whole screen.
const APP_SCREENS = ['home', 'workouts', 'wsession', 'wroutines', 'wroutine', 'wexercises', 'wexercise', 'whistory', 'wrecords', 'wmuscles', 'wbody', 'wplans', 'wtools', 'wsettings', 'habits', 'sleep', 'night', 'finances', 'analytics', 'you', 'settings', 'counters', 'achievements', 'todos', 'todolist', 'insights', 'weekreview', 'partner', 'friends', 'addFriends', 'friend', 'sharedNotes', 'search', 'notes', 'notesYear', 'notesMonth', 'reflections', 'recap'];

function CurrentScreen() {
  const { screen, emptyMode } = useStore();
  switch (screen) {
    case 'welcome':
      return <Welcome />;
    case 'signin':
      return <Signin />;
    case 'forgot':
      return <Forgot />;
    case 'reset':
      return <Reset />;
    case 'verify':
      return <VerifyEmail />;
    case 'home':
      return emptyMode ? <HomeEmpty /> : <Home />;
    case 'workouts':
      return <Workouts />;
    case 'wlive':
      return <WLive />;
    case 'wfinish':
      return <WFinish />;
    case 'wlog':
      return <WLog />;
    case 'wsession':
      return <WSession />;
    case 'wexercises':
      return <WExercises />;
    case 'wpick':
      return <WPick />;
    case 'wexercise':
      return <WExercise />;
    case 'wexerciseEdit':
      return <WExerciseEdit />;
    case 'whistory':
      return <WHistory />;
    case 'wrecords':
      return <WRecords />;
    case 'wmuscles':
      return <WMuscles />;
    case 'wroutines':
      return <WRoutines />;
    case 'wroutine':
      return <WRoutine />;
    case 'wroutineEdit':
      return <WRoutineEdit />;
    case 'wplans':
      return <WPlans />;
    case 'wplan':
      return <WPlan />;
    case 'wbody':
      return <WBody />;
    case 'wbodyLog':
      return <WBodyLog />;
    case 'wtools':
      return <WTools />;
    case 'wsettings':
      return <WSettings />;
    case 'wimport':
      return <WImport />;
    case 'habits':
      return emptyMode ? <HabitsEmpty /> : <Habits />;
    case 'sleep':
      return emptyMode ? <SleepEmpty /> : <Sleep />;
    case 'night':
      return <NightPage />;
    case 'finances':
      return emptyMode ? <FinancesEmpty /> : <Finances />;
    case 'analytics':
      return <Analytics />;
    case 'you':
      return <You />;
    case 'settings':
      return <Settings />;
    case 'counters':
      return <Counters />;
    case 'achievements':
      return <Achievements />;
    case 'faddtx':
      return <FAddTx />;
    case 'ftxns':
      return <FTxns />;
    case 'faccounts':
      return <FAccounts />;
    case 'networth':
      return <NetWorthScreen />;
    case 'fcats':
      return <FCats />;
    case 'fbudgets':
      return <FBudgets />;
    case 'fgoals':
      return <FGoals />;
    case 'frecurring':
      return <FRecurring />;
    case 'finsights':
      return <FInsights />;
    case 'freview':
      return <FReview />;
    case 'weekreview':
      return <WeekReview />;
    case 'notes':
      return <Notes />;
    case 'notesYear':
      return <NotesYear />;
    case 'notesMonth':
      return <NotesMonth />;
    case 'page':
      return <PageEditor />;
    case 'reflections':
      return <Reflections />;
    case 'reflect':
      return <JournalPage />;
    case 'recap':
      return <Recap />;
    case 'todos':
      return <Todos />;
    case 'todolist':
      return <TodoList />;
    case 'feedbackInbox':
      return <FeedbackInbox />;
    case 'privacy':
      return <Privacy />;
    case 'insights':
      return <Insights />;
    case 'search':
      return <Search />;
    case 'partner':
      return <Partner />;
    case 'partnerThread':
      return <PartnerThread />;
    case 'friends':
      return <Friends />;
    case 'addFriends':
      return <AddFriends />;
    case 'friend':
      return <Friend />;
    case 'sharedNotes':
      return <SharedNotes />;
    case 'sharedNote':
      return <SharedNote />;
    case 'sharedNoteEdit':
      return <SharedNoteEdit />;
    default:
      return null;
  }
}

// Sheets that open at medium (about half the screen) and pull up to full
// height: long, and read more than filled in, with no Save at the bottom to
// end up out of sight. Catch up is a week of squares for every habit, each
// tap saving itself. (Not Health: its Connect button sits below medium on
// most phones.)
const DETENT_SHEETS = new Set<SheetKind>(['catchup']);

function SheetBody() {
  const { sheet } = useStore();
  switch (sheet) {
    case 'chooser':
      return <Chooser />;
    case 'wmenu':
      return <GymMenu />;
    case 'sleep':
      return <SleepSheet />;
    case 'sleepPlan':
      return <SleepPlanSheet />;
    case 'expense':
      return <ExpenseSheet />;
    case 'habit':
      return <HabitSheet />;
    case 'edit':
      return <EditSheet />;
    case 'wcats':
      return <WCatsSheet />;
    case 'wcat':
      return <WCatSheet />;
    case 'profile':
      return <ProfileSheet />;
    case 'counter':
      return <CounterSheet />;
    case 'milestone':
      return <MilestoneSheet />;
    case 'todo':
      return <TodoSheet />;
    case 'health':
      return <HealthSheet />;
    case 'steps':
      return <StepsSheet />;
    case 'times':
      return <TimesSheet />;
    case 'theme':
      return <ThemeSheet />;
    case 'currency':
      return <CurrencySheet />;
    case 'todolistEdit':
      return <TodoListSheet />;
    case 'countlog':
      return <CountLogSheet />;
    case 'countpick':
      return <CountPickSheet />;
    case 'account':
      return <AccountSheet />;
    case 'fcat':
      return <FcatSheet />;
    case 'budget':
      return <BudgetSheet />;
    case 'goal':
      return <GoalSheet />;
    case 'recurring':
      return <RecurringSheet />;
    case 'feedback':
      return <FeedbackSheet />;
    case 'habitcal':
      return <HabitCalendarSheet />;
    case 'catchup':
      return <CatchUpSheet />;
    case 'partnerReport':
      return <PartnerReportSheet />;
    case 'friendShows':
      return <FriendShowsSheet />;
    case 'shareNote':
      return <ShareNoteSheet />;
    case 'smsFound':
      return <SmsFoundSheet />;
    case 'bankAsk':
      return <BankAskSheet />;
    case 'iosBank':
      return <IosBankSheet />;
    case 'applePay':
      return <ApplePaySheet />;
    default:
      return null;
  }
}

function StatusBar() {
  return (
    <div style={{ height: 54, flex: 'none', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', padding: '0 32px 8px', zIndex: 60 }}>
      <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', letterSpacing: '.01em' }}>9:41</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text)' }}>
        <svg width="18" height="12" style={{ display: 'block', fill: 'currentColor' }}>
          <rect x="0" y="8" width="3" height="4" rx="1" />
          <rect x="5" y="5.5" width="3" height="6.5" rx="1" />
          <rect x="10" y="3" width="3" height="9" rx="1" />
          <rect x="15" y="0" width="3" height="12" rx="1" />
        </svg>
        <svg width="17" height="12" style={{ display: 'block', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }}>
          <path d="M2 4.5a10 10 0 0 1 13 0" />
          <path d="M4.5 7.2a6 6 0 0 1 8 0" />
          <path d="M7 9.8a2.2 2.2 0 0 1 3 0" />
        </svg>
        <div style={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <div style={{ width: 22, height: 11.5, border: '1.4px solid currentColor', borderRadius: 3, padding: 1.4, opacity: 0.9 }}>
            <div style={{ width: '78%', height: '100%', background: 'currentColor', borderRadius: 1 }} />
          </div>
          <div style={{ width: 1.5, height: 4, background: 'currentColor', borderRadius: 2, opacity: 0.5 }} />
        </div>
      </div>
    </div>
  );
}

// The tabs: Today, Money, Trends and You (lib/nav ROOTS, in the same order).
const TABS: { s: Screen; label: string; path: React.ReactNode }[] = [
  {
    s: 'home',
    label: tk('Today'),
    path: (
      <>
        <rect x="3.5" y="5" width="17" height="16" rx="2.5" />
        <path d="M3.5 10h17M8 2.5v4M16 2.5v4" />
      </>
    ),
  },
  { s: 'finances', label: tk('Money'), path: <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18v3M3 7.5V17a2 2 0 0 0 2 2h14v-4M3 7.5V9h16v2h-4a2 2 0 0 0 0 4h4" /> },
  { s: 'analytics', label: tk('Trends'), path: <path d="M4 20V11M10 20V5M16 20v-6M4 20h16" /> },
  {
    s: 'you',
    label: tk('You'),
    path: (
      <>
        <circle cx="12" cy="8" r="3.4" />
        <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
      </>
    ),
  },
];

/** What + is called where it opens one thing, for screen readers. */
function plusLabel(plus: PlusAction): string {
  switch (plus.sheet ?? plus.screen) {
    case 'expense':
      return t('Add transaction');
    case 'todo':
      return t('Add a task');
    case 'wlog':
      return t('Log a workout');
    case 'wroutineEdit':
      return t('New routine');
    case 'wexerciseEdit':
      return t('New exercise');
    case 'wbodyLog':
      return t('Add a measurement');
    case 'sleep':
      return t('Log sleep');
    case 'habit':
      return t('Add a habit');
    default:
      return t('Add an entry');
  }
}

/**
 * The tab bar, in liquid glass: the four tabs in one floating capsule and
 * + in a bubble of its own. The current tab sits on a pill that swells into a
 * magnifying bubble on its way to the next (TabLens). Scrolling down folds the capsule into a
 * single bubble showing where you are, so more of the screen shows; scrolling
 * up, or tapping the bubble, opens it again.
 */
function TabBar({ scroller }: { scroller: React.RefObject<HTMLDivElement | null> }) {
  const { screen, screenData, state, tab: litTab, go, open, haptic } = useStore();
  // Money's tab goes with the Money tracker: switched off in What you track,
  // it leaves the bar, as the tracker leaves everything else.
  const tabs = TABS.filter((x) => x.s !== 'finances' || !state || enabled(state, 'finances'));
  // A screen pushed under a tab keeps that tab lit.
  const slot = tabs.findIndex((x) => x.s === litTab);
  // + knows where it is (lib/plus): Money's composer on Money, a task on To-do.
  const plus: PlusAction = state ? plusAction(state, screen, litTab, screenData) : { sheet: 'chooser', data: null };
  // Folded, the bubble shows the lit tab.
  const shownWhenFolded = slot < 0 ? 0 : slot;
  const [folded, setFolded] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const capsule = useRef<HTMLDivElement>(null);
  const shine = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const [drop, setDrop] = useState<{ x: number; w: number } | null>(null);
  const [cells, setCells] = useState<Omit<TabCell, 'face'>[]>([]);
  // The bubble is out of its pill, and shows the lit tab itself.
  const [out, setOut] = useState(false);
  // Dragging it along the bar, as on the phone's own tab bar: it follows the
  // finger, the tab under it lights, and letting go opens that tab.
  const [dragX, setDragX] = useState<number | null>(null);
  const dragGesture = useRef<{ id: number; x0: number; from: number; on: boolean; over: number; hold: number } | null>(null);
  const justDragged = useRef(false);
  const tabAt = (x: number) => {
    // The tab whose middle is nearest the pill's middle.
    let best = slot < 0 ? 0 : slot;
    let bestD = Infinity;
    tabRefs.current.forEach((el, i) => {
      if (!el) return;
      const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - (x + (drop?.w ?? 0) / 2));
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  };

  const place = React.useCallback(() => {
    const el = slot >= 0 ? tabRefs.current[slot] : null;
    setDrop(el ? { x: el.offsetLeft + 5, w: el.offsetWidth - 10 } : null);
    setCells(tabRefs.current.filter((x): x is HTMLButtonElement => !!x).map((x) => ({ left: x.offsetLeft, width: x.offsetWidth })));
  }, [slot]);
  React.useLayoutEffect(place, [place, folded]);
  useEffect(() => {
    const el = capsule.current;
    if (!el) return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [place]);
  useEffect(() => {
    setFolded(false);
  }, [slot, screen]);

  useEffect(() => {
    const sc = scroller.current;
    if (!sc) return;
    let lastY = sc.scrollTop;
    const onScroll = () => {
      const y = sc.scrollTop;
      // Back restoring where a screen was scrolled to isn't a scroll down.
      if (sc.dataset.navScroll !== undefined) delete sc.dataset.navScroll;
      else if (y > 80 && y > lastY + 6) setFolded(true);
      else if (y < lastY - 6 || y < 24) setFolded(false);
      lastY = y;
      // The light along the rim moves as the page moves under it.
      shine.current?.style.setProperty('--mx', `${((((y * 0.35) % 160) + 160) % 160) - 30}%`);
    };
    sc.addEventListener('scroll', onScroll, { passive: true });
    return () => sc.removeEventListener('scroll', onScroll);
  }, [scroller]);

  // Tapping a tab goes to its root; tapping it again there scrolls to the top.
  const pick = (s: Screen) => () => {
    if (screen === s) scroller.current?.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    else go(s);
  };

  // On an iPhone with Liquid Glass this is Apple's own bar, following this one.
  const bar = useRef<HTMLDivElement>(null);
  useNativeBar(bar, { names: tabs.map((x) => t(x.label)), slot, folded, pick: (i) => tabs[i] && pick(tabs[i].s)() });

  /** The finger is down, wherever on the bar: from here it holds the bubble. */
  const grab = (g: NonNullable<typeof dragGesture.current>, el: HTMLElement) => {
    window.clearTimeout(g.hold);
    g.on = true;
    try {
      el.setPointerCapture(g.id);
    } catch {
      /* already gone */
    }
  };
  const drag = (g: NonNullable<typeof dragGesture.current>, dx: number) => {
    const els = tabRefs.current.filter((el): el is HTMLButtonElement => !!el);
    const ends = [els[0], els[els.length - 1]].map((el) => (el ? el.offsetLeft + 5 : 5));
    const x = Math.max(Math.min(...ends) - 6, Math.min(Math.max(...ends) + 6, g.from + dx));
    const over = tabAt(x);
    if (over !== g.over) {
      g.over = over;
      haptic(4);
    }
    setDragX(x);
  };

  const spring = 'cubic-bezier(.3,1.2,.5,1)';
  const face = (label: string, path: React.ReactNode, active: boolean) => (
    <>
      <svg width="22" height="22" viewBox="0 0 24 24" style={{ flex: 'none', fill: 'none', stroke: 'currentColor', strokeWidth: active ? 2.2 : 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', filter: 'drop-shadow(var(--glass-label-glow))' }} aria-hidden>
        {path}
      </svg>
      {/* Tab labels stop growing at 12px, as iOS's don't follow Dynamic
          Type either: four tabs share about 60px each at 360px, and the
          Arabic "Trends" lost its first letter at the largest sizes. The
          zoom layer still scales them; the root-font layer doesn't. */}
      {!folded && <span style={{ fontSize: 'min(var(--t-cap2), 12px)', fontWeight: active ? 700 : 500, letterSpacing: '.01em', whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
    </>
  );
  const tab = (i: number, label: string, path: React.ReactNode, onClick: () => void) => {
    const active = !out && slot === i;
    const shown = !folded || i === shownWhenFolded;
    return (
      <Pressable
        key={i}
        ref={(el) => {
          tabRefs.current[i] = el;
        }}
        tabIndex={shown ? 0 : -1}
        onClick={onClick}
        className="press92"
        role="tab"
        data-tour={tabs[i].s}
        aria-label={label}
        aria-selected={slot === i}
        aria-hidden={!shown}
        style={{
          flex: shown ? '1 1 0%' : '0 0 0px',
          minWidth: 0,
          overflow: 'hidden',
          opacity: shown ? 1 : 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 4,
          cursor: 'pointer',
          color: active ? 'var(--indigo)' : 'var(--text)',
          textShadow: 'var(--glass-label-glow)',
          // Its colour has no fade: the bubble brings the lit one with it, and
          // fading to it again as the bubble lands was a flash of white.
          transition: `flex .45s ${spring}, opacity .25s`,
        }}
      >
        {face(label, path, active)}
      </Pressable>
    );
  };

  return (
    // The row ignores taps (pointerEvents none) so the space between the
    // capsule and + doesn't block the screen; only the glass is interactive.
    <div ref={bar} className="tab-bar" style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '0 16px calc(16px + var(--tab-lift, 0px))', zIndex: 40, pointerEvents: 'none' }}>
      <div style={{ display: 'flex', alignItems: 'stretch', gap: 8, height: 62 }}>
        <div
          ref={capsule}
          role="tablist"
          onClickCapture={(e) => {
            // Folded, the first tap opens the capsule rather than navigating.
            if (folded) {
              e.stopPropagation();
              setFolded(false);
            }
            // The click a drag ends with isn't a tap on whatever it ended over.
            if (justDragged.current) {
              e.stopPropagation();
              justDragged.current = false;
            }
          }}
          onClick={(e) => {
            // Where the bubble is, the tabs have a hole.
            if (out && !(e.target as HTMLElement).closest('[role=tab]') && drop) {
              const to = tabs[tabAt(e.clientX - e.currentTarget.getBoundingClientRect().left - drop.w / 2)];
              if (to) pick(to.s)();
            }
          }}
          onPointerDown={(e) => {
            // A touch drag ends with no click, so a new press starts clean;
            // otherwise the next tap would be the one swallowed.
            justDragged.current = false;
            if (folded || !drop) return;
            // Pressed off the pill, it comes to sit under the finger.
            const el = e.currentTarget;
            const at = e.clientX - el.getBoundingClientRect().left;
            const held = at >= drop.x && at <= drop.x + drop.w;
            const g = { id: e.pointerId, x0: e.clientX, from: held ? drop.x : at - drop.w / 2, on: false, over: slot, hold: 0 };
            g.hold = window.setTimeout(() => {
              if (dragGesture.current !== g || g.on) return;
              grab(g, el);
              drag(g, 0);
            }, 160);
            dragGesture.current = g;
          }}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            shine.current?.style.setProperty('--mx', `${e.clientX - r.left}px`);
            const g = dragGesture.current;
            if (!g || g.id !== e.pointerId || !drop) return;
            const dx = e.clientX - g.x0;
            if (!g.on && Math.abs(dx) < 8) return;
            if (!g.on) grab(g, e.currentTarget);
            drag(g, dx);
          }}
          onPointerUp={(e) => {
            const g = dragGesture.current;
            dragGesture.current = null;
            window.clearTimeout(g?.hold);
            if (!g || g.id !== e.pointerId || !g.on) return;
            justDragged.current = true;
            setDragX(null);
            const to = tabs[g.over];
            if (to && g.over !== slot) go(to.s);
          }}
          onPointerCancel={() => {
            window.clearTimeout(dragGesture.current?.hold);
            dragGesture.current = null;
            setDragX(null);
          }}
          // The shadow lives here: the glass itself is clipped to its shape.
          style={{ position: 'relative', pointerEvents: 'auto', touchAction: 'none', borderRadius: 31, boxShadow: 'var(--glass-shadow)', flex: folded ? '0 0 62px' : '1 1 0%', minWidth: 62, transition: `flex .45s ${spring}` }}
        >
          {/* Glass layers are siblings, never nested: glass inside glass sees nothing behind. */}
          <div className="glass" data-lens="bar" style={{ position: 'absolute', inset: 0, borderRadius: 31 }} />
          <div
            ref={shine}
            aria-hidden
            style={{ position: 'absolute', inset: 0, borderRadius: 31, pointerEvents: 'none', background: 'radial-gradient(110px 70px at var(--mx, 30%) 10%, var(--glass-shine), transparent 70%)' }}
          />
          {/* The pill goes under the tabs and the bubble over them. */}
          <TabLens x={dragX ?? drop?.x ?? 0} w={drop?.w ?? 0} held={dragX != null} hidden={folded || !drop} under={under} onOut={setOut} cells={cells.flatMap((c, i) => (tabs[i] ? [{ ...c, face: face(t(tabs[i].label), tabs[i].path, true) }] : []))}>
            <div ref={under} style={{ position: 'relative', display: 'flex', height: '100%', borderRadius: 31, overflow: 'hidden' }}>
              {tabs.map((x, i) => tab(i, t(x.label), x.path, pick(x.s)))}
            </div>
          </TabLens>
        </div>
        {/* Add: the primary action, in its own bubble. */}
        <Pressable
          onClick={() => (plus.sheet ? open(plus.sheet, plus.data) : go(plus.screen, plus.data))}
          className="press92"
          aria-label={plusLabel(plus)}
          data-tour="plus"
          style={{ position: 'relative', pointerEvents: 'auto', width: 62, height: 62, flex: 'none', borderRadius: '50%', boxShadow: 'var(--glass-shadow)', marginInlineStart: 'auto', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
        >
          <div className="glass" data-lens="fab" aria-hidden style={{ position: 'absolute', inset: 0, borderRadius: '50%' }} />
          <svg width="24" height="24" viewBox="0 0 24 24" style={{ position: 'relative', fill: 'none', stroke: 'var(--text)', strokeWidth: 2.3, strokeLinecap: 'round', filter: 'drop-shadow(var(--glass-label-glow))' }} aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
        </Pressable>
      </div>
    </div>
  );
}

function Splash({ error, onRetry }: { theme: 'light' | 'dark'; error: boolean; onRetry: () => void }) {
  const apiBase = API_BASE;
  // After a few seconds, explain the wait instead of spinning silently — the
  // free host sleeps, and a blank splash reads as "the app is broken".
  const [slow, setSlow] = useState(false);
  // ...but only blame the server when the phone actually has a connection.
  // Telling someone in airplane mode to wait for a server to wake up is a lie
  // they can't act on, and it's the message they'd stare at the longest.
  const [offline, setOffline] = useState(connectivity() === 'offline');
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000);
    const off = subscribeConnectivity(() => setOffline(connectivity() === 'offline'));
    return () => {
      clearTimeout(t);
      off();
    };
  }, []);
  // The same near-black as the native launch screen and the welcome screen,
  // so opening the app is one continuous dark moment rather than three colours.
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#f0f0f3',
        background: '#0c0c0f',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', animation: 'fadeUp .6s ease' }}>
        {/* The mark from the launcher icon, writing itself again while it
            loads, over the wordmark: the native launch image draws the same two
            at the same sizes (tools/brand/render-icons.mjs), so it hands over
            without a jump. */}
        <OrbitMark size={96} spin={!error} style={{ marginBottom: 32 }} />
        <Wordmark height={40} />

        {error ? (
          <div style={{ textAlign: 'center', marginTop: 16 }}>
            <div style={{ fontSize: 'var(--t-sub)', color: 'rgba(255,255,255,.85)', marginBottom: 16, maxWidth: 270, lineHeight: 1.5 }}>
              {!apiBase
                ? t('This build has no backend address, so it can never reach the server. It needs to be rebuilt with the backend URL.')
                : offline
                  ? t('You\'re offline. Orpit needs a connection the first time you open it on a device. After that it works without one.')
                  : t('Couldn\'t reach the server. It sleeps when unused, so the first open of the day can take up to a minute.')}
            </div>
            {/* Which backend this build actually points at. Without it, a build
                configured with the wrong URL — or none at all — is invisible and
                looks exactly like a server that won't wake up. */}
            <div style={{ fontSize: 'var(--t-cap2)', color: 'rgba(255,255,255,.6)', marginBottom: 16, maxWidth: 280, wordBreak: 'break-all', lineHeight: 1.45 }}>
              {apiBase || t('no backend URL configured')}
            </div>
            <Pressable onClick={onRetry} className="press" style={{ display: 'inline-flex', background: '#f0f0f3', color: '#0c0c0f', height: 46, padding: '0 24px', borderRadius: 'calc(var(--r-md) * var(--sq))', alignItems: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer', boxShadow: '0 10px 24px -10px rgba(0,0,0,.4)' }}>{t('Try again')}</Pressable>
          </div>
        ) : (
          <>
            <div style={{ width: 120, height: 3, borderRadius: 'var(--r-pill)', overflow: 'hidden', marginTop: 24, background: 'rgba(255,255,255,.2)' }}>
              <div style={{ width: '40%', height: '100%', borderRadius: 'var(--r-pill)', background: '#fff', animation: 'loadBar 1.3s ease-in-out infinite' }} />
            </div>
            {slow && (
              <div style={{ fontSize: 'var(--t-foot)', color: 'rgba(255,255,255,.8)', marginTop: 16, maxWidth: 250, textAlign: 'center', lineHeight: 1.5, animation: 'fadeIn .4s ease' }}>
                {offline
                  ? t('You\'re offline. Waiting for a connection.')
                  : t('Waking up the server. This can take about 30 seconds after a quiet spell.')}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function App() {
  const store = useStore();
  const { ready, authed, state, screen, sheet, toast, toastUndo, runUndo, closeSheet, tellPage, open, mutateOpt, booting, bootError, retryBoot, go, back, jump, confirm, confirmState, closeConfirm, passwordState, closePassword, report, closeReport, applyState, showToast, haptic, toastIcon, history } = store;
  // Dark until an account says otherwise: Orpit starts dark, and the
  // theme can be changed in Profile.
  const [localTheme, setLocalTheme] = useState<'light' | 'dark'>('dark');

  // Track the phone's own light/dark setting so "System" can follow it live.
  const [sysDark, setSysDark] = useState<boolean>(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setSysDark(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  // On the native app, make sure the daily reminder is actually scheduled on
  // this device whenever the account has reminders enabled.
  const remOn = authed && state ? !!state.profile.reminders : false;
  const remTime = authed && state ? state.profile.reminderTime || '21:00' : '21:00';
  // How many of today's scheduled habits are still unchecked — the reminder
  // text is built from this so it isn't the same sentence every day.
  const remainingToday = React.useMemo(() => {
    if (!state) return -1;
    const today = dayKey();
    const dow = new Date().getDay();
    const due = state.habits.filter((h) => (/^[01]{7}$/.test(h.days) ? h.days : '1111111')[dow] === '1');
    const done = new Set(state.checkins.filter((c) => c.day === today).map((c) => c.habitId));
    return due.filter((h) => !done.has(h.id)).length;
  }, [state]);
  useEffect(() => {
    if (remOn) syncReminders(true, remTime, remainingToday);
  }, [remOn, remTime, remainingToday]);

  // Per-habit reminders and "bill due tomorrow" nudges.
  const habitsKey = state ? state.habits.map((h) => `${h.id}:${h.reminderTime}:${h.paused}:${h.archived}`).join(',') : '';
  const billsKey = state ? state.recurring.map((r) => `${r.id}:${r.nextTs}:${r.income}`).join(',') : '';
  useEffect(() => {
    if (remOn && state) {
      scheduleExtras(state.habits, state.recurring);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remOn, habitsKey, billsKey]);

  // Winding down before bed, and the morning question. Their own switches, and
  // their own bedtime: a night logged, a goal or a bedtime changed writes them
  // again (lib/nights.ts says when).
  // A phone that notices sleep says how it went itself, so it doesn't ask.
  const phoneSleep = usePhoneSleep().on;
  const sleepPlanKey = React.useMemo(() => {
    if (!state || !enabled(state, 'sleep')) return JSON.stringify({ wind: null, asks: [] });
    const bed = bedtimeOf(state);
    const { lead } = sleepPrefs(state);
    return JSON.stringify({ wind: state.profile.windDown && bed != null ? { ...windDownAt(bed, lead), lead } : null, asks: phoneSleep ? [] : askMornings(state) });
  }, [state, phoneSleep]);
  useEffect(() => {
    if (ready) void scheduleSleep(authed ? JSON.parse(sleepPlanKey) : { wind: null, asks: [] });
  }, [ready, authed, sleepPlanKey]);
  // What Android looks for with Orpit closed (lib/phoneSleep.ts).
  const healthOn = useHealthOn();
  useEffect(() => {
    if (ready) configureSleepWatch(authed && state && enabled(state, 'sleep') ? state : null, JSON.parse(sleepPlanKey).asks);
  }, [ready, authed, !!state, sleepPlanKey, phoneSleep, healthOn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Said good night, and the night has come in some other way (the watch, the
  // form): they're up.
  const sleepActs = useSleepActions();
  const sleeping = useSleepingSince();
  useEffect(() => {
    if (sleeping != null && state && nightsOnly(state.nights).some((n) => n.ts > sleeping + SHORTEST)) setSleeping(null);
  }, [sleeping, state?.nights]); // eslint-disable-line react-hooks/exhaustive-deps

  // The morning brief is gone: its notifications, written up to two weeks
  // ahead by an older Orpit, are taken back so none fires after the update.
  useEffect(() => {
    if (authed) void cancelBriefs();
  }, [authed]);

  // Text size: the phone's, times the in-app choice (lib/textScale.ts), as
  // zoom on the app root up to a 320px-wide layout and the rest through the
  // root font size. The phone's is read again whenever the app comes back,
  // in case it was changed in the phone's settings meanwhile.
  const savedText = authed && state ? state.profile.textScale || 1 : null;
  const textChoice = savedText ?? (authed ? lastChoice() : TEXT_DEFAULT);
  useEffect(() => {
    if (savedText) rememberChoice(savedText);
  }, [savedText]);
  const [phoneText, setPhoneText] = useState(lastPhoneScale);
  useEffect(() => {
    let live = true;
    const read = () => {
      phoneScale().then((s) => live && setPhoneText(s));
    };
    read();
    const onVis = () => document.visibilityState === 'visible' && read();
    document.addEventListener('visibilitychange', onVis);
    let removeNative: (() => void) | undefined;
    import('@capacitor/app')
      .then(({ App }) => App.addListener('appStateChange', ({ isActive }) => isActive && read()))
      .then((h) => {
        if (live) removeNative = () => h.remove();
        else h.remove();
      })
      .catch(() => {
        /* not running natively: visibilitychange covers it */
      });
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVis);
      removeNative?.();
    };
  }, []);
  useEffect(() => {
    const apply = () => {
      const root = document.querySelector('.orbit') as HTMLElement | null;
      // The app's own width: on a desktop it sits in a 390px phone frame
      // (its width set inline); on a phone it fills the window. Read from the
      // style rather than measured, since a measure would include the zoom
      // being set here.
      applyScale(root, document.documentElement, splitScale(effectiveScale(phoneText, textChoice), parseFloat(root?.style.width ?? '') || window.innerWidth));
    };
    apply();
    window.addEventListener('resize', apply);
    return () => window.removeEventListener('resize', apply);
  }, [phoneText, textChoice, authed]);

  // The theme (lib/skins.ts) sets the whole look through data-skin on the
  // root; skins.css does the rest. Some themes are always light or always
  // dark, whatever the Appearance setting says. The last theme is also kept on
  // the phone: it's shown before the account has loaded, so the app doesn't
  // flash Classic, and it stands in if a server that predates themes sends
  // the account back without one.
  const [cachedSkin, setCachedSkin] = useState(lastSkin);
  const savedSkin = state?.profile.skin;
  const skin = skinOf(authed ? (savedSkin ?? cachedSkin) : null);
  useEffect(() => {
    if (!authed || !savedSkin) return;
    setCachedSkin(savedSkin);
    try {
      localStorage.setItem(SKIN_KEY, savedSkin);
    } catch {
      /* private mode: the account still has it */
    }
  }, [savedSkin, authed]);
  useEffect(() => {
    loadSkinFonts(skin.id);
  }, [skin.id]);
  const rawTheme = authed && state ? state.profile.theme : localTheme;
  const theme: 'light' | 'dark' = skin.mode ?? (rawTheme === 'system' ? (sysDark ? 'dark' : 'light') : rawTheme);

  const introShowing = authed && !!state && !state.profile.introDone;

  const setTheme = (t: 'light' | 'dark') => {
    if (authed)
      mutateOpt((s) => ({ ...s, profile: { ...s.profile, theme: t } }), () => api.updateMe({ theme: t }));
    else setLocalTheme(t);
  };

  // On a phone (or installed as a PWA) fill the whole screen like a native app.
  // On a desktop, keep the pretty phone-mockup showcase.
  const [mobile, setMobile] = useState<boolean>(() => detectMobile());
  useEffect(() => {
    const on = () => setMobile(detectMobile());
    window.addEventListener('resize', on);
    const mm = window.matchMedia('(display-mode: standalone)');
    mm.addEventListener?.('change', on);
    return () => {
      window.removeEventListener('resize', on);
      mm.removeEventListener?.('change', on);
    };
  }, []);

  // What shows behind the page wherever the app's own layer doesn't reach:
  // around the bars and rounded corners of a phone, and what iOS paints under
  // the page (WKWebView takes underPageBackgroundColor from it). Left unset,
  // that was the browser's white, which showed as white bands at the top and
  // bottom on an iPhone. It's the page colour of the theme in use, and dark
  // behind the welcome and intro screens, which are dark whatever the theme.
  useEffect(() => {
    if (!mobile) return;
    const darkBehind = theme === 'dark' || !authed || introShowing;
    const root = document.querySelector<HTMLElement>('.orbit');
    const bg = root && (theme === 'dark' || !darkBehind) ? getComputedStyle(root).getPropertyValue('--bg').trim() : '';
    const color = bg || (darkBehind ? '#0c0c0f' : '#f3f3f5');
    document.documentElement.style.backgroundColor = color;
    document.body.style.backgroundColor = color;
  }, [mobile, theme, authed, introShowing, skin.id]);

  const showTabs = APP_SCREENS.includes(screen);
  // A workout going on shows its bar above the tabs; the page makes room for it.
  const going = useGoing();
  const gymBar = showTabs && going.on ? 60 : 0;

  // ---- Pull to refresh ----
  // Only engages at the very top of the list, so it never fights normal
  // scrolling. The pull itself is written straight to the page (lib/pullRefresh).
  const scrollRef = useRef<HTMLDivElement>(null);
  const pullRing = useRef<HTMLDivElement>(null);
  const pullArc = useRef<SVGCircleElement>(null);
  // The listeners go on the page's elements, which only exist once booting is
  // over, and are new ones when the layout switches between phone and mockup.
  const pageKey = `${booting}:${mobile}`;
  const refreshing = usePullToRefresh({
    scroller: scrollRef,
    ring: pullRing,
    arc: pullArc,
    enabled: () => authed,
    // What friends have done isn't in the state: the page on screen asks for it again.
    refresh: async () => {
      const [s] = await Promise.all([api.getState(), askAgain()]);
      applyState(s);
    },
    haptic: () => haptic(10),
    key: pageKey,
  });

  // A Focus on the phone can hide sections ("Hide Money" in Work). A page of
  // one it has just hidden makes way for Today.
  const hiddenNow = focusNow();
  useEffect(followFocus, []);
  useEffect(() => {
    const section = sectionOf(screen);
    if (authed && section && hiddenNow.has(section)) go('home');
  }, [hiddenNow, screen, authed, go]);

  // Keep the home-screen widget's summary current. Writing on every state
  // change is cheap (one small string) and means the value is already correct
  // when the activity refreshes the widget on its way to the background.
  useEffect(() => {
    updateWidget(state);
    // `sleeping`: the Sleep widget counts from good night.
    // The app icon's choices and the phone's search, once a run of changes is over.
    const id = setTimeout(() => syncPhone(state), 1500);
    return () => clearTimeout(id);
  }, [state, hiddenNow, sleeping, healthOn]); // `healthOn`: whether the phone listens for nights

  // ---- Bank messages ----
  // Read the phone's inbox on launch, on every return to the foreground, and
  // when a bank message arrives while the app is open. The inbox keeps the
  // messages, so a scan finds everything since the last one, including what
  // arrived while the phone was off; the native receiver only says when to
  // look. Does nothing at all unless the user turned it on.
  const smsState = React.useRef(state);
  smsState.current = state;
  // Turned on from onboarding or Finances, not only at launch: listen from then.
  const [smsOn, setSmsOn] = useState(smsEnabled());
  useEffect(() => {
    const on = () => setSmsOn(smsEnabled());
    window.addEventListener(SMS_CHANGED, on);
    return () => window.removeEventListener(SMS_CHANGED, on);
  }, []);
  useEffect(() => {
    // Bank messages need an account (the server files them); turning them on asks for one.
    if (!authed || store.guest || !smsOn) return;
    const scan = () => {
      const cur = smsState.current;
      if (!cur) return;
      syncSms(cur, (items) => api.importSms(items), (base) => api.fx(base))
        .then(async (r) => {
          if (r.state) applyState(r.state);
          // Payments read from a message that says it was declined come out.
          const gone = await removeDeclined(r.state || cur, (id) => api.deleteTxn(id));
          if (gone.removed) applyState(gone.state);
          if (r.added > 0) track('sms_import');
          if (gone.removed) showToast(tn(gone.removed, 'Removed a declined payment: the bank said it didn’t go through', 'Removed {n} declined payments: the bank said they didn’t go through'));
          else if (r.added > 0) showToast(tn(r.added, '{n} payment added from your messages', '{n} payments added from your messages'));
        })
        .catch(() => {});
    };
    scan();
    ensureLiveSms();
    const onVisible = () => {
      if (document.visibilityState === 'visible') scan();
    };
    document.addEventListener('visibilitychange', onVisible);
    // The messaging app writes the message to the inbox just after the
    // broadcast that announced it, so give it a moment before reading.
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = onSmsArrived(() => {
      clearTimeout(t);
      t = setTimeout(scan, 2500);
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      stop();
      clearTimeout(t);
    };
  }, [authed, store.guest, smsOn, applyState, showToast]);

  // ---- App lock ----
  // Locked from the start when it's on, and again after a minute away. Short
  // trips (the unlock prompt itself, a permission dialog, a glance at a
  // message) don't count.
  const [locked, setLocked] = useState(() => lockSupported() && lockEnabled());

  // The status and navigation bar icons, matched to what's behind them. On
  // Android 15 and later the bars are transparent and the app draws under
  // them, so with nothing set, light theme showed white clock and battery
  // icons on a light background. Welcome, the tour, the lock and the story
  // reports are dark whatever the theme.
  const cover = coverOf({ locked, intro: introShowing, report: !!report, authed, screen });
  const hiddenAt = useRef<number | null>(null);
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt.current = Date.now();
      else if (lockEnabled() && hiddenAt.current != null && Date.now() - hiddenAt.current > RELOCK_AFTER) setLocked(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // ---- The rest of the app, fetched once the first screen is up ----
  useEffect(() => {
    const t = setTimeout(warmLazyScreens, 2500);
    return () => clearTimeout(t);
  }, []);

  // ---- Usage counts ----
  // An open each time the app comes to the front, and what's been counted sent
  // as it goes to the back (or a few seconds after launch). See lib/usage.
  const shareUsage = state?.profile.shareUsage !== false;
  useEffect(() => {
    setUsageSharing(shareUsage);
  }, [shareUsage]);
  useEffect(() => {
    // Counts go to the account; without one there's nowhere to send them.
    if (!authed || store.guest) return;
    const send = () => flushUsage((day, counts) => api.usage(day, counts as Record<string, number>));
    track('open');
    const first = setTimeout(send, 8000);
    const onVis = () => {
      if (document.visibilityState === 'visible') track('open');
      else send();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearTimeout(first);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [authed, store.guest]);

  // ---- Steps, sleep and workouts from Health Connect ----
  // Quietly, when Orpit opens or comes back to the front: steps every couple
  // of minutes, nights and workouts at most every 15. A failed sync says
  // nothing: the next open tries again, and the health app screen in Profile
  // shows when it last worked.
  const healthBusy = useRef(false);
  const readHealth = useRef(async (_wanted?: boolean) => {});
  readHealth.current = async (wanted = false) => {
    const cur = liveState.current;
    if (!cur || healthBusy.current) return;
    healthBusy.current = true;
    try {
      const noticed = await takePhoneNights();
      if (noticed) applyState(noticed.state);
      const read = syncDue() || wanted ? await syncHealth(noticed?.state ?? cur) : null;
      const r = read ? { ...read, nights: read.nights + (noticed?.nights ?? 0) } : noticed && { ...noticed, workouts: 0 };
      if (!r || !(r.nights || r.workouts)) return;
      applyState(r.state);
      // Last night just in: say how it went, not only that it came.
      const last = lastNight(r.state);
      if (last && last.source && last.hours !== lastNight(cur)?.hours) showToast(t('Last night: {line}', { line: nightLine(r.state, last) }));
      else showToast(t('Imported {what}', { what: [r.nights ? tn(r.nights, 'one night', '{n} nights') : '', r.workouts ? tn(r.workouts, 'one workout', '{n} workouts') : ''].filter(Boolean).join(' · ') }));
    } catch {
      /* the next open tries again */
    } finally {
      healthBusy.current = false;
    }
  };
  const stepsBusy = useRef(false);
  const fitbitBusy = useRef(false);
  useEffect(() => {
    if (!authed) return;
    const run = () => {
      const cur = liveState.current;
      if (!cur || document.visibilityState !== 'visible') return;
      // Steps: every couple of minutes, so the count on screen is current. A
      // quarter of the goal reached since the last look gets a toast here
      // (the phone's notification is for when Orpit is closed).
      if (!stepsBusy.current && stepsDue()) {
        stepsBusy.current = true;
        syncSteps()
          .then(async (r) => {
            if (!r) return;
            applyState(r.state);
            const h = stepsHabit(r.state);
            if (!h?.goal) return;
            const m = await reportSteps(dayKey(), r.today, h.goal);
            const msg = stepPrefs().notify ? milestoneToast(m, r.today, h.goal, (n) => num(n)) : null;
            if (msg) {
              if (m === 100) haptic([14, 70, 28]);
              showToast(msg);
            }
          })
          .catch(() => {})
          .finally(() => {
            stepsBusy.current = false;
          });
      }
      // Fitbit, read through Google by the server (lib/fitbit.ts): at most every half hour.
      if (!fitbitBusy.current && fitbitDue(cur)) {
        fitbitBusy.current = true;
        const signingIn = fitbitPending();
        syncFitbit()
          .then((r) => {
            applyState(r);
            const note = importedNote(r.imported) ?? (signingIn ? t('Fitbit is connected') : null);
            if (note) showToast(note);
          })
          .catch(() => {})
          .finally(() => {
            fitbitBusy.current = false;
          });
      }
      void readHealth.current();
    };
    const first = setTimeout(run, 2500);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearTimeout(first);
      document.removeEventListener('visibilitychange', run);
    };
  }, [authed, applyState, showToast, haptic]);

  // The background step check follows the Steps habit's goal, the language,
  // the notification switch and the sign-in; configureStepAlerts only passes
  // on a change.
  const stepHabit = state ? stepsHabit(state) : undefined;
  useEffect(() => {
    configureStepAlerts(authed ? liveState.current : null);
  }, [authed, stepHabit?.goal, stepHabit?.paused, !!stepHabit]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Reminder action buttons ----
  // "Done" on a habit reminder checks that habit off for today; "Snooze" pushes
  // the nightly nudge out an hour. Both arrive through a listener rather than
  // React state, so `stateRef` is used to read the latest check-ins without
  // making the effect depend on every state change.
  const liveState = useRef(state);
  liveState.current = state;
  // The morning question answered on the notification. The app may only be
  // starting, so the answer waits for the account.
  const [asked, setAsked] = useState<AskedNight | 'change' | null>(null);
  useEffect(() => {
    if (!asked || !ready || !authed || !state) return;
    setAsked(null);
    jump('sleep');
    if (asked === 'change') open('sleep');
    else if (!sameNight(state.nights, asked.ts)) void sleepActs.log(asked, { quick: true });
  }, [asked, ready, authed, !!state]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    return listenForNotificationActions({
      onSnooze: () => snoozeDaily(),
      onSlept: setAsked,
      onChangeSleep: () => setAsked('change'),
      // Under its own tab: the bill reminder opens Recurring with Money behind it.
      onOpen: (screen) => jump(screen as Parameters<typeof jump>[0]),
      onDone: (habitId) => {
        const cur = liveState.current;
        if (!cur) return;
        const today = dayKey();
        // Toggle flips, so check first — acting on an already-checked habit
        // would silently un-check it, the exact opposite of "Done".
        if (cur.checkins.some((c) => c.habitId === habitId && c.day === today)) return;
        if (!cur.habits.some((h) => h.id === habitId)) return; // deleted since
        // Too late to count, with the lock on: say so rather than tick it.
        if (tickBlocked(cur, habitId, today)) {
          showToast(t('This habit’s time has passed'), undefined, 'lock');
          return;
        }
        mutateOpt(
          (st) => ({ ...st, checkins: [...st.checkins, { habitId, day: today }] }),
          () => api.toggleHabit(habitId, today),
          t('Checked off')
        ).catch(() => {});
      },
    });
  }, [mutateOpt, showToast, jump]);

  // ---- Widgets and Siri (iOS) ----
  // What was ticked in the Today widget, or said to Siri, while Orpit was
  // closed waits in the App Group. It's applied on launch, on every return to
  // the front, and as soon as something is queued with the app open, through
  // the same calls as a tap here (lib/widgetQueue.ts), so a guest's entries go
  // into the guest store. Android's widgets only open the app: iOS only.
  const widgetBusy = useRef(false);
  // Asked for again while a run was going (Siri queuing as the app opens):
  // run once more when it ends rather than wait for the next resume.
  const widgetAgain = useRef(false);
  const widgetRun = useRef<(() => void) | null>(null);
  const guestNow = useRef(store.guest);
  guestNow.current = store.guest;
  // The first state from the cache may be out of date (a habit ticked on the
  // website since); habit actions wait for the server's.
  const cachedOnlyNow = useRef(store.cachedOnly);
  cachedOnlyNow.current = store.cachedOnly;
  useEffect(() => {
    if (!authed || !isIOS()) return;
    let live = true;
    // A list made for a task said to Siri when there were none, so the next
    // task in the same run goes into it rather than a second new list.
    let madeList: string | null = null;
    // Each answer is read by the next step at once. The screen only has it a
    // moment later, and a payment and the bank's text about it often wait
    // here together: read against the older state, both would be counted.
    const seen = (s: AppState) => (liveState.current = s);
    // `opId` is the same on every try of an action, so the server applies it
    // once even if the app died before hearing back (lib/widgetQueue.ts).
    const apply = async (step: Exclude<Step, { do: 'skip' }>, opId: string) => {
      const cur = liveState.current;
      if (step.do === 'toggle') {
        const { habitId, day, done } = step;
        // Too late to count, with the habit's lock on: as with a reminder's Done.
        if (done && cur && tickBlocked(cur, habitId, day)) return;
        const others = (s: AppState) => s.checkins.filter((c) => !(c.habitId === habitId && c.day === day));
        // Set, never flipped, so it ends where the widget left it.
        await mutateOpt((s) => ({ ...s, checkins: done ? [...others(s), { habitId, day }] : others(s) }), () => api.setHabit(habitId, day, done, opId));
      } else if (step.do === 'txn') {
        const { body } = step;
        const tmp = { id: `tmp_${body.ts}`, ...body, amount: -body.amount, toAccId: null, adjust: false, photo: false };
        await mutateOpt((s) => ({ ...s, txns: [...s.txns, tmp] }), () => api.addTxn(body, opId).then(seen));
      } else if (step.do === 'sms') {
        // A bank text from the Shortcuts automation: read and saved like one
        // from Android's inbox; the server drops one it already has.
        if (!cur) throw new Error('No state');
        noteBankHeard(step.ts);
        const r = await importBankTexts(cur, [{ sender: step.sender, body: step.text, ts: step.ts }], (items) => api.importSms(items), (base) => api.fx(base));
        if (r.state) applyState(seen(r.state));
      } else if (step.do === 'pay') {
        // An Apple Pay payment: saved like a bank's texts, so the text about
        // it isn't counted again; a guest, who has none, as typed.
        if (!cur) throw new Error('No state');
        const { payment } = step;
        const home = cur.profile.currency || 'EGP';
        const { row, entry } = payRow(cur, payment, await ratesFor(home, [payment.currency ?? home], (base) => api.fx(base)));
        if (!guestNow.current) applyState(seen(await api.importSms([row])));
        else {
          const tmp = { id: `tmp_${entry.ts}`, ...entry, amount: -entry.amount, toAccId: null, adjust: false, photo: false };
          await mutateOpt((s) => ({ ...s, txns: [...s.txns, tmp] }), () => api.addTxn(entry, opId).then(seen));
        }
        notePay(payment);
      } else if (step.do === 'health') {
        if (!cur) throw new Error('No state');
        await readHealth.current(true);
      } else if (step.do === 'bed') {
        setSleeping(step.at);
      } else if (step.do === 'wake') {
        const since = sleepingSince(step.at);
        const slept = since == null ? null : sleptBetween(since, step.at);
        const upNow = () => sleepingSince() === since && setSleeping(null);
        if (!slept) return void upNow();
        const body = { ...slept, asleep: false, note: null, quality: 0, rated: false };
        try {
          await mutateOpt((s) => (sameNight(s.nights, body.ts, body.nap) ? s : { ...s, nights: [...s.nights, { id: `tmp_${body.ts}`, ...body }] }), () => api.addNight(body, opId).then(seen));
        } catch (e) {
          if (e instanceof OfflineQueuedError) upNow();
          throw e;
        }
        upNow();
        showToast(t('Good morning. {time} logged.', { time: hm(slept.hours) }));
      } else {
        let listId = step.listId ?? madeList;
        if (!listId) {
          const st = await api.addTodoList({ name: t('To-do'), color: 'indigo', icon: 'check' });
          applyState(st);
          listId = madeList = st.todoLists[st.todoLists.length - 1]?.id ?? null;
          if (!listId) throw new Error('No list');
        }
        const todo: Todo = { id: `tmp-${Date.now().toString(36)}`, listId, title: step.title, note: null, due: null, doneTs: null, sort: 1e9, ts: Date.now() };
        await mutateOpt((s) => ({ ...s, todos: [...s.todos, todo] }), () => api.addTodo({ listId: todo.listId, title: todo.title }, opId));
      }
    };
    const run = () => {
      if (widgetBusy.current) {
        widgetAgain.current = true;
        return;
      }
      widgetBusy.current = true;
      widgetAgain.current = false;
      applyWidgetQueue({
        take: takeNativeQueue,
        ack: ackNativeQueue,
        state: () => liveState.current,
        fresh: () => !cachedOnlyNow.current,
        // Queued offline is done as far as this queue goes: the offline queue
        // has it now, under the same op id.
        run: (step, opId) => apply(step, opId).catch((e) => {
          if (!(e instanceof OfflineQueuedError)) throw e;
        }),
      })
        .then((changed) => {
          // Ticks were seen being made; entries said to Siri weren't.
          const added = changed.filter((x) => !['toggle', 'bed', 'wake', 'health'].includes(x.do)).length;
          if (added) showToast(tn(added, 'Added {n} entry from Siri and Shortcuts', 'Added {n} entries from Siri and Shortcuts'));
        })
        .catch(() => {})
        .finally(() => {
          widgetBusy.current = false;
          // The latest effect's run: this one may have been replaced meanwhile.
          if (widgetAgain.current) widgetRun.current?.();
        });
    };
    widgetRun.current = run;
    run();
    const onVis = () => document.visibilityState === 'visible' && run();
    document.addEventListener('visibilitychange', onVis);
    const stop = onNativeQueue(run);
    // visibilitychange isn't a reliable resume signal in WKWebView; the app's
    // own is (as for the text size above).
    let removeResume: (() => void) | undefined;
    import('@capacitor/app')
      .then(({ App }) => App.addListener('resume', run))
      .then((h) => {
        if (live) removeResume = () => void h.remove();
        else void h.remove();
      })
      .catch(() => {});
    return () => {
      live = false;
      if (widgetRun.current === run) widgetRun.current = null;
      document.removeEventListener('visibilitychange', onVis);
      stop();
      removeResume?.();
    };
    // store.cachedOnly: run again once the server's state is in, for the
    // habits and payments that waited for it.
  }, [authed, store.cachedOnly, mutateOpt, applyState, showToast]);

  // ---- The sheet: springs up, follows a pull, springs away ----
  // A closed sheet stays on screen while it slides away, showing the store as
  // it was the moment it closed, then unmounts. Opening another mid-slide
  // catches the same panel and brings it back up.
  const [shownSheet, setShownSheet] = useState<SheetKind>(sheet);
  const [leaving, setLeaving] = useState(false);
  // Opened again while sliding away, it starts afresh: the same kind of sheet
  // for another entry mustn't keep the form it showed for the last one.
  const [sheetGen, setSheetGen] = useState(0);
  if (sheet && (sheet !== shownSheet || leaving)) {
    if (leaving) setSheetGen((g) => g + 1);
    setShownSheet(sheet);
    setLeaving(false);
  } else if (!sheet && shownSheet && !leaving) setLeaving(true);
  const openStore = useRef(store);
  if (sheet) openStore.current = store;
  const sheetExited = useCallback(() => {
    setShownSheet(null);
    setLeaving(false);
  }, []);
  const sheetPanel = useRef<HTMLDivElement>(null);
  const sheetBody = useRef<HTMLDivElement>(null);
  const sheetBackdrop = useRef<HTMLDivElement>(null);
  // On an iPhone with Liquid Glass the phone draws the sheet (lib/nativeSheet).
  const { on: nativeSheets, known: sheetsKnown } = useNativeSheets(!shownSheet && !sheet);
  useSheetCover(nativeSheets, locked && authed);
  const detents = !!shownSheet && DETENT_SHEETS.has(shownSheet);
  // A tap outside, a pull down or Back closes it; with something typed in it
  // that isn't saved, only once they've said so (lib/unsaved).
  const [unsaved, setUnsaved] = useState(false);
  const unsavedNow = useRef(false);
  const tellUnsaved = useCallback((v: boolean) => {
    unsavedNow.current = v;
    setUnsaved(v);
  }, []);
  const discarding = useRef(false);
  const dismissSheet = useCallback(() => {
    if (!unsavedNow.current) return closeSheet();
    if (discarding.current) return;
    discarding.current = true;
    const q = discardQuestion();
    void confirm({ title: q.title, message: q.message, confirmLabel: q.discard, cancelLabel: q.keep, danger: true }).then((yes) => {
      discarding.current = false;
      if (yes) closeSheet();
    });
  }, [closeSheet, confirm]);
  // It closed by itself meanwhile (what was being sent has gone): nothing left to ask.
  useEffect(() => {
    if (!sheet && discarding.current) closeConfirm(false);
  }, [sheet, closeConfirm]);
  useSheetDrag(sheetPanel, sheetBody, sheetBackdrop, dismissSheet, !nativeSheets && !!sheet, { detents, stay: unsaved, onExited: sheetExited });
  const sheetContent = (
    <StoreSnapshot key={sheetGen} value={leaving ? openStore.current : store}>
      <UnsavedContext.Provider value={tellUnsaved}>
        <Suspense fallback={null}>
          <SheetBody />
        </Suspense>
      </UnsavedContext.Provider>
    </StoreSnapshot>
  );

  // Questions too: the phone's own box, over the page or over a sheet.
  const question = confirmState && { title: confirmState.title, message: confirmState.message, yes: confirmState.confirmLabel || t('Delete'), no: confirmState.cancelLabel || t('Cancel'), danger: confirmState.danger !== false };
  const nativeQuestion = useNativeQuestion(nativeSheets, question, closeConfirm);

  // ---- Home-screen shortcuts ----
  // A cold start arrives before the session is restored, so the action waits
  // for `ready` rather than firing at a screen that isn't mounted yet, and for
  // the phone to say whether it draws the sheets.
  const [shortcut, setShortcut] = useState<ShortcutTarget | null>(null);
  useEffect(() => {
    return listenForShortcuts(setShortcut);
  }, []);
  useEffect(() => {
    if (!shortcut || !ready || !authed || !sheetsKnown) return;
    setShortcut(null);
    if (shortcut.kind === 'steps') {
      go('home');
      open('steps');
      return;
    }
    if (shortcut.kind === 'sleep') {
      jump('sleep');
      if (shortcut.what === 'bed') sleepActs.goodNight();
      // No good night to count from: the form, at their usual times.
      else if (sleepingSince() == null) open('sleep');
      else sleepActs.awake();
      return;
    }
    if (shortcut.kind === 'fitbit') {
      // Back from Google's sign-in: bring in the last month straight away.
      if (!shortcut.ok || fitbitBusy.current) return;
      fitbitBusy.current = true;
      showToast(t('Fitbit is connected'));
      syncFitbit()
        .then((r) => {
          applyState(r);
          showToast(importedNote(r.imported) ?? t('Fitbit is connected'));
        })
        .catch((e) => showToast(e instanceof Error ? e.message : t('Couldn’t reach Fitbit just now. Try again in a moment.')))
        .finally(() => {
          fitbitBusy.current = false;
        });
      return;
    }
    if (shortcut.kind === 'invite') {
      // A friend's invite link: on to whose it is, once there's an account to connect.
      keepInvite(shortcut.code);
      if (store.guest) void store.needAccount();
      else jump('friends');
      return;
    }
    if (shortcut.kind === 'screen') {
      // Tapping a widget lands on the screen it summarises, under its tab.
      jump(shortcut.screen);
      return;
    }
    if (shortcut.kind === 'start') {
      // The one going on, else today's planned one, begun; else the routines to pick from.
      const planned = nextRoutine(state!);
      if (readDraft('live')) jump('wlive');
      else if (planned?.planned) jump('wlive', { start: { id: planned.routine.id, at: Date.now() } });
      else jump('workouts');
      return;
    }
    if (shortcut.kind === 'item') {
      const { what, id } = shortcut;
      const txn = what === 'txn' ? state!.txns.find((x) => x.id === id) : undefined;
      const todo = what === 'todo' ? state!.todos.find((x) => x.id === id) : undefined;
      if (what === 'note') jump('page', { day: id });
      else if (txn) jump('faddtx', { edit: txn });
      else if (todo) {
        jump('todolist', { id: todo.listId });
        open('todo', { id });
      } else if (what === 'habit' && state!.habits.some((h) => h.id === id)) {
        jump('habits');
        open('habitcal', { habitId: id });
      } else showToast(t('That’s no longer in Orpit'));
      return;
    }
    if (shortcut.action === 'workout') jump('wlog');
    else if (shortcut.action === 'sleep') open('sleep');
    else if (shortcut.action === 'note') jump('page', { day: dayKey(Date.now()) });
    else if (shortcut.action === 'todo') {
      // Without a list there's nowhere to put one yet: the page makes the first.
      if (state!.todoLists.length) open('todo');
      else jump('todos');
    }
    else jump('faddtx'); // expenses use the full add-transaction screen, over Money
  }, [shortcut, ready, authed, sheetsKnown, open, go, jump, applyState, showToast]);
  // An invite opened before there was an account: picked up again once there is one.
  useEffect(() => {
    if (ready && authed && !store.guest && sheetsKnown && !shortcut && waitingInvite()) jump('friends');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authed, store.guest, sheetsKnown]);

  // ---- Android hardware "Back" button handling ----
  // Back should navigate inside the app; only at the top level does it ask
  // "exit Orpit?" — like a real installed app, instead of instantly closing.
  const [exitPrompt, setExitPrompt] = useState(false);
  // The Android app hears the button itself. A browser only has its history, so
  // there an entry is kept armed for Back to land on. That trick fails in the
  // app: the WebView skips an entry added without a touch, so a second Back in
  // a row did nothing.
  const inAndroidApp = Capacitor.getPlatform() === 'android';
  // ---- The quick tour (QuickTour.tsx) ----
  // It points at the app itself, once, the first time Today is open with
  // nothing over it. Something opening meanwhile (a widget, a notification)
  // comes first, and the tour starts again once Today is clear.
  // 'bar' for that one, or the page whose own tips are showing.
  const [touring, setTouring] = useState<'bar' | Screen | null>(null);
  const clear = authed && !introShowing && !locked && !sheet && !shownSheet && !report && !exitPrompt && !confirmState && !passwordState;
  const tourWaits = clear && screen === 'home' && !!state && !store.cachedOnly && tourDue(state.profile, store.guest);
  useEffect(() => {
    if (touring || !tourWaits) return;
    const id = window.setTimeout(() => setTouring('bar'), 700);
    return () => window.clearTimeout(id);
  }, [touring, tourWaits]);
  useEffect(() => {
    if (touring && (!clear || (touring === 'bar' ? !ROOTS.includes(screen) : touring !== screen))) setTouring(null);
  }, [touring, clear, screen]);
  // Each page's own tips (lib/pageTips), the first time it's opened. Someone
  // who has already opened something from it has started without them: theirs
  // wait for the next visit.
  const visit = useRef({ screen, used: false });
  useEffect(() => {
    if (visit.current.screen !== screen) visit.current = { screen, used: false };
    if (sheet || report) visit.current.used = true;
  }, [screen, sheet, report]);
  const tipsWait = clear && !touring && !tourWaits && !!state && !store.cachedOnly && tipsDue(state.profile, screen, store.guest);
  useEffect(() => {
    if (!tipsWait || visit.current.used) return;
    return whenStill(() => {
      if (!tipsOn(screen, scrollRef.current).length) return false;
      setTouring(screen);
      return true;
    });
  }, [tipsWait, screen]);
  // The strips behind the phone's bars dim with the page, not stay bright.
  // The quick tour's dim is as dark as several of a sheet's.
  const dimLayers = cover ? 0 : [sheet, exitPrompt, confirmState, passwordState].filter(Boolean).length + (touring ? 4 : 0);
  useEffect(() => {
    paintBars(theme === 'dark' || !authed || !!cover || !!touring, cover, dimLayers);
  }, [theme, skin.id, authed, cover, booting, dimLayers, touring]);
  const nav = useRef({ booting, screen, sheet, authed, report, locked, exitPrompt, confirmState, passwordState, intro: introShowing, tips: !!touring });
  nav.current = { booting, screen, sheet, authed, report, locked, exitPrompt, confirmState, passwordState, intro: introShowing, tips: !!touring };

  const rootScreens = ['home', 'welcome', 'signin'];

  useEffect(() => {
    // What Back does now. False when a browser should let the next one leave.
    const onBack = (): boolean => {
      if (drawn.close?.()) return true;
      const step = backStep(nav.current);
      // The tour goes back a step of its own; on its first, Back leaves.
      if (step === 'away' || (step === 'tour' && !tourBack.current?.())) {
        if (inAndroidApp) import('@capacitor/app').then(({ App }) => App.minimizeApp()).catch(() => {});
        else window.history.back();
        return false;
      }
      if (step === 'password') closePassword(false);
      else if (step === 'confirm') closeConfirm(false);
      else if (step === 'stay') setExitPrompt(false);
      else if (step === 'tips') tipsBack.current?.();
      else if (step === 'report') closeReport();
      else if (step === 'sheet') dismissSheet();
      else if (step === 'home') go('home');
      else if (step === 'back') back();
      else if (step === 'ask') setExitPrompt(true);
      return step !== 'ask';
    };
    if (inAndroidApp) {
      let live = true;
      let remove: (() => void) | undefined;
      import('@capacitor/app')
        .then(({ App }) => App.addListener('backButton', () => void onBack()))
        .then((h) => {
          if (live) remove = () => void h.remove();
          else void h.remove();
        })
        .catch(() => {});
      return () => {
        live = false;
        remove?.();
      };
    }
    // Seed one history entry so the first Back press is caught, not an instant exit.
    window.history.pushState({ orbit: true }, '');
    const onPop = () => {
      if (onBack()) window.history.pushState({ orbit: true }, ''); // re-arm
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Screens slide in and out like a navigation stack (lib/screenMotion) ----
  const stage = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const paneBg = useRef<HTMLDivElement>(null);
  const belowPane = useRef<HTMLDivElement>(null);
  const abovePane = useRef<HTMLDivElement>(null);
  const screenRef = useScreenMotion({
    stage,
    pane,
    paneBg,
    below: belowPane,
    above: abovePane,
    scroller: scrollRef,
    screen,
    history,
    // A pushed screen with nothing over it. Not where Android's Back asks to
    // leave the app (Sign in over Welcome), so the two never disagree.
    canSwipe: () =>
      history.length > 0 && !ROOTS.includes(screen) && (!rootScreens.includes(screen) || (screen === 'signin' && authed)) && !sheet && !shownSheet && !report && !exitPrompt && !confirmState && !passwordState && !(locked && authed) && !introShowing,
    back,
    haptic: () => haptic(10),
    key: pageKey,
  });

  const cancelExit = () => {
    setExitPrompt(false);
    if (!inAndroidApp) window.history.pushState({ orbit: true }, ''); // re-arm so Back keeps being caught
  };
  const confirmExit = () => {
    setExitPrompt(false);
    if (inAndroidApp) import('@capacitor/app').then(({ App }) => App.exitApp()).catch(() => {});
    else window.history.back(); // no sentinel armed → this leaves the app
  };

  // While restoring a session (esp. waking the free server), show a branded
  // splash instead of a blank page or the login screen.
  if (booting) {
    return <Splash theme={theme} error={bootError} onRetry={retryBoot} />;
  }

  const pill = (active: boolean): React.CSSProperties => ({
    padding: '8px 16px',
    borderRadius: 'var(--r-pill)',
    fontSize: 'var(--t-foot)',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all .2s',
    fontFamily: 'var(--font-ui)',
    border: 'none',
    ...(active ? { background: '#14151A', color: '#fff' } : { background: 'transparent', color: '#3a3b42' }),
  });

  const toastView = toast && (
    <div style={{ position: 'absolute', ...(sheet ? { top: nativeSheets ? 24 : mobile ? 'calc(env(safe-area-inset-top) + 14px)' : 66 } : { bottom: showTabs ? `calc(${92 + gymBar}px + var(--tab-lift, 0px))` : `calc(${screen === 'wlive' && going.resting ? 112 : 24}px + env(safe-area-inset-bottom))` }), pointerEvents: 'none', left: 0, right: 0, marginInline: 'auto', zIndex: 95, color: 'var(--text)', padding: '12px 20px', borderRadius: (toast || '').length > 40 ? 'calc(var(--r-lg) * var(--sq))' : 'var(--r-pill)', fontSize: 'var(--t-sub)', fontWeight: 600, lineHeight: 1.4, animation: 'fadeUp .3s ease', display: 'flex', alignItems: 'center', gap: 8, width: 'max-content', maxWidth: 'calc(100% - 32px)', whiteSpace: 'normal', textShadow: 'var(--glass-label-glow)' }} className={sheet && nativeSheets ? 'glass-strong' : screen === 'page' && !sheet ? 'glass glass-on-paper' : 'glass'} data-lens="toast" role="status" aria-live="polite">
      {toastIcon === 'trophy' ? (
        <Glyph name="trophy" size={18} color="var(--warning)" />
      ) : toastIcon === 'lock' ? (
        <svg width="18" height="18" viewBox="0 0 18 18" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }} aria-hidden>
          <rect x="3.5" y="8" width="11" height="7.5" rx="1.8" />
          <path d="M6 8V6a3 3 0 0 1 6 0v2" />
        </svg>
      ) : null}
      {/* No tick on ordinary messages: one on every toast said nothing
          the words didn't, and read as a success mark on news that
          wasn't one ("Orpit is waking up"). */}
      {toast}
      {toastUndo && (
        <Pressable inline
          onClick={runUndo}
          aria-label={t('Undo')}
          className="hit"
          style={{ pointerEvents: 'auto',marginInlineStart: 4, paddingInlineStart: 12, borderInlineStart: '1px solid var(--border)', fontWeight: 700, color: 'var(--indigo)', cursor: 'pointer' }}
        >
          {t('Undo')}
        </Pressable>
      )}
    </div>
  );

  const appInner = (
    <>
      {!mobile && (
        <div style={{ position: 'absolute', top: 11, left: '50%', transform: 'translateX(-50%)', width: 118, height: 34, background: '#000', borderRadius: 'calc(var(--r-lg) * var(--sq))', zIndex: 80 }} />
      )}

      {!mobile && <StatusBar />}

      {/* The stage clips screens sliding in and out. The pane is the live
          screen and moves as one; the screen it covers or uncovers is a still
          held below or above it (lib/screenMotion). */}
      <div ref={stage} style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div ref={belowPane} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
        <div ref={pane} style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>
          <div ref={paneBg} aria-hidden style={{ position: 'absolute', display: 'none', background: 'var(--app-bg)', pointerEvents: 'none' }} />
          {/* Pages go up and down only: without overflowX, one thing a few
              points too wide lets the whole page slide sideways. */}
          <div
            ref={scrollRef}
            style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', position: 'relative', WebkitOverflowScrolling: 'touch', paddingTop: 'env(safe-area-inset-top)', paddingBottom: showTabs ? `calc(${110 + gymBar}px + var(--tab-lift, 0px))` : 'env(safe-area-inset-bottom)' }}
          >
            {ready && <SyncStatus />}
            {/* Sign in centres itself in the page, and a conversation's box to
                write in sits at its foot, so their wrapper fills the scroller (a percentage min-height alone has no height to fill). */}
            <div key={screen} ref={screenRef} style={screen === 'signin' || screen === 'partnerThread' ? { minHeight: '100%', display: 'flex', flexDirection: 'column' } : undefined}>
              {ready ? (
                <UnsavedContext.Provider value={tellPage}>
                  <Suspense fallback={null}>
                    <CurrentScreen />
                  </Suspense>
                </UnsavedContext.Provider>
              ) : null}
            </div>
          </div>
          {/* Pull to refresh: a ring that fills as the page is pulled, then spins. */}
          <div ref={pullRing} aria-hidden style={{ position: 'absolute', top: 0, insetInline: 0, marginInline: 'auto', width: 28, height: 28, opacity: 0, pointerEvents: 'none' }}>
            <svg width="28" height="28" viewBox="0 0 28 28" style={{ display: 'block', animation: refreshing ? 'orbitSpin .8s linear infinite' : undefined }}>
              <circle
                ref={pullArc}
                cx="14"
                cy="14"
                r={RING_R}
                transform="rotate(-90 14 14)"
                style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2.5, strokeLinecap: 'round', strokeDasharray: 2 * Math.PI * RING_R, strokeDashoffset: 2 * Math.PI * RING_R }}
              />
            </svg>
          </div>
        </div>
        <div ref={abovePane} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
      </div>
      <div aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
        {refreshing ? t('Refreshing…') : ''}
      </div>

      {/* Messages rise from the bottom, just above the tab bar where there is
          one, so Undo is where the thumb already is and nothing covers a
          page's title or back button. Taps go straight through to whatever is
          underneath (a Save button, say) except on Undo itself. With a sheet
          open the bottom is the sheet's, so they show at the top instead: the
          page's, or the sheet's own where the phone draws it. That's over its
          title, so there it's the frosted glass, which hides what's behind.
          The glass is clear; on a Notes page it rises over the paper, which
          is light in every theme, so there it takes the paper's dark ink. */}
      {nativeSheets && sheet ? overSheet(toastView) : toastView}

      {/* Under the status bar, the same: what scrolls up under the clock
          fades into the page colour. Not over the welcome screen's sky. */}
      {mobile && screen !== 'welcome' && <div className="scroll-edge-top" aria-hidden />}
      {/* The scroll edge: what scrolls under the tab bar fades a little into
          the page colour. */}
      {showTabs && <div className="scroll-edge" aria-hidden />}
      {gymBar > 0 && <GymBar />}
      {screen === 'wlive' && <RestBar />}
      {showTabs && <TabBar scroller={scrollRef} />}

      {shownSheet && nativeSheets && (
        <NativeSheet on={!!sheet} steps={detents} stay={unsaved} onTried={dismissSheet} onPulled={closeSheet} onGone={sheetExited}>
          {sheetContent}
        </NativeSheet>
      )}
      {shownSheet && !nativeSheets && (
        // The sheet floats clear of the edges, the way liquid-glass sheets do.
        // Sliding away it's out of reach: taps go to the page, and screen
        // readers no longer see it. The dim behind it isn't blurred: a blur
        // over the whole page costs mid-range phones every frame it moves.
        <div aria-hidden={leaving || undefined} style={{ position: 'absolute', inset: 0, zIndex: 90, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', padding: mobile ? '0 8px calc(8px + env(safe-area-inset-bottom))' : '0 8px 8px', pointerEvents: leaving ? 'none' : undefined }}>
          <div ref={sheetBackdrop} onClick={dismissSheet} style={{ position: 'absolute', inset: 0, background: 'var(--panel-dim)', willChange: 'opacity' }} />
          <div ref={sheetPanel} className="glass-strong glass-panel" data-lens="sheet" style={{ position: 'relative', borderRadius: 'calc(var(--r-sheet) * var(--sq))', maxHeight: '92%', display: 'flex', flexDirection: 'column', willChange: 'transform' }}>
            {/* The handle: pull from here to close, whatever the content's scrolled to.
                A sheet whose title stays put portals it in under the grabber
                (TxnComposer), so it sits on the sheet's own glass. */}
            <div data-sheet-handle="" style={{ flex: 'none', cursor: 'grab' }}>
              <div aria-hidden style={{ display: 'flex', justifyContent: 'center', padding: '4px 0 12px' }}>
                <div style={{ width: 54, height: 4, borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb, var(--text) 30%, transparent)' }} />
              </div>
              <div id="sheet-head" />
            </div>
            <div ref={sheetBody} style={{ overflowY: 'auto', overflowX: 'hidden', touchAction: 'pan-y', overscrollBehavior: 'contain', paddingBottom: 4, borderRadius: '0 0 calc(var(--r-sheet) * var(--sq)) calc(var(--r-sheet) * var(--sq))' }}>
              {sheetContent}
            </div>
          </div>
        </div>
      )}

      {exitPrompt && <QuestionBox z={98} title={t('Exit Orpit?')} message={t('Are you sure you want to close the app?')} yes={t('Exit')} no={t('Stay')} danger answer={(yes) => (yes ? confirmExit() : cancelExit())} />}

      {question && !nativeQuestion && <QuestionBox {...question} answer={closeConfirm} />}

      {(passwordState || nativeSheets) && <PasswordDialog native={nativeSheets} />}
      <HoldMenu />

      <InviteLanding />

      {/* First run: explain the app before asking about reminders. */}
      {locked && authed && <LockScreen onUnlocked={() => setLocked(false)} />}
      {authed && state && !state.profile.introDone && (
        <Suspense fallback={null}>
          <Intro />
        </Suspense>
      )}
      {authed && state && <MoneyWatcher />}
      {authed && state && <GymWatcher />}
      {/* Not over the intro, the quick tour or the lock screen: a badge waits
          until the app is open. Nor from an old offline copy: a badge celebrated on another
          phone would look new until the server answers. */}
      {authed && state && state.profile.introDone && !locked && !store.cachedOnly && !touring && !tourWaits && <BadgeWatcher />}
      {touring && state && (
        <Suspense fallback={null}>
          {touring === 'bar' ? <QuickTour onDone={() => setTouring(null)} /> : <PageTips key={touring} screen={touring} page={scrollRef} onDone={() => setTouring(null)} />}
        </Suspense>
      )}

      {report && state && (
        <Suspense fallback={null}>
          {report.kind === 'recap' ? <RecapStory state={state} year={report.year} month={report.month} haptic={haptic} count={track} onClose={closeReport} /> : <StoryReport kind={report.kind} offset={report.offset} onClose={closeReport} />}
        </Suspense>
      )}
    </>
  );

  // Phone / installed PWA: fill the whole screen, no mockup frame.
  if (mobile) {
    return (
      <div
        className="orbit"
        data-theme={theme}
        data-skin={skin.id}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'var(--app-bg)',
          color: 'var(--text)',
          display: 'flex',
          flexDirection: 'column',
          overscrollBehavior: 'none',
          // The screen runs edge to edge, as the phone's own apps do: what
          // scrolls passes under the status bar at the top and behind the tab
          // bar and home indicator at the bottom. The scroller keeps its first
          // and last lines clear of them (its padding), the top edge fades
          // under the clock (.scroll-edge-top), and the tab bar sits on the
          // bottom inset (the home indicator, Android's gesture or button
          // bar), 16px up where there is none.
          ['--tab-lift' as string]: 'max(0px, calc(env(safe-area-inset-bottom) - 16px))',
        }}
      >
        {appInner}
      </div>
    );
  }

  // Desktop: pretty phone-mockup showcase.
  return (
    <div className="stage">
      <div style={{ display: 'flex', gap: 4, alignItems: 'center', background: 'rgba(255,255,255,.7)', backdropFilter: 'blur(8px)', borderRadius: 'var(--r-pill)', padding: 4, boxShadow: '0 2px 12px rgba(20,21,30,.12)' }}>
        {!skin.mode && (
          <>
            <Pressable aria-pressed={theme === 'light'} onClick={() => setTheme('light')} style={pill(theme === 'light')}>{t('Light')}</Pressable>
            <Pressable aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')} style={pill(theme === 'dark')}>{t('Dark')}</Pressable>
          </>
        )}
        {/* Someone who chose the phone layout on a computer gets back to the desktop site here. */}
        {/* The website shows an account; on this phone's copy alone there's none to show yet. */}
        <Pressable onClick={() => (store.guest ? void store.needAccount() : openDesktopSite())} style={pill(false)}>{t('Desktop site')}</Pressable>
      </div>

      <div style={{ width: 414, height: 868, background: '#08080a', borderRadius: 56, padding: 12, boxShadow: '0 60px 120px -30px rgba(15,16,24,.6), 0 0 0 2px rgba(255,255,255,.05) inset', flex: 'none' }}>
        <div className="orbit" data-theme={theme} data-skin={skin.id} style={{ position: 'relative', width: 390, height: 844, borderRadius: 44, overflow: 'hidden', background: 'var(--app-bg)', display: 'flex', flexDirection: 'column', color: 'var(--text)' }}>
          {appInner}
        </div>
      </div>

      <div style={{ fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 'var(--t-cap2)', color: '#7c808a', letterSpacing: '.04em' }}>
        {t('Orpit · tap anything, it\'s live')}
      </div>
    </div>
  );
}

/** The server sends computers the desktop site unless this cookie says otherwise. */
function openDesktopSite(): void {
  document.cookie = 'orbit_view=desktop; path=/; max-age=31536000; samesite=lax';
  window.location.href = '/';
}

function detectMobile(): boolean {
  if (typeof window === 'undefined') return false;
  // The iPhone app is never the desktop mockup, landscape or not: WKWebView
  // isn't "standalone", and a landscape iPhone is wider than 700.
  if (isIOS()) return true;
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    // iOS Safari standalone flag
    (window.navigator as any).standalone === true;
  return standalone || window.innerWidth < 700;
}
