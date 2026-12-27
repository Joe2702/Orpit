import React from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { BackButton, Pressable, toggleKnob, toggleTrack } from '../ui';
import { setUsageSharing } from '../lib/usage';
import { crashReportsOn, setCrashReports } from '../lib/crash';
import { disableSms, smsEnabled, smsSupported } from '../lib/smsSync';
import { useStartBankTracking } from '../lib/bankTracking';
import { exportStepLabel, useDeleteAccount, useExportData } from '../lib/dataActions';
import { t } from '../i18n';
import { isIOS } from '../lib/platform';

// A short, readable summary of PRIVACY.md, available inside the app (the app
// stores require the policy to be reachable without leaving the product).
//
// People skim, so each card leads with an icon and one bold line, keeps the
// full wording behind "Show more", and carries the switch or button for what
// it describes, so reading about a setting and changing it are one place.

type Key = 'stores' | 'bank' | 'health' | 'friends' | 'why' | 'not' | 'diagnostics' | 'usage' | 'processors' | 'control' | 'security' | 'questions';

const SECTIONS: { key: Key; icon: string; title: string; summary: string; body: string }[] = [
  {
    key: 'stores',
    icon: 'M4 5c0-1.1 2.7-2 6-2s6 .9 6 2-2.7 2-6 2-6-.9-6-2ZM4 5v10c0 1.1 2.7 2 6 2s6-.9 6-2V5M4 10c0 1.1 2.7 2 6 2s6-.9 6-2',
    title: t('What Orpit stores'),
    summary: t('Your account and the entries you make'),
    body: t('Your email and name, a hashed password (never the original), a photo if you add one, and what you put in Orpit: habits, check-ins, workouts, sleep, transactions, receipt photos, budgets, goals, counters, the dates you count from, to-dos, evening reflections and Notes pages. Your settings too, like theme, currency and reminder time. Without an account, your entries stay on this phone.'),
  },
  {
    key: 'bank',
    icon: 'M3 8l7-4 7 4M4.5 8v7M8 8v7M12 8v7M15.5 8v7M3 16h14',
    title: t('Bank messages (optional)'),
    summary: t('Message text stays on this phone'),
    body: isIOS()
      ? t('Apple doesn’t let apps read your messages. If you add Orpit’s automation to the Shortcuts app, it hands Orpit the texts and bank alerts it’s set to look for, or you can paste a message in. The text stays on your iPhone. Only what was read from it is saved to your account: the amount, shop, date, which bank, the last four digits of the card, and the balance the bank reported. Recent bank messages are kept on the phone so you can see where an entry came from. To stop, turn the automation off in Shortcuts.')
      : t('If you turn on Import from SMS, Orpit reads messages from banks and wallets on your phone, never from phone numbers, and ignores one-time passcodes. The text stays on your phone. Only what was read from it is saved to your account: the amount, shop, date, which bank, the last four digits of the card, and the balance the bank reported. Recent bank messages are kept on the phone so you can see where an entry came from. Turn it off here or in Settings.'),
  },
  {
    key: 'health',
    icon: 'M10 16.5S3.5 12.6 3.5 8.2A3.4 3.4 0 0 1 10 6.8a3.4 3.4 0 0 1 6.5 1.4c0 4.4-6.5 8.3-6.5 8.3Z',
    title: t('Steps, sleep and workouts (optional)'),
    summary: t('Read only, and never used for ads'),
    body: isIOS()
      ? t('If you connect Apple Health, Orpit reads your steps, sleep and workouts, with their distance and calories, and only what you allow. They’re saved to your account as your own entries, with steps as one total a day. Orpit never writes to it. If you connect Fitbit, our server keeps the access Google gives it, encrypted, until you disconnect.')
      : t('If you connect Health Connect, Orpit reads your steps, sleep and workouts, with their distance and calories, and only what you allow. They’re saved to your account as your own entries, with steps as one total a day. Orpit never writes to it. If you turn on Notice when I sleep, the phone works out when you slept from its movement and light, and Orpit saves only the times. If you connect Fitbit, our server keeps the access Google gives it, encrypted, until you disconnect.'),
  },
  {
    key: 'friends',
    icon: 'M7.5 9a2.8 2.8 0 1 0 0-5.6A2.8 2.8 0 0 0 7.5 9ZM2.5 16.5c0-2.8 2.2-4.8 5-4.8s5 2 5 4.8M13 9a2.4 2.4 0 1 0-.6-4.7M14.4 11.9c1.9.5 3.1 2.2 3.1 4.6',
    title: t('Friends (optional)'),
    summary: t('Nobody sees anything until you say yes'),
    body: t('If you turn Friends on, people you both agreed to connect with see your name, your photo and the totals you switched on, never money or what you wrote. A partner has settings of their own. A shared note is read only by the friends you pick. If you look in your contacts, their numbers and emails are checked once and not kept. If you let people find you by number, only a scrambled copy and its last three digits are kept, and we don’t check that the number is yours.'),
  },
  {
    key: 'why',
    icon: 'M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M10 9v4M10 6.6h0',
    title: t('Why'),
    summary: t('Only to run the app'),
    body: t('Only to run the app: to sign you in, save and sync your entries across devices, show your statistics and reports, and send the daily reminder if you turn it on.'),
  },
  {
    key: 'not',
    icon: 'M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M5.4 5.4l9.2 9.2',
    title: t('What Orpit does NOT do'),
    summary: t('No ads, no trackers, never sold'),
    body: t('No advertising or third-party analytics SDKs. No location tracking. No access to your contacts, photos or other apps, except what you choose to give it. Your data is never sold or shared with advertisers.'),
  },
  {
    key: 'diagnostics',
    icon: 'M3 10h3l2-4 4 8 2-4h3',
    title: t('Diagnostics'),
    summary: t('Crash reports, with emails and numbers removed'),
    body: t('If the app hits an unexpected error, it sends the error text, where in the code it happened, the build number and your device’s browser and system version, so the bug can be fixed. If you’re signed in, it’s linked to your account so we can follow up. Emails, numbers of 4 digits or more, quoted text and the details in web addresses are removed before it leaves your phone. It isn’t used to track you. Turn it off here and nothing is sent. Reports are deleted after 90 days.'),
  },
  {
    key: 'usage',
    icon: 'M4 16V9M10 16V4M16 16v-5',
    title: t('Usage counts'),
    summary: t('How often features are used, never what you enter'),
    body: t('How many times a day features are used, like "opened the app" or "checked a habit", so we can see whether Orpit helps people keep going. Never what you entered. Turn it off here or in Settings → Data, which also deletes what was counted.'),
  },
  {
    key: 'processors',
    icon: 'M4 4h12v5H4zM4 11h12v5H4zM7 6.5h0M7 13.5h0',
    title: t('Who processes it'),
    summary: t('Hosting, database and email providers only'),
    body: t('Ordinary infrastructure providers acting on our behalf: Render (hosting), Neon (database), Brevo (password-reset and feedback email), and Apple or Google, only if you choose to sign in with them or connect Fitbit. Apple shares an id and an email address, which may be a private relay address; we use the address as Apple gives it.'),
  },
  {
    key: 'control',
    icon: 'M5 4v12M10 4v12M15 4v12M3 7h4M8 12h4M13 9h4',
    title: t('Your control'),
    summary: t('Export or delete everything, any time'),
    body: t('Export everything as a zip, with your full data, your receipt photos and a spreadsheet for each area. Import data in Settings reads it back. You can also erase all your entries, or permanently delete your account, which removes your data from the live database immediately.'),
  },
  {
    key: 'security',
    icon: 'M5.5 9h9v7.5h-9zM7.5 9V6.5a2.5 2.5 0 0 1 5 0V9',
    title: t('Security'),
    summary: t('Encrypted on the way, passwords hashed'),
    body: t('Traffic is encrypted over HTTPS, passwords are hashed with bcrypt, and a device you haven’t used for 90 days is signed out. Please still use a strong, unique password.'),
  },
  {
    key: 'questions',
    icon: 'M3 5h14v10H3zM3 5l7 6 7-6',
    title: t('Questions'),
    summary: t('Ask about your data any time'),
    body: t('Contact youssif_mohammed@aucegypt.edu for any privacy question or request.'),
  },
];

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  return (
    <Pressable className="hit" role="switch" aria-checked={on} aria-label={label} onClick={onToggle} style={toggleTrack(on)}>
      <div style={toggleKnob(on)} />
    </Pressable>
  );
}

// Side by side where each gets 160px (room for "Getting your history…"),
// stacked full width otherwise, rather than breaking a label onto two lines.
const smallBtn = (danger: boolean): React.CSSProperties => ({
  flex: '1 1 160px',
  minWidth: 0,
  minHeight: 44,
  padding: '0 12px',
  whiteSpace: 'nowrap',
  borderRadius: 'calc(var(--r-sm) * var(--sq))',
  border: `1px solid ${danger ? 'color-mix(in srgb,var(--danger) 35%,var(--border))' : 'var(--border)'}`,
  background: 'var(--bg)',
  color: danger ? 'var(--danger)' : 'var(--indigo)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: 'var(--t-sub)',
  fontWeight: 600,
  cursor: 'pointer',
});

export function Privacy() {
  const { go, state, mutateOpt, showToast, guest } = useStore();
  const [open, setOpen] = React.useState<Set<Key>>(new Set());
  const toggleOpen = (k: Key) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  // The switches here are the ones in Settings, wired the same way.
  const [crashOn, setCrashOn] = React.useState(crashReportsOn);
  const [smsOn, setSmsOn] = React.useState(smsEnabled);
  const startTracking = useStartBankTracking();
  const exporter = useExportData();
  const deleteAccount = useDeleteAccount();
  const usageOn = state?.profile.shareUsage !== false;

  const toggleSms = async () => {
    if (smsOn) {
      disableSms();
      setSmsOn(false);
      showToast(t('Bank messages off'));
    } else if (await startTracking()) setSmsOn(true);
  };
  const toggleUsage = () => {
    const next = !usageOn;
    setUsageSharing(next);
    mutateOpt((s) => ({ ...s, profile: { ...s.profile, shareUsage: next } }), () => api.updateMe({ shareUsage: next }));
  };
  const toggleCrash = () => {
    setCrashReports(!crashOn);
    setCrashOn(!crashOn);
  };

  const control = (k: Key): React.ReactNode => {
    if (k === 'bank' && smsSupported()) return <Switch on={smsOn} label={t('Import from SMS')} onToggle={toggleSms} />;
    if (k === 'diagnostics') return <Switch on={crashOn} label={t('Send crash reports')} onToggle={toggleCrash} />;
    if (k === 'usage') return <Switch on={usageOn} label={t('Share usage counts')} onToggle={toggleUsage} />;
    return null;
  };

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <BackButton onClick={() => go('settings')} />
        <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{t('Privacy')}</div>
      </div>

      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 16, lineHeight: 1.5 }}>
        {t('The short version of how Orpit handles your data.')}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {SECTIONS.map((s) => {
          const expanded = open.has(s.key);
          const id = `privacy-${s.key}`;
          return (
            <div key={s.key} style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span aria-hidden style={{ width: 36, height: 36, flex: 'none', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'color-mix(in srgb, var(--indigo) 12%, var(--surface))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <svg width="20" height="20" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                    <path d={s.icon} />
                  </svg>
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {/* A heading, so screen readers can jump card to card, and
                      the name each card's "Show more" is described by. */}
                  <div id={`${id}-title`} role="heading" aria-level={2} style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{s.title}</div>
                  <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', marginTop: 2, lineHeight: 1.35 }}>{s.summary}</div>
                </div>
                {control(s.key)}
              </div>

              <Pressable
                inline
                aria-expanded={expanded}
                aria-controls={id}
                aria-describedby={`${id}-title`}
                onClick={() => toggleOpen(s.key)}
                className="hit"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 8, marginInlineStart: 48, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}
              >
                {expanded ? t('Show less') : t('Show more')}
                <svg width="12" height="12" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', transform: expanded ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}>
                  <path d="M5 8l5 5 5-5" />
                </svg>
              </Pressable>
              <div id={id} hidden={!expanded} style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.6, marginTop: 8, marginInlineStart: 48 }}>
                {s.body}
              </div>

              {s.key === 'control' && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                  <Pressable onClick={exporter.run} aria-busy={!!exporter.step} className="press99 hit" style={smallBtn(false)}>
                    {/* Each step is announced as it changes, as in Settings. */}
                    <span aria-live="polite" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{exporter.step ? exportStepLabel(exporter.step) : t('Export data')}</span>
                  </Pressable>
                  {/* Without an account there's nothing to delete; Settings can reset this phone's entries. */}
                  {!guest && (
                    <Pressable onClick={deleteAccount} className="press99 hit" style={smallBtn(true)}>
                      {t('Delete account')}
                    </Pressable>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'center', marginTop: 20, lineHeight: 1.5 }}>
        {t('The full policy is at {url}', { url: 'orpitapp.com/privacy' })}
        <br />
        {t('Last updated 22 December 2026')}
      </div>
    </div>
  );
}
