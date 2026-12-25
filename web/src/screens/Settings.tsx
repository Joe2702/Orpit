import React from 'react';
import { tourHad } from '../lib/quickTour';
import { tipsAfter, tipsHad } from '../lib/tipRules';
import { focusNow } from '../lib/modules';
import { useStore } from '../store';
import { api, setToken } from '../api';
import { ago } from '../lib/format';
import { currencyFlag, currencyName, currencySymbol } from '../lib/currencies';
import { useStartBankTracking } from '../lib/bankTracking';
import { exportStepLabel, useDeleteAccount, useExportData } from '../lib/dataActions';
import { importBackup, readBackupFile } from '../lib/backupFile';
import { setUsageSharing } from '../lib/usage';
import { lockAvailable, lockEnabled, setLockEnabled, unlock } from '../lib/appLock';
import { phoneSearchOn, setPhoneSearch, syncPhone } from '../lib/phone';
import { BackButton, Pressable, SectionLabel, Segmented, toggleTrack, toggleKnob, chip } from '../ui';
import { TEXT_CHOICES, choiceIndex, lastPhoneScale, percent, phoneScale } from '../lib/textScale';
import { IconChevron } from '../icons';
import { useSkin } from '../HabitCheck';
import { deviceTimezone } from '../lib/push';
import { sleepPrefs } from '../lib/nights';
import { enableReminders, disableReminders, updateReminderTime, sendTestNotification, diagnose, requestExactAlarms, isNative, notificationsAllowed, ensureNotificationPermission, type NotifyDiagnostics } from '../lib/notify';
import { Glyph } from '../lib/appIcons';
import { buzz } from '../lib/haptics';
import { isIOS } from '../lib/platform';
import {
  smsSupported,
  smsEnabled,
  smsStatus,
  disableSms,
  rewindSms,
  syncSms,
  smsDiag,
  type SmsDiag,
  type SmsDiagEntry,
} from '../lib/smsSync';
import { num, getDigits, getLang, langPref, setDigits, setLangPref, t, tk, tn } from '../i18n';

export const MODULE_OPTS = [
  { key: 'habits', label: t('Habits'), icon: 'sprout' as const, color: 'area-habits' },
  { key: 'workouts', label: t('Workouts'), icon: 'dumbbell' as const, color: 'area-workouts' },
  { key: 'sleep', label: t('Sleep'), icon: 'bed' as const, color: 'area-sleep' },
  { key: 'finances', label: t('Money'), icon: 'wallet' as const, color: 'area-money' },
  { key: 'counters', label: t('Counters'), icon: 'tally' as const, color: 'area-counters' },
  { key: 'todos', label: t('To-do lists'), icon: 'check' as const, color: 'area-todo' },
];


/** Every preference, one row down from You. */
// The text size steps (lib/textScale TEXT_CHOICES), relative to the phone.
const TEXT_LABELS = [tk('Default'), tk('Large'), tk('Larger'), tk('Largest')];

export function Settings() {
  const { state, go, back, open, mutate, mutateOpt, signOut, showToast, haptic, confirm, askPassword, applyState, guest, needAccount } = useStore();
  const skin = useSkin();
  const profile = state!.profile;
  // The phone's own text size, said beside the picker when it isn't 100%.
  // Read again when the app comes back, as App does, in case it was changed
  // in the phone's settings meanwhile.
  const [phoneText, setPhoneText] = React.useState(() => Math.round(lastPhoneScale() * 100) / 100);
  React.useEffect(() => {
    let live = true;
    const read = () => phoneScale().then((v) => live && setPhoneText(Math.round(v * 100) / 100));
    read();
    const onVis = () => document.visibilityState === 'visible' && read();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Long-press (1.2s) on the version string opens the feedback inbox.
  const holdTimer = React.useRef<ReturnType<typeof setTimeout>>();
  const startHold = () => {
    holdTimer.current = setTimeout(() => {
      haptic();
      go('feedbackInbox');
    }, 1200);
  };
  const cancelHold = () => clearTimeout(holdTimer.current);

  // Theme applies instantly (optimistic), then persists in the background.
  const setTheme = (val: 'light' | 'dark' | 'system') => {
    mutateOpt((s) => ({ ...s, profile: { ...s.profile, theme: val } }), () => api.updateMe({ theme: val }));
  };

  // ---- Bank messages ----
  // Whether the phone has been given permission to read its inbox is per-device
  // by nature: a second phone has its own messages and its own permission.
  const [smsOn, setSmsOn] = React.useState(smsEnabled());
  const startTracking = useStartBankTracking();
  const linkedCount = (state?.accounts || []).filter((a) => (a.smsLinks || []).length).length;
  // Payment alerts need notification permission of their own; someone who
  // turned reminders down would otherwise never see one, and never know why.
  const [alertsOk, setAlertsOk] = React.useState(true);
  React.useEffect(() => {
    if (smsOn) notificationsAllowed().then(setAlertsOk);
  }, [smsOn]);
  const [scanning, setScanning] = React.useState(false);

  const [smsInfo, setSmsInfo] = React.useState<SmsDiag | null>(smsDiag());
  const [diagOpenSms, setDiagOpenSms] = React.useState(false);

  // A bank whose messages Orpit can't read gets fixed by seeing the format.
  // Only ever by choice, one message at a time, and only after showing the
  // user exactly what will be sent: digits and names masked out.
  const [sharedFormats, setSharedFormats] = React.useState<string[]>([]);
  const shareFormat = async (r: SmsDiagEntry) => {
    if (!r.masked || sharedFormats.includes(r.masked)) return;
    const ok = await confirm({
      title: t('Send this format?'),
      message: t('This is exactly what will be sent, with numbers and names hidden, so Orpit can learn to read {sender}:\n\n{masked}', { sender: r.sender, masked: r.masked }),
      confirmLabel: t('Send'),
    });
    if (!ok) return;
    try {
      await api.shareSmsFormat({ sender: r.sender, text: r.masked, reason: r.reason || '' });
      setSharedFormats((x) => [...x, r.masked!]);
      showToast(t('Sent, thank you'));
    } catch {
      showToast(t('Could not send it. Try again later.'));
    }
  };

  const scanMessages = async (announceNothing: boolean) => {
    if (!state) return;
    setScanning(true);
    const r = await syncSms(state, (items) => api.importSms(items), (base) => api.fx(base));
    setScanning(false);
    setSmsInfo(smsDiag());
    if (r.state) applyState(r.state);
    if (r.added > 0) {
      showToast(tn(r.added, '{n} payment added', '{n} payments added'));
    } else if (announceNothing) {
      // "Nothing found" is a real answer and a useful one — silence after a
      // deliberate tap reads as a broken button.
      showToast(r.read > 0 ? t('Already up to date') : t('No new bank messages found'));
    }
  };

  const toggleSms = async () => {
    if (smsOn) {
      disableSms();
      setSmsOn(false);
      showToast(t('Bank messages off'));
      return;
    }
    // The same flow as onboarding and Finances: disclosure, permission, first
    // scan, and a sheet with what it found.
    if (await startTracking()) {
      setSmsOn(true);
      setSmsInfo(smsDiag());
    }
  };

  const importOlder = async () => {
    const ok = await confirm({
      title: t('Import older messages?'),
      message:
        t('Orpit will look back a year for bank messages it has not read yet. Payments already imported will not be added twice.'),
      confirmLabel: t('Import'),
    });
    if (!ok) return;
    rewindSms(365);
    scanMessages(true);
  };

  // The permission can be taken away from outside the app, in Android's own
  // settings, and nothing tells us when that happens. Re-checking on open is
  // what stops the switch from claiming to be on while nothing is being read.
  React.useEffect(() => {
    if (!smsOn) return;
    smsStatus().then((st) => {
      if (!st.granted) {
        disableSms();
        setSmsOn(false);
      }
    });
  }, [smsOn]);

  // App lock, offered only on a phone with a screen lock to ask for. Turning it
  // on asks once first, so it's known to work before it can lock anyone out.
  const [lockOffer, setLockOffer] = React.useState(false);
  const [lockOn, setLockOn] = React.useState(lockEnabled());
  React.useEffect(() => {
    lockAvailable().then(setLockOffer);
  }, []);
  const toggleLock = async () => {
    if (lockOn) {
      setLockEnabled(false);
      setLockOn(false);
      syncPhone(state);
      showToast(t('App lock off'));
      return;
    }
    if (!(await unlock(t('Turn on app lock')))) return;
    setLockEnabled(true);
    setLockOn(true);
    syncPhone(state);
    showToast(t('Orpit will ask to unlock when it opens'));
  };

  // The iPhone's own search. Nothing is in it while App lock is on.
  const [searchOn, setSearchOn] = React.useState(phoneSearchOn);
  const togglePhoneSearch = () => {
    setPhoneSearch(!searchOn);
    setSearchOn(!searchOn);
    syncPhone(state);
  };

  // Usage counts are on unless turned off; turning them off also tells the
  // server to delete what it has.
  const toggleUsage = () => {
    const next = profile.shareUsage === false;
    setUsageSharing(next);
    mutateOpt((s) => ({ ...s, profile: { ...s.profile, shareUsage: next } }), () => api.updateMe({ shareUsage: next }));
  };

  // Turned on again, every page starts over with them.
  const toggleTips = () => {
    const next = profile.tipsOn === false;
    if (next) {
      tipsHad.clear();
      showToast(t('Each page will show its tips again'));
    }
    mutateOpt((s) => ({ ...s, profile: { ...s.profile, ...tipsAfter(s.profile, { tipsOn: next }) } }), () => api.updateMe({ tipsOn: next }));
  };

  const toggle = (key: 'reminders' | 'haptics') => {
    const next = !profile[key];
    if (key === 'haptics' && next) buzz(18);
    mutateOpt((s) => ({ ...s, profile: { ...s.profile, [key]: next } }), () => api.updateMe({ [key]: next }));
  };

  // Turning reminders on asks for notification permission and (native) schedules
  // the on-device daily reminder, or (web) subscribes to push.
  const toggleReminders = async () => {
    const next = !profile.reminders;
    // In a browser, reminders come by web push from the server, so they need an
    // account; the phone app schedules its own.
    if (next && guest && !isNative()) return void needAccount();
    if (next) {
      const time = profile.reminderTime || '21:00';
      await mutate(() => api.updateMe({ reminders: true, reminderTz: deviceTimezone(), reminderTime: time }));
      const st = await enableReminders(time);
      if (st === 'denied') showToast(t('Allow notifications in your phone settings'));
      else if (st === 'ok') showToast(t('Daily reminder on'));
      else if (st === 'unsupported') showToast(t('Reminders not supported on this device'));
      // The check below ran as the switch moved, before anything was
      // scheduled, and said so in red. Look again now that it is.
      if (isNative()) void runDiagnostics(true);
    } else {
      await disableReminders();
      mutate(() => api.updateMe({ reminders: false }));
    }
  };

  const setReminderTime = (t: string) => {
    if (!/^\d{2}:\d{2}$/.test(t)) return;
    mutate(() => api.updateMe({ reminderTime: t, reminderTz: deviceTimezone() }));
    // Reschedule the native reminder to the new time, then show that one as next.
    void updateReminderTime(t).then(() => (isNative() ? runDiagnostics(true) : undefined));
  };

  // "Notifications don't work" has several distinct causes that look identical
  // from inside the app — permission revoked, notifications switched off in
  // system settings, exact alarms blocked so Doze defers everything, or nothing
  // scheduled on this device at all. Rather than guess, show what the OS
  // actually reports.
  //
  // This runs on its own rather than waiting to be asked. Someone whose exact
  // alarms were revoked by a system update has no symptom to notice — reminders
  // just quietly stop — and would never think to go looking for a diagnostics
  // screen. So the app checks, and stays quiet unless there's something to say.
  const [diag, setDiag] = React.useState<NotifyDiagnostics | null>(null);
  const [diagBusy, setDiagBusy] = React.useState(false);
  const [diagOpen, setDiagOpen] = React.useState(false);
  const runDiagnostics = async (silent = false) => {
    if (!silent) setDiagBusy(true);
    try {
      setDiag(await diagnose());
    } finally {
      if (!silent) setDiagBusy(false);
    }
  };

  const remindersOn = profile.reminders;
  React.useEffect(() => {
    if (!isNative() || !remindersOn) {
      setDiag(null);
      setDiagOpen(false);
      return;
    }
    runDiagnostics(true);
  }, [remindersOn]);

  // Green means every check the platform can answer came back fine. `null` is a
  // platform that doesn't expose the setting (exact alarms before Android 12),
  // which is not a problem — only an explicit `false` is.
  const diagHealthy =
    !!diag && diag.permission === 'granted' && diag.enabled !== false && diag.exact !== false && diag.scheduled > 0;
  // Healthy stays collapsed to one line; a problem opens itself.
  const diagShown = !!diag && (diagOpen || !diagHealthy);

  const sendTest = async () => {
    if (guest && !isNative()) return void needAccount();
    const r = await sendTestNotification();
    if (r === 'sent') showToast(t('Test sent. Check your notifications.'));
    else if (r === 'denied') showToast(t('Allow notifications in your phone settings'));
    else if (r === 'none') showToast(t('Turn on reminders first'));
    else showToast(t('Could not send test'));
  };

  // Wipe every entry (habits/workouts/sleep/finances/counters) after a
  // deliberate double confirmation — this can't be undone.
  const resetData = async () => {
    const ok = await confirm({
      title: t('Erase all your data?'),
      message: t('Every workout, night, transaction, habit check-in and counter log will be deleted. This cannot be undone.'),
      confirmLabel: t('Erase everything'),
    });
    if (!ok) return;
    const sure = await confirm({
      title: t('Really sure?'),
      message: t('Consider exporting your data first. There is no way back.'),
      confirmLabel: t('Yes, erase it'),
    });
    if (!sure) return;
    haptic();
    mutate(() => api.reset(), t('All data erased')).catch(() => {});
  };

  // Both also offered on Privacy (lib/dataActions).
  const deleteAccount = useDeleteAccount();
  const exporter = useExportData();

  // Restore from a previously exported JSON file. Additive — never deletes.
  const importData = () => {
    // The import goes into an account; without one, offer to make it.
    if (guest) return void needAccount();
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json,application/zip,.zip';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        // The export zip as it is, or the JSON file inside it.
        const r = await importBackup(readBackupFile(new Uint8Array(await file.arrayBuffer())), api.importData);
        applyState(r.state);
        const said = r.added ? t('Imported {added} items', { added: r.added }) : t('Nothing new to import');
        showToast(r.failed ? `${said} · ${tn(r.failed, '{n} entry couldn’t be read', '{n} entries couldn’t be read')}` : said);
      } catch (e) {
        showToast(e instanceof Error ? e.message : t('That file couldn\'t be read'));
      }
    };
    input.click();
  };

  // Someone who signs in with Google or Apple has no password yet, and can set one.
  const hasPassword = profile.hasPassword !== false;
  const changePassword = async () => {
    const done = await askPassword({
      title: hasPassword ? t('Change password') : t('Set a password'),
      message: hasPassword ? t('Every other phone or browser signed into this account will be signed out.') : t('So you can also sign in with your email.'),
      confirmLabel: t('Save'),
      ask: hasPassword ? 'both' : 'new',
      submit: async ({ current, next }) => {
        const r = await api.changePassword(current, next);
        // The old sign-in stopped working with the old password; this one is new.
        if (r.token) setToken(r.token);
      },
    });
    if (!done) return;
    if (!hasPassword) applyState({ ...state!, profile: { ...state!.profile, hasPassword: true } }, false);
    showToast(hasPassword ? t('Password changed') : t('Password saved'));
  };

  const signOutOthers = async () => {
    if (!(await confirm({
      title: t('Sign out other devices?'),
      message: t('Every other phone or browser signed into this account will be logged out. This device stays signed in.'),
      confirmLabel: t('Sign them out'),
      danger: false,
    }))) return;
    try {
      const r = await api.signOutOthers();
      setToken(r.token);
      showToast(t('Other devices signed out'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('That didn’t go through. Try again.'));
    }
  };

  // A row of choices with the chosen one raised. Changing the language or the
  // digits reloads Orpit once, so every date and label comes back in it.
  const segmented = (label: string, items: [string, boolean, () => void][], marginBottom = 24, keepDigits = false) => (
    <Segmented
      label={label}
      options={items.map(([l]) => ({ value: l, label: l }))}
      value={items.find(([, active]) => active)?.[0] ?? null}
      onChange={(l) => items.find(([x]) => x === l)?.[2]()}
      style={{ marginBottom }}
      keepDigits={keepDigits}
    />
  );

  const themeSeg: [string, 'light' | 'dark' | 'system'][] = [
    [tk('Light'), 'light'],
    [tk('Dark'), 'dark'],
    [tk('System'), 'system'],
  ];

  const manageRow = (
    label: string,
    iconKey: string,
    icon: React.ReactNode,
    onClick: () => void,
    last = false
  ) => (
    <Pressable block
      onClick={onClick}
      className="pressRow"
      style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: last ? 'none' : '1px solid var(--border)', cursor: 'pointer' }}
    >
      <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
        {icon}
      </span>
      <span style={{ flex: 1, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{label}</span>
      <IconChevron />
    </Pressable>
  );

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{t('Settings')}</div>
      </div>

      {/* Grouped the way iOS Settings groups them: how it looks, language and
          region, notifications, then what you track, security, your data and
          help. The profile and the personal parts live on You (screens/You). */}
      <SectionLabel>{t('Theme')}</SectionLabel>
      {/* The whole look; the cards in the sheet are drawn in each theme. */}
      <Pressable block onClick={() => open('theme')} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 16px', marginBottom: 24, background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', cursor: 'pointer' }}>
        <span className="skin-tile" data-skin={skin.id} aria-hidden style={{ width: 42, height: 42, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--app-bg)', color: 'var(--text)', fontFamily: 'var(--font-display)', fontSize: 'var(--t-title2)', borderRadius: 'calc(var(--r-sm) * var(--sq))', boxShadow: 'inset 0 0 0 1px var(--border)' }}>
          Aa
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t(skin.name)}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t(skin.blurb)}</div>
        </div>
        <IconChevron />
      </Pressable>

      <SectionLabel>{t('Appearance')}</SectionLabel>
      {skin.mode ? (
        <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 24, paddingInlineStart: 4, lineHeight: 1.5 }}>
          {skin.mode === 'dark' ? t('{name} is always dark.', { name: t(skin.name) }) : t('{name} is always light.', { name: t(skin.name) })}
        </div>
      ) : (
      <Segmented
        label={t('Appearance')}
        options={themeSeg.map(([label, val]) => ({ value: val, label: t(label) }))}
        value={profile.theme || 'light'}
        onChange={setTheme}
        style={{ marginBottom: 24 }}
      />
      )}

      {/* Relative to the phone's own text size (lib/textScale): Default is a
          step smaller than the rest of the phone, Large matches it, and the
          others are larger. */}
      <SectionLabel>{t('Text size')}</SectionLabel>
      <Segmented
        label={t('Text size')}
        options={TEXT_CHOICES.map((v, i) => ({ value: v, label: t(TEXT_LABELS[i]) }))}
        value={TEXT_CHOICES[choiceIndex(profile.textScale)]}
        onChange={(v) => mutateOpt((st) => ({ ...st, profile: { ...st.profile, textScale: v } }), () => api.updateMe({ textScale: v }))}
        style={{ marginBottom: phoneText === 1 ? 24 : 8 }}
      />
      {phoneText !== 1 && (
        <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 24, paddingInlineStart: 4 }}>
          {t('Your phone: {size}', { size: percent(phoneText) })}
        </div>
      )}

      <SectionLabel>{t('Language')}</SectionLabel>
      {segmented(
        t('Language'),
        [
          [t('Phone setting'), langPref() === 'auto', () => setLangPref('auto')],
          ['English', langPref() === 'en', () => setLangPref('en')],
          ['العربية', langPref() === 'ar', () => setLangPref('ar')],
        ],
        getLang() === 'ar' ? 14 : 24
      )}
      {getLang() === 'ar' && (
        <>
          <SectionLabel>{t('Numbers')}</SectionLabel>
          {segmented(
            t('Numbers'),
            [
              ['123', getDigits() === 'latn', () => setDigits('latn')],
              ['١٢٣', getDigits() === 'arab', () => setDigits('arab')],
            ],
            24,
            true
          )}
        </>
      )}

      {/* Currency is a setting, so it lives with the settings; it used to sit
          at the bottom of the Finances screen, under the transactions. */}
      <SectionLabel>{t('Currency')}</SectionLabel>
      <CurrencyButton code={profile.currency || 'EGP'} onClick={() => open('currency')} />

      <SectionLabel>{t('Notifications and haptics')}</SectionLabel>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 }}>
        <PrefRow
          iconKey="indigo"
          title={t('Daily reminders')}
          sub={t('One reminder a day to log')}
          on={profile.reminders}
          onToggle={toggleReminders}
          icon={
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M9.5 3a4 4 0 0 0-4 4v3l-1.5 2.5h11L13.5 10V7a4 4 0 0 0-4-4ZM7.5 15a2 2 0 0 0 4 0" />
            </svg>
          }
          border
        />
        {profile.reminders && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: '1px solid var(--border)' }}>
            <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
              <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                <circle cx="9.5" cy="10" r="7" />
                <path d="M9.5 6v4l2.5 1.5" />
              </svg>
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Reminder time')}</div>
              <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('End of day works best')}</div>
            </div>
            <input
              type="time"
              aria-label={t('Reminder time')}
              value={profile.reminderTime || '21:00'}
              onChange={(e) => setReminderTime(e.target.value)}
              style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-sm) * var(--sq))', padding: '8px 12px', outline: 'none', fontVariantNumeric: 'tabular-nums' }}
            />
          </div>
        )}
        {profile.reminders && (
          <Pressable block onClick={sendTest} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
            <span style={{ width: 36, flex: 'none' }} />
            <div style={{ flex: 1, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Send a test notification')}</div>
          </Pressable>
        )}
        {isNative() && (
          <Pressable block
            onClick={() => (diag ? setDiagOpen((v) => !v) : runDiagnostics())}
            className="pressRow"
            style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: diagShown ? '1px solid var(--border)' : 'none', cursor: 'pointer' }}
          >
            <span style={{ width: 36, flex: 'none', display: 'flex', justifyContent: 'center' }}>
              {diag && (
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: diagHealthy ? 'var(--success)' : 'var(--danger)' }} />
              )}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: diag && !diagHealthy ? 'var(--danger)' : 'var(--text2)' }}>
                {diagBusy
                  ? t('Checking…')
                  : !diag
                    ? t('Check reminder setup')
                    : diagHealthy
                      ? t('Reminders are set up correctly')
                      : t('Reminders may not arrive')}
              </div>
              {/* When everything is fine, the next scheduled time is the one
                  piece of proof worth showing — it answers the question the
                  panel used to exist for, in one line. */}
              {diag && diagHealthy && diag.nextAt && !diagOpen && (
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('Next: {nextAt}', { nextAt: diag.nextAt })}</div>
              )}
              {diag && !diagHealthy && !diagOpen && (
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{t('Tap to see what needs fixing')}</div>
              )}
            </div>
          </Pressable>
        )}
        {diag && (diagOpen || !diagHealthy) && (
          <div style={{ padding: '16px 16px', background: 'var(--bg)' }}>
            {[
              [t('Permission to notify'), diag.permission === 'granted', diag.permission],
              [t('Enabled in system settings'), diag.enabled !== false, diag.enabled === null ? t('unknown') : diag.enabled ? t('yes') : t('no')],
              // Exact alarms are Android's; an iPhone has nothing to allow.
              ...(isIOS() ? [] : [[t('Exact alarms allowed'), diag.exact !== false, diag.exact === null ? t('unknown') : diag.exact ? t('yes') : t('no')]]),
              [t('Reminders scheduled'), diag.scheduled > 0, String(diag.scheduled)],
            ].map(([label, ok, value]) => (
              <div key={label as string} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: ok ? 'var(--success)' : 'var(--danger)' }} />
                <span style={{ flex: 1, fontSize: 'var(--t-foot)', color: 'var(--text)' }}>{label as string}</span>
                <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{value as string}</span>
              </div>
            ))}
            {diag.nextAt && (
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 8 }}>{t('Next reminder: {nextAt}', { nextAt: diag.nextAt })}</div>
            )}
            {diag.permission !== 'granted' && (
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--danger)', marginTop: 8, lineHeight: 1.5 }}>
                {isIOS()
                  ? t('Notifications are off for Orpit. Open Settings → Notifications → Orpit and allow them, then check again.')
                  : t('Android is blocking notifications for Orpit. Open your phone\'s Settings → Apps → Orpit → Notifications and allow them, then check again.')}
              </div>
            )}
            {diag.permission === 'granted' && diag.exact === false && (
              <Pressable block
                onClick={async () => {
                  await requestExactAlarms();
                  // The one already waiting was set without the permission.
                  await updateReminderTime(profile.reminderTime || '21:00');
                  runDiagnostics();
                }}
                className="press99"
                style={{ marginTop: 8, height: 44, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}
              >
                {t('Allow exact alarms so reminders arrive on time')}
              </Pressable>
            )}
            {diag.permission === 'granted' && diag.enabled !== false && diag.scheduled === 0 && (
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--warning)', marginTop: 8, lineHeight: 1.5 }}>
                {t('Nothing is scheduled. Turn the daily reminder off and on again to re-schedule it.')}
              </div>
            )}
            <Pressable block
              onClick={() => runDiagnostics()}
              className="press99"
              style={{ marginTop: 8, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}
            >
              {diagBusy ? t('Checking…') : t('Check again')}
            </Pressable>
          </div>
        )}
        <PrefRow
          iconKey="indigo"
          title={t('Wind-down reminder')}
          sub={t('{n} min before bed. Set your bedtime in Sleep', { n: num(sleepPrefs(state!).lead) })}
          on={profile.windDown}
          onToggle={async () => {
            // Its own switch now, so it asks the phone itself.
            if (!profile.windDown && isNative() && !(await ensureNotificationPermission())) return showToast(t('Allow notifications for Orpit in your phone’s settings first'));
            mutateOpt(
              (st) => ({ ...st, profile: { ...st.profile, windDown: !profile.windDown } }),
              () => api.updateMe({ windDown: !profile.windDown })
            );
          }}
          icon={
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <path d="M16 10.5A6.5 6.5 0 1 1 7.5 2a5 5 0 0 0 8.5 8.5Z" />
            </svg>
          }
          border
        />
        <PrefRow
          iconKey="indigo"
          title={t('Haptic feedback')}
          sub={t('Vibrate on actions')}
          on={profile.haptics}
          onToggle={() => toggle('haptics')}
          icon={
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M10 2v4M10 14v4M4 10h4M12 10h4" />
            </svg>
          }
        />
      </div>

      {smsSupported() && (
        <>
          <SectionLabel>{t('Bank messages')}</SectionLabel>
          <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 }}>
            <PrefRow
              iconKey="indigo"
              title={t('Import from SMS')}
              sub={t('Bank alerts become transactions as they arrive')}
              on={smsOn}
              onToggle={toggleSms}
              icon={
                <svg width="19" height="19" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                  <path d="M3 5.5h14v9H7l-4 3v-12Z" />
                  <path d="M7 9.5h6M7 12h4" />
                </svg>
              }
              border={smsOn}
            />

            {smsOn && (
              <>
                {!alertsOk && (
                  <Pressable block
                    onClick={() => ensureNotificationPermission().then(setAlertsOk)}
                    className="pressRow"
                    style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                  >
                    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Allow payment alerts')}</div>
                    <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.5 }}>
                      {t('Notifications are off, so a payment your bank tells you about while Orpit is closed won’t show up until you open it.')}
                    </div>
                  </Pressable>
                )}

                {/* No account picker any more: each bank's messages go to that
                    bank's account, made the first time it is seen, so the
                    accounts in Finances are the user's real ones. */}
                <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>
                    {linkedCount ? tn(linkedCount, 'Tracking {n} account', 'Tracking {n} accounts') : t('Accounts are set up for you')}
                  </div>
                  <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5 }}>
                    {t('Each bank, card and wallet gets its own account, with the balance your bank last reported. Transfers between them are counted once, not as spending.')}
                  </div>
                </div>

                <Pressable block
                  onClick={() => !scanning && scanMessages(true)}
                  className="pressRow"
                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                >
                  <span style={{ width: 36, flex: 'none' }} />
                  <div style={{ flex: 1, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>
                    {scanning ? t('Checking…') : t('Check for new messages now')}
                  </div>
                </Pressable>

                <Pressable block
                  onClick={() => !scanning && importOlder()}
                  className="pressRow"
                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}
                >
                  <span style={{ width: 36, flex: 'none' }} />
                  <div style={{ flex: 1, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)' }}>{t('Import the past year')}</div>
                </Pressable>

                {/* What the last scan actually saw. This is the difference between
                    "it doesn't work" and a fixable sentence: a native error, no
                    bank messages found, or bank messages that didn't read as
                    payments each look completely different here. */}
                <Pressable block
                  onClick={() => smsInfo && setDiagOpenSms((v) => !v)}
                  className={smsInfo ? 'pressRow' : undefined}
                  style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', cursor: smsInfo ? 'pointer' : 'default' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)' }}>{t('Last check')}</div>
                    <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>
                      {smsInfo ? ago(smsInfo.at) : t('Not yet')}
                    </div>
                  </div>
                  {smsInfo && (
                    <div style={{ fontSize: 'var(--t-foot)', color: smsInfo.error ? 'var(--danger)' : 'var(--text2)', marginTop: 4, lineHeight: 1.5 }}>
                      {smsInfo.error
                        ? smsInfo.error
                        : [
                            tn(smsInfo.scanned, '{n} message checked', '{n} messages checked'),
                            t('{n} from banks', { n: smsInfo.fromBanks }),
                            t('{n} read as payments', { n: smsInfo.parsed }),
                            t('{n} added', { n: smsInfo.added }),
                          ].join(' · ')}
                    </div>
                  )}
                  {smsInfo && !smsInfo.error && smsInfo.recent.length > 0 && (
                    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', marginTop: 8 }}>
                      {diagOpenSms ? t('Hide recent bank messages') : t('Show recent bank messages')}
                    </div>
                  )}
                </Pressable>
                {diagOpenSms && smsInfo && smsInfo.recent.length > 0 && (
                  <div style={{ padding: '4px 16px 12px', borderBottom: '1px solid var(--border)' }}>
                    {smsInfo.recent.map((r, i) => (
                      <div key={i} style={{ padding: '8px 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontSize: 'var(--t-foot)', fontWeight: 700, color: 'var(--text)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.sender}</span>
                          <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: r.ok ? 'var(--indigo)' : 'var(--text2)', flex: 'none' }}>{t(r.outcome)}</span>
                        </div>
                        <div dir="auto" style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                          {r.snippet}
                        </div>
                        {r.masked && (
                          <Pressable block
                            onClick={() => shareFormat(r)}
                            style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: sharedFormats.includes(r.masked) ? 'var(--text3)' : 'var(--indigo)', marginTop: 4, cursor: 'pointer' }}
                          >
                            {sharedFormats.includes(r.masked) ? t('Sent, thank you') : t('Help Orpit read this bank')}
                          </Pressable>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Said plainly, and said here rather than buried in a policy page:
                this is the permission people are most right to be wary of. */}
            <div style={{ padding: '12px 16px', fontSize: 'var(--t-foot)', lineHeight: 1.55, color: 'var(--text2)' }}>
              {t(
                'Orpit reads only messages from banks and wallets, and only on this phone. The text of your messages is never sent anywhere: it stays on this phone so you can see what each entry was read from. Orpit works out the amount, the shop, the date and which bank on the device, and stores just those. Imported payments are marked SMS so you can check them, and you can edit or delete any of them like anything else.'
              )}
              {/* The keyless rate feeds ask for credit where their rates are used. */}
              <div style={{ marginTop: 8, color: 'var(--text3)' }}>
                {t('Foreign payments are converted with daily rates from')}{' '}
                <a href="https://github.com/fawazahmed0/exchange-api" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
                  currency-api
                </a>{' '}
                {t('and')}{' '}
                <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>
                  Rates By Exchange Rate API
                </a>
                .
              </div>
            </div>
          </div>
        </>
      )}

      <SectionLabel>{t('What you track')}</SectionLabel>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 8 }}>
        {MODULE_OPTS.map((m, i) => {
          const on = !profile.modules || profile.modules.includes(m.key);
          return (
            <div key={m.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: i === MODULE_OPTS.length - 1 ? 'none' : '1px solid var(--border)' }}>
              <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
                <Glyph name={m.icon} size={19} color="var(--text2)" />
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{m.label}</div>
                {on && focusNow().has(m.key) && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4 }}>{t('Hidden by your phone’s Focus')}</div>}
              </div>
              <Pressable
                className="hit"
                onClick={() => {
                  const cur = profile.modules || MODULE_OPTS.map((x) => x.key);
                  const next = on ? cur.filter((k) => k !== m.key) : [...cur, m.key];
                  if (!next.length) {
                    showToast(t('You need at least one'));
                    return;
                  }
                  mutateOpt((st) => ({ ...st, profile: { ...st.profile, modules: next } }), () => api.updateMe({ modules: next }));
                }}
                role="switch"
                aria-checked={on}
                aria-label={m.label}
                style={toggleTrack(on)}
              >
                <div style={toggleKnob(on)} />
              </Pressable>
            </div>
          );
        })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 24, paddingInlineStart: 4, lineHeight: 1.5 }}>
        {t('Hides what you don\'t use. Nothing is deleted.')}
      </div>

      <SectionLabel>{t('Manage')}</SectionLabel>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 }}>
        {manageRow(
          t('Counters'),
          'indigo',
          <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d="M6 3l-.8 13M11 3l-.8 13M3 7h10M2.5 11h10" />
          </svg>,
          () => go('counters')
        )}
        {manageRow(
          t('Habits'),
          'teal',
          <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <circle cx="9.5" cy="9.5" r="7.5" />
            <path d="M6.5 9.5l2 2 4-4" />
          </svg>,
          () => go('habits')
        )}
        {manageRow(
          t('Workout categories'),
          'coral',
          <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d="M5 8v6M8 6v10M14 6v10M17 8v6M8 11h6" />
          </svg>,
          () => open('wcats')
        )}
        {manageRow(
          t('Money'),
          'emerald',
          <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d="M3 6.5h13M3 10h13M6 14h7" />
          </svg>,
          () => go('finances'),
          true
        )}
      </div>

      {/* Without an account there's no password or other devices: only the app lock. */}
      {(lockOffer || isIOS() || !guest) && <SectionLabel>{t('Security')}</SectionLabel>}
      {(lockOffer || isIOS() || !guest) && (
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 }}>
        {lockOffer && (
          <PrefRow
            iconKey="indigo"
            title={t('App lock')}
            sub={isIOS() ? t('Face ID, Touch ID or your passcode to open Orpit') : t('Fingerprint, face or your phone\'s PIN to open Orpit')}
            on={lockOn}
            onToggle={toggleLock}
            icon={
              <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                <path d="M5.5 9h9v7.5h-9zM7.5 9V6.5a2.5 2.5 0 0 1 5 0V9" />
              </svg>
            }
            border={isIOS() || !guest}
          />
        )}
        {isIOS() && (
          <PrefRow
            iconKey="indigo"
            title={t('Show in iPhone search')}
            sub={lockOn ? t('Off while App lock is on') : t('Find your habits, notes and payments from the Home Screen')}
            on={searchOn && !lockOn}
            onToggle={() => (lockOn ? showToast(t('Off while App lock is on')) : togglePhoneSearch())}
            icon={
              <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                <circle cx="8.5" cy="8.5" r="5" />
                <path d="M12.3 12.3L16.5 16.5" />
              </svg>
            }
            border={!guest}
          />
        )}
        {!guest && (
          <>
        <Pressable block onClick={changePassword} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <rect x="4" y="8.5" width="12" height="8" rx="2" />
              <path d="M7 8.5V6a3 3 0 0 1 6 0v2.5" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{hasPassword ? t('Change password') : t('Set a password')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{hasPassword ? t('Signs out your other devices') : t('So you can also sign in with your email.')}</div>
          </div>
          <IconChevron />
        </Pressable>
        <Pressable block onClick={signOutOthers} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <rect x="3" y="4" width="9" height="12" rx="2" />
              <path d="M14 7l3 3-3 3M17 10h-5" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Sign out other devices')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('Keeps you signed in here')}</div>
          </div>
          <IconChevron />
        </Pressable>
          </>
        )}
      </div>
      )}

      <SectionLabel>{t('Data')}</SectionLabel>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 16 }}>
        <PrefRow
          iconKey="indigo"
          title={t('Share usage counts')}
          sub={t('How often features are used, never what you enter')}
          on={profile.shareUsage !== false}
          onToggle={toggleUsage}
          icon={
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <path d="M4 16V9M10 16V4M16 16v-5" />
            </svg>
          }
          border
        />
        <Pressable block onClick={exporter.run} aria-busy={!!exporter.step} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M10 3v9M6.5 8.5L10 12l3.5-3.5M4 14v2h12v-2" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Export data')}</div>
            {/* Says where it is while the file is built, then a toast gives its size. */}
            <div aria-live="polite" style={{ fontSize: 'var(--t-sub)', color: exporter.step ? 'var(--indigo)' : 'var(--text2)', marginTop: 1 }}>
              {exporter.step ? exportStepLabel(exporter.step) : t('A zip with a spreadsheet for each area')}
            </div>
          </div>
          <IconChevron />
        </Pressable>
        <Pressable block onClick={importData} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderTop: '1px solid var(--border)', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <path d="M10 12V3M6.5 6.5L10 3l3.5 3.5M4 14v2h12v-2" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Import data')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('Restore from an exported file')}</div>
          </div>
          <IconChevron />
        </Pressable>
        <Pressable block onClick={resetData} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderTop: '1px solid var(--border)', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--danger)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M4 6h12M8 6V4.5h4V6M6.5 6l.7 10h5.6l.7-10" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--danger)' }}>{t('Reset all data')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('Erase every entry and start fresh')}</div>
          </div>
        </Pressable>
      </div>

      <SectionLabel>{t('Support')}</SectionLabel>
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 }}>
        <Pressable block onClick={() => go('privacy')} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <path d="M10 2.5l6 2.5v5c0 3.4-2.5 6.4-6 7.5-3.5-1.1-6-4.1-6-7.5V5l6-2.5Z" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Privacy')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('What Orpit stores, and what it doesn\'t')}</div>
          </div>
          <IconChevron />
        </Pressable>
        <Pressable block onClick={() => (guest ? void needAccount() : open('feedback'))} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
              <path d="M4 4h12v9H8l-4 3.5V4Z" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Send feedback')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('Ideas, bugs, or suggestions')}</div>
          </div>
          <IconChevron />
        </Pressable>
        {/* The first-run tour, again: shown on this phone only, nothing is reset. */}
        <Pressable block onClick={() => applyState({ ...state!, profile: { ...state!.profile, introDone: false } }, false)} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer', borderTop: '1px solid var(--hairline)' }}>
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <circle cx="10" cy="10" r="7.5" />
              <path d="M8.5 7v6l4.5-3z" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Watch the tour again')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('What Orpit does, in a minute')}</div>
          </div>
          <IconChevron />
        </Pressable>
        {/* The quick tour of the app itself starts by itself on Today (App.tsx). */}
        <Pressable
          block
          onClick={() => {
            tourHad.by = null;
            applyState({ ...state!, profile: { ...state!.profile, tourPhone: false } }, false);
            go('home');
          }}
          className="pressRow"
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer', borderTop: '1px solid var(--hairline)' }}
        >
          <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
            <svg width="19" height="19" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
              <circle cx="10" cy="10" r="3" />
              <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Quick tour')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('Where everything is, in a few taps')}</div>
          </div>
          <IconChevron />
        </Pressable>
        <div style={{ borderTop: '1px solid var(--hairline)' }}>
          <PrefRow
            iconKey="indigo"
            title={t('Page tips')}
            sub={t('A quick pointer the first time you open a page')}
            on={profile.tipsOn !== false}
            onToggle={toggleTips}
            icon={
              <svg width="19" height="19" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                <path d="M7.5 13.6a5 5 0 1 1 5 0v1.6h-5zM8.4 17.6h3.2" />
              </svg>
            }
          />
        </div>
      </div>

      {/* No account to delete or leave yet: Reset all data above clears this phone's entries. */}
      {!guest && (
        <>
      <Pressable block
        onClick={deleteAccount}
        className="press99"
        style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginBottom: 8 }}
      >
        {t('Delete my account')}
      </Pressable>

      <Pressable block
        onClick={signOut}
        className="press99"
        style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer' }}
      >
        <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
          <path d="M8 4H4v11h4M12 13l3-3.5L12 6M15 9.5H7" />
        </svg>
        {t('Sign out')}
      </Pressable>
        </>
      )}
      {/* Long-press the version to reach the (password-protected) feedback inbox. */}
      <div
        onPointerDown={startHold}
        onPointerUp={cancelHold}
        onPointerLeave={cancelHold}
        style={{ textAlign: 'center', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 16, fontFamily: 'var(--font-mono)', userSelect: 'none', cursor: 'default' }}
      >
        {t('Orpit · build {v} · {v2}', { v: __BUILD_ID__, v2: __BUILT_AT__ })}
      </div>
    </div>
  );
}

function PrefRow({
  iconKey,
  title,
  sub,
  on,
  onToggle,
  icon,
  border,
}: {
  iconKey: string;
  title: string;
  sub: string;
  on: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  border?: boolean;
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: border ? '1px solid var(--border)' : 'none' }}>
      <span style={{ width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>
        {icon}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{title}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{sub}</div>
      </div>
      <Pressable className="hit" role="switch" aria-checked={on} aria-label={title} onClick={onToggle} style={toggleTrack(on)}>
        <div style={toggleKnob(on)} />
      </Pressable>
    </div>
  );
}

/**
 * The home currency as a card: its symbol on an accent disc, its name and
 * code, and its flag. Opens the picker with every currency.
 */
function CurrencyButton({ code, onClick }: { code: string; onClick: () => void }) {
  const lang = getLang() === 'ar' ? 'ar' : 'en';
  const sym = currencySymbol(code, lang).trim();
  return (
    <Pressable block
      onClick={onClick}
      aria-label={t('Currency: {name}. Change', { name: currencyName(code, lang) })}
      className="press99"
      style={{ position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', gap: 16, padding: '16px 16px', marginBottom: 24, cursor: 'pointer', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)' }}
    >
      {/* The flag, large and faint, tucked into the far corner. */}
      <span aria-hidden style={{ position: 'absolute', insetInlineEnd: -8, top: -14, fontSize: 84, lineHeight: 1, opacity: 0.12, transform: 'rotate(-12deg)', pointerEvents: 'none' }}>
        {currencyFlag(code)}
      </span>
      <span
        aria-hidden
        style={{
          width: 50,
          height: 50,
          flex: 'none',
          borderRadius: '50%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'radial-gradient(circle at 30% 25%, rgba(255,255,255,.35), transparent 55%), var(--indigo)',
          color: 'var(--on-accent)',
          fontSize: sym.length > 3 ? 'var(--t-foot)' : sym.length > 2 ? 'var(--t-sub)' : 'var(--t-title2)',
          fontWeight: 700,
          letterSpacing: '-.02em',
          boxShadow: '0 8px 18px -8px var(--indigo), inset 0 1px 0 rgba(255,255,255,.3)',
        }}
      >
        {sym}
      </span>
      <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{currencyName(code, lang)}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2 }}>
          <span style={{ direction: 'ltr', unicodeBidi: 'isolate' }}>{code}</span> · {t('Tap to change')}
        </div>
      </div>
      <span aria-hidden style={{ position: 'relative', fontSize: 'var(--t-title1)', lineHeight: 1 }}>{currencyFlag(code)}</span>
      <IconChevron />
    </Pressable>
  );
}
