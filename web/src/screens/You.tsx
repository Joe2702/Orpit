import React, { useState } from 'react';
import { useStore } from '../store';
import { api, ApiError } from '../api';
import { computeBadges } from '../lib/badges';
import { FLAGS, PARTNER_ROW_KEY, partnerRowShown } from '../lib/flags';
import { healthPrefs, healthSupported } from '../lib/health';
import { isIOS } from '../lib/platform';
import { defaultRecapMonth } from '../lib/recap';
import { nativeGoogleAvailable, nativeGoogleSignIn } from '../lib/googleAuth';
import { Glyph } from '../lib/appIcons';
import { Avatar, ConnectedBadge, SectionLabel, Pressable } from '../ui';
import { ago } from '../lib/format';
import { IconChevron } from '../icons';
import { t } from '../i18n';

const card: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 };
const iconBox: React.CSSProperties = { width: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' };
// The last answer to "does this person have a partner row?", per account, as
// a bare yes or no. Nothing about the partner is kept on the phone.
const readPartnerRow = (account: string) => {
  try {
    return localStorage.getItem(PARTNER_ROW_KEY + account) === '1';
  } catch {
    return false;
  }
};
const savePartnerRow = (account: string, on: boolean) => {
  try {
    localStorage.setItem(PARTNER_ROW_KEY + account, on ? '1' : '0');
  } catch {
    /* private mode: the row waits for the answer each time */
  }
};
const line = (color: string): React.CSSProperties => ({ fill: 'none', stroke: color, strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' });

/** A row that opens something: icon, title, an optional line under it, a chevron. */
function Row({ icon, title, note, onClick, end, last, tip }: { icon: React.ReactNode; title: string; note?: string; onClick: () => void; end?: React.ReactNode; last?: boolean; tip?: string }) {
  return (
    <Pressable block data-tip={tip} onClick={onClick} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
      <span style={iconBox}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{title}</div>
        {note && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{note}</div>}
      </div>
      {end}
      <IconChevron />
    </Pressable>
  );
}

/**
 * The You tab (audit IA-03): who you are and the personal parts of Orpit,
 * your notes, the evening reflection, the monthly recap, the week review,
 * achievements, a partner for someone
 * who already has one, and the apps you've connected, with every preference
 * one row down in Settings, grouped the way iOS Settings groups them. It
 * used to be a fifteen-section settings page called Profile with
 * achievements and the partner under all of it.
 */
export function You() {
  const { state, go, open, openRecap, haptic, showToast, guest, guestPending, needAccount, addGuestEntries, dropGuestEntries, setAuthMode } = useStore();
  const [adding, setAdding] = React.useState(false);
  // "Not now" hides the waiting-entries card until the next launch; the entries stay.
  const [later, setLater] = React.useState(false);
  const profile = state!.profile;
  const fitbit = state!.fitbit;
  const badgeInfo = React.useMemo(() => {
    const all = computeBadges(state!);
    return { total: all.length, earned: all.filter((b) => b.unlocked).length };
  }, [state]);

  // The earliest entry may predate the state window, so prefer the archive's
  // all-time minimum and fall back to what's loaded.
  const dataTs = [...state!.workouts, ...state!.nights, ...state!.txns].map((x) => x.ts);
  const windowEarliest = dataTs.length ? Math.min(...dataTs) : profile.createdAt;
  const earliest = state!.archive?.earliestTs ?? windowEarliest;
  const daysTracked = Math.max(1, Math.round((Date.now() - earliest) / 86400000));
  const a = state!.archive;
  const entries =
    state!.workouts.length +
    state!.nights.length +
    state!.txns.length +
    state!.habits.length +
    state!.countLogs.length +
    (a ? a.workouts + a.nights + a.txns + a.countLogs : 0);
  // Account age — time elapsed since the account was created, counting up.
  const ageDays = Math.max(0, Math.floor((Date.now() - profile.createdAt) / 86400000));
  const accountAge =
    ageDays < 1
      ? t('Today')
      : ageDays < 7
      ? t('{n}d', { n: ageDays })
      : ageDays < 30
      ? t('{n}w', { n: Math.floor(ageDays / 7) })
      : ageDays < 365
      ? t('{n}mo', { n: Math.floor(ageDays / 30) })
      : t('{n}y', { n: Number((ageDays / 365).toFixed(1)) });

  // A one-line summary on the row. Fetched rather than derived: none of this is
  // part of the app state, because it is another person's information and must
  // never come out of the offline cache.
  // With matching off, no pitch for it while the answer is on its way.
  const [partnerHint, setPartnerHint] = React.useState(FLAGS.strangerMatching ? t('Someone to keep you honest') : '');
  const [partnerUnread, setPartnerUnread] = React.useState(0);
  // Stranger matching is switched off (lib/flags.ts): the row shows only to
  // someone already partnered, still waiting for a match, or whose partner
  // just left. The last answer is kept as a yes or no (nothing about the
  // partner), so the row is there offline and doesn't pop in.
  const [partnerRow, setPartnerRow] = React.useState<boolean>(() => FLAGS.strangerMatching || readPartnerRow(profile.email));
  React.useEffect(() => {
    // The partner lives on the server: nothing to ask without an account.
    if (guest) return;
    let alive = true;
    api
      .partner()
      .then((r) => {
        if (!alive) return;
        const shown = partnerRowShown(FLAGS.strangerMatching, r);
        setPartnerRow(shown);
        savePartnerRow(profile.email, shown);
        setPartnerUnread(r.partner?.unread || 0);
        setPartnerHint(
          r.partner
            ? t('Partnered with {name}', { name: r.partner.name.split(' ')[0] })
            : r.queued
              ? t('Looking for a match…')
              : !FLAGS.strangerMatching && r.recent
                ? // Matching is off: the only thing left to do is report them.
                  t('Report {v}, your last partner', { v: r.recent.name.split(' ')[0] })
                : r.eligible
                  ? t('Not matched yet')
                  : t('For members aged 18 and over')
        );
      })
      .catch(() => {
        /* offline or asleep: the row shows as it did last time, and the screen says why */
      });
    return () => {
      alive = false;
    };
  }, [profile.email, guest]);

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)', marginBottom: 16 }}>{t('You')}</div>

      {/* No account yet (audit IA-X1): what one adds, once, at the top. */}
      {guest && (
        <Pressable block
          onClick={() => {
            setAuthMode('signup');
            go('signin');
          }}
          className="press99"
          style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, padding: 16, marginBottom: 16, cursor: 'pointer' }}
        >
          <span aria-hidden style={{ width: 40, height: 40, flex: 'none', borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'color-mix(in srgb,var(--indigo) 14%,var(--surface))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="22" height="22" viewBox="0 0 22 22" style={line('var(--indigo)')}>
              <path d="M6.5 16.5h9a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.6 1.4A3.3 3.3 0 0 0 6.5 16.5Z" />
              <path d="M11 13.5v-5M8.8 10.6 11 8.4l2.2 2.2" />
            </svg>
          </span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)' }}>{t('Back up and sync')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 }}>
              {t('Keep a copy safe and use Orpit on your other devices.')}
            </div>
          </div>
          <IconChevron />
        </Pressable>
      )}

      {/* Signed in with entries from before still on this phone: kept until added. */}
      {!guest && guestPending && !later && (
        <div style={{ ...card, padding: 16, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)' }}>{t('Entries from before you signed in')}</div>
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.45 }}>{t('Still on this phone. Add them to your account.')}</div>
            </div>
            <Pressable
              onClick={async () => {
                if (adding) return;
                haptic();
                setAdding(true);
                await addGuestEntries();
                setAdding(false);
              }}
              aria-busy={adding}
              className="press92"
              style={{ flex: 'none', height: 36, padding: '0 16px', borderRadius: 'var(--r-pill)', background: 'var(--indigo)', color: 'var(--on-accent)', display: 'flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 700, cursor: 'pointer', opacity: adding ? 0.6 : 1 }}
            >
              {t('Add')}
            </Pressable>
          </div>
          <div style={{ display: 'flex', gap: 16, marginTop: 8 }}>
            <Pressable onClick={() => setLater(true)} className="press92" style={{ minHeight: 32, display: 'flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer' }}>
              {t('Not now')}
            </Pressable>
            <Pressable onClick={() => void dropGuestEntries()} className="press92" style={{ minHeight: 32, display: 'flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer' }}>
              {t('Remove from this phone')}
            </Pressable>
          </div>
        </div>
      )}

      <Pressable block
        onClick={() => open('profile')}
        aria-label={`${t('Profile')}, ${profile.name || (guest ? t('On this phone only') : profile.email)}`}
        className="press99"
        style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: 16, display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16, cursor: 'pointer' }}
      >
        <Avatar name={profile.name} src={profile.avatar} size={54} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: profile.name ? 'var(--text)' : 'var(--text2)' }}>{profile.name || t('Add your name')}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{guest ? t('On this phone only') : profile.email}</div>
        </div>
        <svg width="20" height="20" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
          <path className="flip-rtl" d="M8 4l5 6-5 6" />
        </svg>
      </Pressable>

      <div style={{ display: 'flex', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: '16px 8px', marginBottom: 24 }}>
        {[
          [String(daysTracked), t('Days tracked')],
          [String(entries), t('Entries')],
          // A guest has no account yet: the same figure, named for what it is.
          [accountAge, guest ? t('Time with Orpit') : t('Account age')],
        ].map(([v, l], i) => (
          <React.Fragment key={l}>
            {i > 0 && <div style={{ width: 1, background: 'var(--border)' }} />}
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)' }}>{v}</div>
              <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 4 }}>{l}</div>
            </div>
          </React.Fragment>
        ))}
      </div>

      {/* Unverified email. A nudge, never a wall — the account works either
          way; this only makes password recovery possible. */}
      {!guest && !profile.emailVerified && <ConfirmEmailCard />}

      {/* The personal parts of Orpit. The partner, when there is one, is the
          only one that involves another person, so it says plainly where
          things stand. */}
      <div style={card}>
        {/* Notes and the evening reflection are written here; the recap
            gathers a month of everything into one card to share. */}
        <Row icon={<Glyph name="notebook" size={19} color="var(--text2)" />} title={t('Notes')} note={t('A page for every day')} onClick={() => go('notes')} />
        <Row icon={<Glyph name="sprout" size={19} color="var(--text2)" />} title={t('Get better tomorrow')} note={t('A few lines at the end of each day')} onClick={() => go('reflections')} />
        <Row tip="recap" icon={<Glyph name="share" size={19} color="var(--text2)" />} title={t('Monthly recap')} note={t('Your month as a story, to share')} onClick={() => { const m = defaultRecapMonth(); go('recap'); openRecap(m.year, m.month); }} />
        <Row icon={<Glyph name="calendar" size={19} color="var(--text2)" />} title={t('Last 7 days')} onClick={() => go('weekreview')} />
        <Row
          tip="badges"
          icon={<Glyph name="trophy" size={19} color="var(--text2)" />}
          title={t('Achievements')}
          note={t('{earned} of {total} earned', { earned: badgeInfo.earned, total: badgeInfo.total })}
          onClick={() => go('achievements')}
          last={!partnerRow}
        />
        {partnerRow && (
          <Row
            tip="partner"
            icon={
              <svg width="19" height="19" viewBox="0 0 20 20" style={line('var(--text2)')} aria-hidden>
                <circle cx="7.2" cy="7" r="2.8" />
                <path d="M2.4 16a4.8 4.8 0 0 1 9.6 0" />
                <circle cx="14.5" cy="8.4" r="2.2" />
                <path d="M12.4 15.4a4 4 0 0 1 5.6-2.9" />
              </svg>
            }
            title={t('Accountability partner')}
            note={partnerHint}
            onClick={() => (guest ? void needAccount() : go('partner'))}
            end={
              partnerUnread > 0 && (
                <span style={{ minWidth: 22, height: 22, padding: '0 8px', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'var(--danger)', color: '#fff', fontSize: 'var(--t-foot)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none', marginInlineEnd: 4 }}>
                  {partnerUnread}
                </span>
              )
            }
            last
          />
        )}
      </div>

      {/* Steps, sleep and workouts from the person's health app, by way of
          Health Connect (Android) or Apple Health (iOS), and Fitbit once it's
          linked (that works in a browser too). */}
      {(healthSupported() || fitbit?.linked) && (
        <>
          <SectionLabel>{t('Connected apps')}</SectionLabel>
          <div style={card}>
            {healthSupported() && <Row
              icon={
                <svg width="19" height="19" viewBox="0 0 20 20" style={line('var(--text2)')} aria-hidden>
                  <path d="M2 10.5h3.2l2-4.5 3.4 9 2.2-6 1.4 1.5H18" />
                </svg>
              }
              title={t('Health app')}
              note={healthPrefs().on ? t('Syncing your steps, sleep and workouts') : isIOS() ? t('Steps, sleep and workouts from Apple Health') : t('Steps, sleep and workouts from Samsung Health, Google Fit, Fitbit…')}
              onClick={() => open('health')}
              last={!fitbit?.linked}
            />}
            {/* Fitbit, once it's linked: the green mark says it worked. */}
            {fitbit?.linked && (
              <Row
                icon={
                  <svg width="19" height="19" viewBox="0 0 20 20" style={line('var(--text2)')} aria-hidden>
                    <rect x="6" y="5" width="8" height="10" rx="2.5" />
                    <path d="M7.5 5V2.5h5V5M7.5 15v2.5h5V15" />
                  </svg>
                }
                title="Fitbit"
                note={fitbit.reconnect ? t('Sign in again to keep syncing') : fitbit.lastSync ? t('Last synced {when}', { when: ago(fitbit.lastSync) }) : t('Not synced yet')}
                end={fitbit.reconnect ? undefined : <ConnectedBadge />}
                onClick={() => open('health')}
                last
              />
            )}
          </div>
        </>
      )}

      <div style={card}>
        <Row
          icon={
            <svg width="19" height="19" viewBox="0 0 20 20" style={line('var(--text2)')} aria-hidden>
              <circle cx="10" cy="10" r="2.6" />
              <path d="M8.6 2.5h2.8l.5 2.1 1.6.9 2-.7 1.4 2.4-1.6 1.5v1.8l1.6 1.5-1.4 2.4-2-.7-1.6.9-.5 2.1H8.6l-.5-2.1-1.6-.9-2 .7-1.4-2.4 1.6-1.5V9.1L3.1 7.6l1.4-2.4 2 .7 1.6-.9.5-2.1Z" />
            </svg>
          }
          tip="settings"
          title={t('Settings')}
          onClick={() => go('settings')}
          last
        />
      </div>
    </div>
  );
}

/**
 * Unverified email: a nudge, never a wall. The account works either way; this
 * only makes password recovery possible. In the page's own card colours, like
 * every other card on You. Sending waits out a server that's asleep (up to a
 * minute on its free plan) instead of asking the person to try again, and a
 * reason the server gives ("Email isn't set up on the server yet") is shown as
 * it is. In the app, someone whose address is a Google one can confirm it by
 * signing in to that account instead: nothing to wait for in the inbox.
 */
function ConfirmEmailCard() {
  const { haptic, showToast, applyState } = useStore();
  const [sending, setSending] = useState(false);
  const [asking, setAsking] = useState(false);
  const withGoogle = async () => {
    if (asking) return;
    haptic();
    setAsking(true);
    try {
      applyState(await api.verifyWithGoogle(await nativeGoogleSignIn()));
      showToast(t('Email confirmed'));
    } catch (e) {
      // Closing Google's sheet throws too, and isn't news.
      const msg = e instanceof Error ? e.message : t('Google sign-in failed');
      if (!/cancel|closed|dismiss/i.test(msg)) showToast(msg);
    } finally {
      setAsking(false);
    }
  };
  const waking = (e: unknown) => e instanceof ApiError && e.status >= 502 && e.status <= 504 && e.message === t('Orpit is waking up. Try again in a few seconds.');
  const send = async () => {
    if (sending) return;
    haptic();
    setSending(true);
    try {
      let r: { already?: boolean } | undefined;
      for (let attempt = 0; ; attempt++) {
        try {
          r = await api.sendVerifyEmail();
          break;
        } catch (e) {
          if (!waking(e) || attempt >= 9) throw e;
          await new Promise((ok) => setTimeout(ok, 6000));
        }
      }
      showToast(r?.already ? t('Already confirmed') : t('Link sent. Check your inbox.'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not send the link'));
    } finally {
      setSending(false);
    }
  };
  const google = nativeGoogleAvailable();
  const button = (label: string, onClick: () => void, busy: boolean, main: boolean) => (
    <Pressable
      onClick={onClick}
      aria-disabled={busy || undefined}
      className="press92"
      style={{ flex: 'none', height: 38, padding: '0 16px', borderRadius: 'var(--r-pill)', background: main ? 'var(--indigo)' : 'var(--surface2)', color: main ? 'var(--on-accent)' : 'var(--text)', opacity: busy ? 0.6 : 1, display: 'flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 700, cursor: busy ? 'default' : 'pointer' }}
    >
      {label}
    </Pressable>
  );
  return (
    <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: 16, marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span style={iconBox}>
          <svg width="19" height="19" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 1.9, strokeLinejoin: 'round' }} aria-hidden>
            <rect x="1.5" y="3.5" width="16" height="12" rx="2.5" />
            <path d="M2 5l7.5 5.5L17 5" />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)' }}>{t('Confirm your email')}</div>
          <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.45 }}>{t('So you can reset your password if you ever lose it.')}</div>
        </div>
        {!google && button(sending ? t('Sending…') : t('Send link'), send, sending, true)}
      </div>
      {google && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          {button(asking ? t('Checking…') : t('Confirm with Google'), withGoogle, asking, true)}
          {button(sending ? t('Sending…') : t('Send link'), send, sending, false)}
        </div>
      )}
    </div>
  );
}
