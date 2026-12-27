import React, { useEffect, useMemo, useState } from 'react';
import { firstName, inviteLink, inviteText, keepInvite, showCode, waitingInvite, type FriendsInfo } from '@core/lib/friends';
import { findFriend, type Found } from '@core/lib/findFriend';
import { countries, homeCountry, keepCountry, toInternational } from '@core/lib/phones';
import { copyText } from '@core/lib/shareText';
import { dayKey } from '@core/lib/format';
import { api } from '../../api';
import { useData, useStore } from '../../store';
import { t } from '../../i18n';
import { Button, Dialog, Switch } from '../../ui/kit';
import { Person, useAct } from './data';

// Adding friends: a link to send, a code, number or address to type, and (off
// until chosen) being found by the people who already have yours. A browser
// can't look in a phone's contacts, so that part is the phone app's.

export function AddFriend({ f, set, onClose }: { f: FriendsInfo; set: (f: FriendsInfo) => void; onClose: () => void }) {
  const { toast, confirm } = useStore();
  const act = useAct();
  const copy = async (text: string, said: string) => {
    await copyText(text);
    toast(said);
  };
  const renew = async () => {
    if (!(await confirm({ title: t('Make a new code?'), message: t('Links you’ve sent before stop working. Your friends stay.'), confirm: t('New code') }))) return;
    const r = await act(api.newFriendCode, t('You have a new code'));
    if (r) set(r);
  };
  return (
    <Dialog title={t('Add friends')} onClose={onClose} footer={<><span className="spacer" /><Button onClick={onClose}>{t('Done')}</Button></>}>
      <div style={{ display: 'grid', gap: 24 }}>
        <Invited set={set} />
        <section>
          <div className="label" style={{ marginBottom: 8 }}>{t('Your invite link')}</div>
          <div className="row" style={{ gap: 8 }}>
            <input className="input" readOnly dir="ltr" value={inviteLink(f.code)} aria-label={t('Your invite link')} onFocus={(e) => e.target.select()} style={{ flex: 1 }} />
            <Button kind="primary" icon="copy" onClick={() => void copy(inviteLink(f.code), t('Link copied'))}>{t('Copy link')}</Button>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <span className="hint" style={{ flex: 1, minWidth: 200 }}>{t('Your code')} <b dir="ltr" style={{ color: 'var(--text)', letterSpacing: '.04em' }}>{showCode(f.code)}</b></span>
            <Button size="sm" kind="ghost" onClick={() => void copy(inviteText(f.code), t('Invite copied'))}>{t('Copy as a message')}</Button>
            <Button size="sm" kind="ghost" onClick={() => void renew()}>{t('New code')}</Button>
          </div>
          <div className="hint" style={{ marginTop: 4 }}>{t('Whoever has it can ask to connect. You still say yes or no.')}</div>
        </section>
        <Find set={set} />
        <Findable f={f} set={set} />
        <Blocked />
      </div>
    </Dialog>
  );
}

/** Connect, or where things stand already. */
function Connect({ found, set, onDone }: { found: Found; set: (f: FriendsInfo) => void; onDone: (s: Found['state']) => void }) {
  const { toast } = useStore();
  const act = useAct();
  const [busy, setBusy] = useState(false);
  if (found.state === 'self') return <span className="faint">{t('That’s you')}</span>;
  if (found.state === 'friend') return <span className="faint">{t('Friend')}</span>;
  if (found.state === 'asked') return <span className="faint">{t('Asked')}</span>;
  const go = async () => {
    setBusy(true);
    const r = await act(() => api.askFriend(found.ask));
    setBusy(false);
    if (!r) return;
    const { status, name, ...info } = r;
    set(info);
    void api.countUse(dayKey(), 'friend_add').catch(() => {});
    toast(status === 'friends' ? t('You and {name} are connected', { name: firstName(name) }) : t('Request sent to {name}', { name: firstName(name) }));
    onDone(status === 'friends' ? 'friend' : 'asked');
  };
  return <Button size="sm" kind="primary" disabled={busy} onClick={() => void go()}>{found.state === 'asks' ? t('Accept') : t('Add')}</Button>;
}

/** An invite link brought them here: whose it is, and whether to connect. */
function Invited({ set }: { set: (f: FriendsInfo) => void }) {
  const { toast } = useStore();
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
        else toast(t('That invite doesn’t work any more. Ask them for a new one.'), { bad: true });
      },
      (e) => alive && toast(e instanceof Error ? e.message : t('That didn’t save.'), { bad: true })
    );
    return () => {
      alive = false;
    };
  }, [toast]);
  if (!who) return null;
  return (
    <div className="card" style={{ borderColor: 'var(--accent-line)' }}>
      <div className="list-row">
        <Person who={who} note={who.state === 'self' ? t('This is your own invite') : t('Invited you to connect')}><Connect found={who} set={set} onDone={(state) => setWho({ ...who, state })} /></Person>
      </div>
    </div>
  );
}

function Find({ set }: { set: (f: FriendsInfo) => void }) {
  const me = useData().profile;
  const act = useAct();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Found | null | undefined>(undefined);
  const look = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!typed.trim() || busy) return;
    setBusy(true);
    const r = await act(async () => ({ who: await findFriend(api, typed, homeCountry(null, me.currency)) }));
    setBusy(false);
    if (r) setFound(r.who);
  };
  return (
    <section>
      <div className="label" style={{ marginBottom: 8 }}>{t('Find someone')}</div>
      <form className="row" style={{ gap: 8 }} onSubmit={(e) => void look(e)}>
        <input className="input" value={typed} onChange={(e) => (setTyped(e.target.value), setFound(undefined))} placeholder={t('Code, number or email')} aria-label={t('Their code, phone number or email')} autoCapitalize="off" spellCheck={false} maxLength={300} style={{ flex: 1 }} />
        <Button type="submit" icon="search" disabled={busy || !typed.trim()}>{t('Find')}</Button>
      </form>
      {found && (
        <div className="card" style={{ marginTop: 8 }}>
          <div className="list-row"><Person who={found}><Connect found={found} set={set} onDone={(state) => setFound({ ...found, state })} /></Person></div>
        </div>
      )}
      {found === null && <div role="status" className="hint" style={{ marginTop: 8 }}>{t('Nobody found. They may not be on Orpit, or they haven’t let friends find them. Send them your invite link instead.')}</div>}
      {found === undefined && <div className="hint" style={{ marginTop: 8 }}>{t('To see which of your contacts are on Orpit, open this page in the phone app.')}</div>}
    </section>
  );
}

/** Being found: off until chosen, by number and by address apart. */
function Findable({ f, set }: { f: FriendsInfo; set: (f: FriendsInfo) => void }) {
  const me = useData().profile;
  const { toast } = useStore();
  const act = useAct();
  const [typing, setTyping] = useState(false);
  const [country, setCountry] = useState(() => homeCountry(null, me.currency));
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useMemo(countries, []);
  const full = toInternational(number, country);
  const save = async (b: Parameters<typeof api.setFriends>[0], said?: string) => {
    setBusy(true);
    const r = await act(() => api.setFriends(b), said);
    setBusy(false);
    if (!r) return;
    set(r);
    setTyping(false);
    setNumber('');
  };
  return (
    <section>
      <div className="label" style={{ marginBottom: 8 }}>{t('Let friends find you')}</div>
      <div className="card">
        <div className="list-row">
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 500 }}>{t('By phone number')}</span>
            <span className="faint" style={{ fontSize: 12 }}>{f.phoneHint ? t('On, with your number ending {digits}', { digits: f.phoneHint }) : t('For people who have your number')}</span>
          </span>
          <Switch on={!!f.phoneHint || typing} label={t('By phone number')} onChange={(on) => (on ? setTyping(true) : f.phoneHint ? void save({ phone: null }) : setTyping(false))} />
        </div>
        {typing && !f.phoneHint && (
          <form
            onSubmit={(e) => (e.preventDefault(), full && !busy && void save({ phone: full }, t('Friends can find you by your number')))}
            style={{ padding: 16, borderBottom: '1px solid var(--line-soft)', display: 'grid', gap: 8 }}
          >
            <div className="row" style={{ gap: 8 }}>
              <select className="select" value={country} aria-label={t('Country')} onChange={(e) => (setCountry(e.target.value), keepCountry(e.target.value))} style={{ width: 180, flex: 'none' }}>
                {list.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
              </select>
              <input className="input" type="tel" autoComplete="tel" dir="ltr" autoFocus value={number} onChange={(e) => setNumber(e.target.value)} placeholder={t('Your number')} aria-label={t('Your number')} maxLength={24} style={{ flex: 1 }} />
              <Button type="submit" kind="primary" disabled={!full || busy}>{t('Save')}</Button>
            </div>
            {full && <div className="hint">{t('Use {number}', { number: `\u2066${full}\u2069` })}</div>}
            <div className="hint">{t('Only a scrambled copy and its last three digits are kept. We don’t text you to check it, so make sure it’s right.')}</div>
          </form>
        )}
        <div className="list-row">
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 500 }}>{t('By email')}</span>
            <span className="faint" style={{ fontSize: 12 }}>{f.emailOk ? t('For people who have your address') : t('Confirm your email first, in Settings')}</span>
          </span>
          <Switch on={f.findEmail && f.emailOk} label={t('By email')} onChange={(on) => (f.emailOk ? void save({ findEmail: on }) : toast(t('Confirm your email first, in Settings')))} />
        </div>
      </div>
      <div className="hint" style={{ marginTop: 8 }}>{t('They see your name and photo, and can ask to connect. Nothing else shows until you say yes.')}</div>
    </section>
  );
}

/** People they've blocked, to change their mind. */
function Blocked() {
  const act = useAct();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api.blockedFriends().then((r) => setPeople(r.people), () => {});
  }, []);
  if (!people.length) return null;
  return (
    <section>
      <div className="label" style={{ marginBottom: 8 }}>{t('Blocked')}</div>
      <div className="card">
        {people.map((p) => (
          <div key={p.id} className="list-row">
            <span className="own-words truncate" style={{ flex: 1 }}>{p.name}</span>
            <Button size="sm" kind="ghost" onClick={async () => (await act(() => api.unblockFriend(p.id))) && setPeople(people.filter((x) => x.id !== p.id))}>{t('Unblock')}</Button>
          </div>
        ))}
      </div>
    </section>
  );
}
