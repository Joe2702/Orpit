import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { SectionLabel } from '../../ui';
import { Glyph } from '../../lib/appIcons';
import { firstName, inviteText, keepInvite, showCode, waitingInvite, type FriendsInfo, type Match } from '../../lib/friends';
import { findFriend, type Found } from '../../lib/findFriend';
import { askFor, canReadContacts, openContactsSettings, readContacts, sortOut, textInvite, type Person } from '../../lib/contacts';
import { countries, homeCountry, keepCountry, toInternational } from '../../lib/phones';
import { copyText, shareText } from '../../lib/shareText';
import { track } from '../../lib/usage';
import { t, tn } from '../../i18n';
import { BigButton, Face, Failed, IconSpot, Line, Page, Pill, SwitchRow, Waiting, card, field, small, useFriends } from './parts';

// Adding friends: a link to send, a code or number to type, the phone's
// contacts, and (off until chosen) being found by the people who already have
// your number or address.

/** Asks someone to connect, and says how it went. Shared by every way of finding them. */
function useAsk() {
  const { haptic, showToast } = useStore();
  const { set } = useFriends();
  return async (ask: { code: string } | { pass: string }): Promise<'asked' | 'friends' | null> => {
    haptic();
    try {
      const { status, name, ...info } = await api.askFriend(ask);
      set(info as FriendsInfo);
      track('friend_add');
      showToast(status === 'friends' ? t('You and {name} are connected', { name: firstName(name) }) : t('Request sent to {name}', { name: firstName(name) }));
      return status;
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
      return null;
    }
  };
}

/** Connect, or where things stand already. */
function Connect({ state, ask, onDone }: { state: Found['state']; ask: Found['ask']; onDone: (s: 'asked' | 'friend') => void }) {
  const connect = useAsk();
  const [busy, setBusy] = useState(false);
  if (state === 'self') return <Pill>{t('That’s you')}</Pill>;
  if (state === 'friend') return <Pill>{t('Friend')}</Pill>;
  if (state === 'asked') return <Pill>{t('Asked')}</Pill>;
  return (
    <Pill
      busy={busy}
      onClick={async () => {
        setBusy(true);
        const s = await connect(ask);
        setBusy(false);
        if (s) onDone(s === 'friends' ? 'friend' : 'asked');
      }}
    >
      {state === 'asks' ? t('Accept') : t('Add')}
    </Pill>
  );
}

export function AddFriends() {
  const { back, haptic, showToast, confirm } = useStore();
  const { data: f, error, reload, set } = useFriends();
  // Friends isn't on yet: the page before says what it is, and asks what they'd see.
  const off = !!f && !f.started;
  useEffect(() => {
    if (off) back();
  }, [off, back]);
  if (!f || off) return <Page title={t('Add friends')}>{error ? <Failed why={error} again={reload} /> : <Waiting />}</Page>;

  const copy = async () => {
    haptic();
    await copyText(inviteText(f.code));
    showToast(t('Invite copied'));
  };
  const invite = async () => {
    haptic();
    if ((await shareText(inviteText(f.code), t('Join me on Orpit'))) === 'copied') showToast(t('Invite copied'));
  };
  const renew = async () => {
    if (!(await confirm({ title: t('Make a new code?'), message: t('Links you’ve sent before stop working. Your friends stay.'), confirmLabel: t('New code'), danger: false }))) return;
    try {
      set(await api.newFriendCode());
      showToast(t('You have a new code'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
  };

  return (
    <Page title={t('Add friends')}>
      <Invited />

      <div style={{ ...card, padding: 16, marginBottom: 24 }}>
        <BigButton onClick={invite}><Glyph name="share" size={20} />{t('Send an invite link')}</BigButton>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={small}>{t('Your code')}</div>
            <div dir="ltr" style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '.06em', color: 'var(--text)', textAlign: 'start', userSelect: 'text', WebkitUserSelect: 'text' }}>{showCode(f.code)}</div>
          </div>
          <Pill kind="plain" onClick={renew}>{t('New code')}</Pill>
          <Pill kind="soft" onClick={copy}>{t('Copy')}</Pill>
        </div>
        <div style={{ ...small, marginTop: 8 }}>{t('Whoever has it can ask to connect. You still say yes or no.')}</div>
      </div>

      <Find />
      {canReadContacts() && <Contacts code={f.code} />}
      <Findable f={f} onChange={set} />
    </Page>
  );
}

/** An invite link brought them here: whose it is, and whether to connect. */
function Invited() {
  const { showToast } = useStore();
  const [who, setWho] = useState<Found | null>(null);
  useEffect(() => {
    const code = waitingInvite();
    if (!code) return;
    let alive = true;
    findFriend(api, code, 'EG').then(
      (p) => {
        if (!alive) return;
        keepInvite(null);
        if (p) setWho(p);
        else showToast(t('That invite doesn’t work any more. Ask them for a new one.'));
      },
      (e) => alive && showToast(e instanceof Error ? e.message : t('Something went wrong'))
    );
    return () => {
      alive = false;
    };
  }, [showToast]);
  if (!who) return null;
  return (
    <div style={{ ...card, marginBottom: 20, borderColor: 'color-mix(in srgb, var(--indigo) 45%, var(--border))' }}>
      <Line icon={<Face who={who} />} title={who.name} note={who.state === 'self' ? t('This is your own invite') : t('Invited you to connect')} end={<Connect state={who.state} ask={who.ask} onDone={(state) => setWho({ ...who, state })} />} last />
    </div>
  );
}

function Find() {
  const { state, showToast } = useStore();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null | undefined>(undefined);
  const look = async () => {
    if (!typed.trim() || busy) return;
    setBusy(true);
    try {
      setFound(await findFriend(api, typed, homeCountry(null, state!.profile.currency)));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
    setBusy(false);
  };
  return (
    <>
      <SectionLabel>{t('Find someone')}</SectionLabel>
      <div style={{ ...card, marginBottom: 24 }}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void look();
          }}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 12 }}
        >
          <input
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setFound(undefined);
            }}
            placeholder={t('Code, number or email')}
            aria-label={t('Their code, phone number or email')}
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="search"
            maxLength={300}
            style={{ ...field, flex: 1 }}
          />
          <Pill kind="soft" busy={busy} onClick={look}>{t('Find')}</Pill>
        </form>
        {found && <Line icon={<Face who={found} />} title={found.name} end={<Connect state={found.state} ask={found.ask} onDone={(state) => setFound({ ...found, state })} />} last />}
        {found === null && <div role="status" style={{ ...small, padding: '0 16px 16px' }}>{t('Nobody found. They may not be on Orpit, or they haven’t let friends find them. Send them your invite link instead.')}</div>}
      </div>
    </>
  );
}

const SOME = 30;

function Contacts({ code }: { code: string }) {
  const { state, showToast, haptic } = useStore();
  const [busy, setBusy] = useState(false);
  const [denied, setDenied] = useState(false);
  const [got, setGot] = useState<{ on: { person: Person; match: Match }[]; off: Person[] } | null>(null);
  const [q, setQ] = useState('');
  const off = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (got?.off ?? []).filter((p) => !s || p.name.toLowerCase().includes(s) || p.phones.some((x) => x.includes(s.replace(/\D/g, '') || s)));
  }, [got, q]);

  const look = async () => {
    haptic();
    setBusy(true);
    try {
      const people = await readContacts(state!.profile.currency);
      setDenied(!people);
      if (people) setGot(sortOut(people, people.length ? (await api.matchContacts(askFor(people))).matches : []));
    } catch (e) {
      showToast(e instanceof Error && !/not implemented/i.test(e.message) ? e.message : t('Update Orpit to look in your contacts'));
    }
    setBusy(false);
  };

  return (
    <>
      <SectionLabel>{t('From your contacts')}</SectionLabel>
      {!got ? (
        <div style={{ ...card, padding: 16, marginBottom: 24 }}>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 16 }}>
            {denied
              ? t('Orpit can’t see your contacts. You can allow it in your phone’s settings.')
              : t('See which of your contacts are already on Orpit. Their numbers and emails are checked once and not kept, and nobody gets a message.')}
          </div>
          {denied ? <BigButton kind="soft" onClick={openContactsSettings}>{t('Open settings')}</BigButton> : <BigButton kind="soft" onClick={look} busy={busy}>{busy ? t('Looking…') : t('Look in my contacts')}</BigButton>}
        </div>
      ) : (
        <>
          <div style={{ ...card, marginBottom: 16 }}>
            {got.on.map(({ person, match }, i) => (
              <Line
                key={match.via}
                icon={<Face who={match} />}
                title={person.name}
                note={match.name !== person.name ? match.name : t('On Orpit')}
                last={i === got.on.length - 1}
                end={<Connect state={match.state} ask={{ pass: match.pass }} onDone={(s) => setGot({ ...got, on: got.on.map((x) => (x.match === match ? { person, match: { ...match, state: s } } : x)) })} />}
              />
            ))}
            {!got.on.length && <div style={{ ...small, padding: 16 }}>{t('None of your contacts can be found on Orpit yet. Invite someone below.')}</div>}
          </div>
          {got.off.length > 0 && (
            <div style={{ ...card, marginBottom: 24 }}>
              <div style={{ padding: 12, borderBottom: '1px solid var(--hairline)' }}>
                <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tn(got.off.length, 'Search one contact', 'Search {n} contacts')} aria-label={t('Search your contacts')} style={field} />
              </div>
              {off.slice(0, SOME).map((p, i, a) => (
                <Line key={p.phones[0]} title={p.name} note={<span dir="ltr">{p.phones[0]}</span>} last={i === a.length - 1 && off.length <= SOME} end={<Pill kind="soft" label={t('Invite {name}', { name: p.name })} onClick={() => textInvite(p.phones[0], inviteText(code))}>{t('Invite')}</Pill>} />
              ))}
              {off.length > SOME && <div style={{ ...small, padding: '12px 16px' }}>{t('Search to see more')}</div>}
              {!off.length && <div style={{ ...small, padding: 16 }}>{t('Nobody by that name')}</div>}
            </div>
          )}
        </>
      )}
    </>
  );
}

/** Being found: off until chosen, by number and by address apart. */
function Findable({ f, onChange }: { f: FriendsInfo; onChange: (f: FriendsInfo) => void }) {
  const { state, haptic, showToast } = useStore();
  const [typing, setTyping] = useState(false);
  const [country, setCountry] = useState(() => homeCountry(null, state!.profile.currency));
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const full = toInternational(number, country);
  const list = useMemo(countries, []);

  const save = async (b: Parameters<typeof api.setFriends>[0], said?: string) => {
    haptic();
    setBusy(true);
    try {
      onChange(await api.setFriends(b));
      setTyping(false);
      setNumber('');
      if (said) showToast(said);
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
    setBusy(false);
  };

  return (
    <>
      <SectionLabel>{t('Let friends find you')}</SectionLabel>
      <div style={{ ...card, marginBottom: 8 }}>
        <SwitchRow
          icon={<IconSpot><Glyph name="search" size={20} color="var(--text2)" /></IconSpot>}
          title={t('By phone number')}
          note={f.phoneHint ? t('On, with your number ending {digits}', { digits: f.phoneHint }) : t('For people who have your number')}
          on={!!f.phoneHint || typing}
          onChange={(on) => (on ? setTyping(true) : f.phoneHint ? void save({ phone: null }) : setTyping(false))}
        />
        {typing && !f.phoneHint && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (full && !busy) void save({ phone: full }, t('Friends can find you by your number'));
            }}
            style={{ padding: '12px 16px 16px', borderBottom: '1px solid var(--hairline)', display: 'grid', gap: 8 }}
          >
            <select
              value={country}
              onChange={(e) => {
                setCountry(e.target.value);
                keepCountry(e.target.value);
              }}
              aria-label={t('Country')}
              style={{ ...field, appearance: 'none', WebkitAppearance: 'none' }}
            >
              {list.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
            <input type="tel" autoComplete="tel" dir="ltr" value={number} onChange={(e) => setNumber(e.target.value)} placeholder={t('Your number')} aria-label={t('Your number')} maxLength={24} style={field} />
            <BigButton onClick={() => full && void save({ phone: full }, t('Friends can find you by your number'))} off={!full} busy={busy}>{full ? t('Use {number}', { number: `\u2066${full}\u2069` }) : t('Save')}</BigButton>
            <div style={small}>{t('Only a scrambled copy and its last three digits are kept. We don’t text you to check it, so make sure it’s right.')}</div>
          </form>
        )}
        <SwitchRow
          icon={<IconSpot><Glyph name="link" size={20} color="var(--text2)" /></IconSpot>}
          title={t('By email')}
          note={f.emailOk ? t('For people who have your address') : t('Confirm your email first, on the You page')}
          on={f.findEmail && f.emailOk}
          onChange={(on) => (f.emailOk ? void save({ findEmail: on }) : showToast(t('Confirm your email first, on the You page')))}
          last
        />
      </div>
      <div style={{ ...small, margin: '0 4px' }}>{t('They see your name and photo, and can ask to connect. Nothing else shows until you say yes.')}</div>
      <Blocked />
    </>
  );
}

/** People they've blocked, to change their mind. */
function Blocked() {
  const { showToast } = useStore();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api.blockedFriends().then((r) => setPeople(r.people), () => {});
  }, []);
  if (!people.length) return null;
  return (
    <div style={{ marginTop: 24 }}>
      <SectionLabel>{t('Blocked')}</SectionLabel>
      <div style={card}>
        {people.map((p, i) => (
          <Line
            key={p.id}
            title={p.name}
            last={i === people.length - 1}
            end={
              <Pill
                kind="plain"
                onClick={async () => {
                  try {
                    await api.unblockFriend(p.id);
                    setPeople((l) => l.filter((x) => x.id !== p.id));
                  } catch (e) {
                    showToast(e instanceof Error ? e.message : t('Something went wrong'));
                  }
                }}
              >
                {t('Unblock')}
              </Pill>
            }
          />
        ))}
      </div>
    </div>
  );
}
