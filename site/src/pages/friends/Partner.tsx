import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Glyph } from '@core/lib/appIcons';
import { TRACKER, cardFigures, firstName } from '@core/lib/friends';
import { getLive, putLive } from '@core/lib/live';
import { FIRST_SHARES, PARTNER_MODULES, SHARE_LEVELS, asLevel, isPartnerModule, type ShareLevel } from '@core/lib/partner';
import { dayKey } from '@core/lib/format';
import type { PartnerCard, PartnerInfo, PartnerState } from '@core/types';
import { api } from '../../api';
import { useStore } from '../../store';
import { date, num, t, tn } from '../../i18n';
import { Button, Empty, Switch } from '../../ui/kit';
import { Composer, Talk } from './Talk';
import { ReportPerson } from './ReportPerson';
import { Failed, NoFriends, People, Person, Wait, WeekBars, useAct, useFriends, usePartner } from './data';

// The accountability partner, as on the phone (web/src/screens/Partner.tsx):
// their week down the page, and beside it the conversation and what they see.

type Levels = Record<string, ShareLevel>;

export function Partner() {
  const { data: st, error, reload } = usePartner(20_000);
  useEffect(() => {
    void api.countUse(dayKey(), 'partner_open').catch(() => {});
  }, []);
  if (!st) return <div className="card">{error ? <Failed why={error} again={reload} /> : <Wait />}</div>;
  return st.partner ? <Together p={st.partner} st={st} reload={reload} /> : <Nobody st={st} reload={reload} />;
}

function Nobody({ st, reload }: { st: PartnerState; reload: () => Promise<void> }) {
  const asked = (useLocation().state as { ask?: string } | null)?.ask ?? null;
  const act = useAct();
  const { data: f } = useFriends();
  const [pick, setPick] = useState<string | null>(asked);
  const [levels, setLevels] = useState<Levels>(FIRST_SHARES);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(false);
  const run = async (what: () => Promise<unknown>, said: string) => {
    setBusy(true);
    await act(what, said);
    await reload();
    setBusy(false);
  };
  const change = (m: string, l: ShareLevel) => setLevels({ ...levels, [m]: l });

  const ask = st.asks[0];
  const out = st.asked[0];
  const friends = f?.friends ?? [];
  const who = friends.find((x) => x.id === pick) ?? null;
  const last = st.recent && (
    <>
      <Button kind="ghost" size="sm" onClick={() => setReport(true)} style={{ marginTop: 16 }}>{t('Report {v}, your last partner', { v: firstName(st.recent.name) })}</Button>
      {report && <ReportPerson who={st.recent} onClose={() => setReport(false)} onDone={() => void reload()} />}
    </>
  );

  if (ask) {
    const name = firstName(ask.name);
    return (
      <div style={{ maxWidth: 640 }}>
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-head"><Person who={ask} note={t('Wants to be accountability partners')} size={40} strong /></div>
          <div className="card-body muted">{t('You each choose what the other sees, and you can leave each other notes about it. Either of you can stop any time.')}</div>
        </div>
        <Sharing name={name} levels={levels} onChange={change} />
        <div className="row" style={{ gap: 8, marginTop: 16 }}>
          <Button kind="primary" disabled={busy} onClick={() => run(() => api.answerPartner({ id: ask.id, yes: true, shares: levels }), t('You and {name} are partners', { name }))}>{t('Accept')}</Button>
          <Button disabled={busy} onClick={() => run(() => api.answerPartner({ id: ask.id, yes: false }), t('Said no. {name} isn’t told.', { name }))}>{t('Not now')}</Button>
        </div>
        {last}
      </div>
    );
  }
  if (f && !friends.length && !out)
    return (
      <>
        <NoFriends f={f} icon="handshake" title={t('One friend who keeps you honest')}>{t('A partner is someone on your friends list, so add them there first.')}</NoFriends>
        {last}
      </>
    );
  return (
    <div style={{ maxWidth: 640 }}>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><span className="card-title">{t('One friend who keeps you honest')}</span></div>
        <div className="card-body">
          <p className="muted" style={{ margin: '0 0 16px' }}>{t('A partner sees more of your week than your other friends do, and can leave you a note about it. You choose exactly what.')}</p>
          {out ? (
            <div className="row" style={{ gap: 12 }}>
              <Person who={out} note={t('Waiting for an answer')}>
                <Button size="sm" disabled={busy} onClick={() => run(() => api.unaskPartner(out.id), t('Request taken back'))}>{t('Take back')}</Button>
              </Person>
            </div>
          ) : f ? (
            <People list={friends} on={pick ? [pick] : []} pick={setPick} label={t('Who?')} />
          ) : (
            <Wait rows={2} />
          )}
        </div>
      </div>
      {who && !out && (
        <>
          <Sharing name={firstName(who.name)} levels={levels} onChange={change} />
          <Button kind="primary" disabled={busy} style={{ marginTop: 16 }} onClick={() => run(() => api.askPartner({ id: who.id, shares: levels }), t('Request sent to {name}', { name: firstName(who.name) }))}>{t('Ask {name}', { name: firstName(who.name) })}</Button>
        </>
      )}
      {last}
    </div>
  );
}

function Together({ p, st, reload }: { p: PartnerInfo; st: PartnerState; reload: () => Promise<void> }) {
  const nav = useNavigate();
  const { confirm } = useStore();
  const act = useAct();
  const [about, setAbout] = useState<string | null>(null);
  const [report, setReport] = useState(false);
  const chat = useRef<HTMLDivElement>(null);
  const name = firstName(p.name);

  // It's a switch on one's own data, so it shows at once: if it doesn't take, the reload puts it back.
  const change = async (now: Partial<PartnerInfo>, run: () => Promise<unknown>) => {
    const cur = getLive<PartnerState>('partner') ?? st;
    if (cur.partner) putLive('partner', { ...cur, partner: { ...cur.partner, ...now } });
    await act(run);
    void reload();
  };
  const end = async () => {
    if (!(await confirm({ title: t('Stop being partners with {name}?', { name: p.name }), message: t('You both stop seeing each other’s trackers and messages straight away. You stay friends, and can be partners again later.'), confirm: t('End partnership'), danger: true }))) return;
    await act(api.endPartnership, t('Partnership ended'));
    void reload();
  };

  return (
    <div className="grid">
      <div className="c7" style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
        <div className="card">
          <div className="card-head" style={{ borderBottom: 0 }}>
            <Person who={p} note={t('Partners since {v}', { v: date(p.since, { day: 'numeric', month: 'short' }) })} size={44} strong>
              <Button icon="pencil" onClick={() => nav('/friends/notes/new', { state: { people: [p.id] } })}>{t('Write a note')}</Button>
            </Person>
          </div>
        </div>
        {p.cards.length ? (
          p.cards.map((c) => (
            <Tracker
              key={c.module}
              c={c}
              onNote={() => {
                setAbout(c.module);
                chat.current?.querySelector('textarea')?.focus();
              }}
            />
          ))
        ) : (
          <div className="card">
            <Empty icon="eye" title={t('Nothing shared yet')}>{t('{v} hasn’t opened any trackers to you. Sharing one of yours first is usually what gets it going.', { v: name })}</Empty>
          </div>
        )}
      </div>
      <div className="c5" style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
        <div ref={chat}><Chat p={p} about={about} setAbout={setAbout} reload={reload} /></div>
        <Sharing name={name} levels={p.myLevels as Levels} onChange={(m, l) => void change({ myLevels: { ...p.myLevels, [m]: l } }, () => api.setPartnerShare({ module: m, level: l }))}>
          <div className="list-row">
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 500 }}>{t('Chat')}</span>
              <span className="faint" style={{ fontSize: 12 }}>{p.chat.open ? t('Open. You can both message freely.') : p.chat.mine ? t('Waiting for {v} to turn it on too', { v: name }) : t('Both of you need to turn this on')}</span>
            </span>
            <Switch on={p.chat.mine} label={t('Chat')} onChange={(on) => void change({ chat: { ...p.chat, mine: on, open: on && p.chat.theirs } }, () => api.setPartnerShare({ module: 'chat', on }))} />
          </div>
        </Sharing>
        <div className="row" style={{ gap: 8 }}>
          <Button kind="danger" onClick={() => void end()}>{t('End partnership')}</Button>
          <Button kind="ghost" onClick={() => setReport(true)}>{t('Report {v}', { v: name })}</Button>
        </div>
      </div>
      {report && <ReportPerson who={p} onClose={() => setReport(false)} onDone={() => void reload()} />}
    </div>
  );
}

/** One of their trackers: which days, how much, and a way to say something about it. */
function Tracker({ c, onNote }: { c: PartnerCard; onNote: () => void }) {
  const a = TRACKER[c.module];
  if (!a) return null;
  const figures = cardFigures(c);
  const days = c.week.filter(Boolean).length;
  return (
    <div className="card">
      <div className="card-head">
        <Glyph name={a.icon} size={18} color={a.color} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span className="card-title" style={{ display: 'block' }}>{t(a.label)}</span>
          <span className="card-sub">{[t('{n} of the last 7 days', { n: num(days) }), c.streak >= 3 ? tn(c.streak, 'One day in a row', '{n} days in a row') : null].filter(Boolean).join(' · ')}</span>
        </span>
        {c.today && <span className="badge good">{t('Done today')}</span>}
        {c.level >= 3 && <Button size="sm" icon="chat" onClick={onNote}>{t('Leave a note')}</Button>}
      </div>
      <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 24, alignItems: 'center' }}>
        <WeekBars week={c.week} color={a.color} height={20} />
        <div className="row" style={{ gap: 24 }}>
          {figures.map((s) => (
            <div key={s.label}>
              <div style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{s.value}</div>
              <div className="faint" style={{ fontSize: 12 }}>{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Chat({ p, about, setAbout, reload }: { p: PartnerInfo; about: string | null; setAbout: (m: string | null) => void; reload: () => Promise<void> }) {
  const act = useAct();
  const list = useRef<HTMLDivElement>(null);
  const label = (m: string) => (isPartnerModule(m) ? t(TRACKER[m].label) : m);
  // What a message may be about: anything, once the chat is on, and each tracker of theirs that takes notes.
  const topics: (string | null)[] = [...(p.chat.open ? [null] : []), ...p.cards.filter((c) => c.level >= 3).map((c) => c.module)];
  const at = topics.includes(about) ? about : topics[0] ?? null;
  const count = p.notes.length;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [count]);
  // On screen, so they've been read.
  useEffect(() => {
    if (!p.unread) return;
    api.markPartnerSeen().then(
      () => {
        const cur = getLive<PartnerState>('partner');
        if (cur?.partner) putLive('partner', { ...cur, partner: { ...cur.partner, unread: 0 } });
        const news = getLive<{ messages: number }>('news');
        if (news) putLive('news', { ...news, messages: 0 });
      },
      () => {}
    );
  }, [p.unread]);
  const send = async (body: string) => {
    const ok = await act(() => api.sendPartnerNote({ module: at, body }));
    if (ok) await reload();
    return !!ok;
  };
  return (
    <div className="card" data-tip="chat">
      <div className="card-head"><span className="card-title">{t('Messages')}</span></div>
      <div ref={list} className="card-body" style={{ maxHeight: 420, overflowY: 'auto' }}>
        {count ? (
          <Talk list={p.notes.map((n) => ({ ...n, tag: n.module ? label(n.module) : undefined }))} />
        ) : (
          <div className="muted">{t('Nothing here yet. A short, specific note lands better than a general one: “you’ve missed two days of workouts” beats “keep going”.')}</div>
        )}
      </div>
      <div style={{ padding: 12, borderTop: '1px solid var(--line-soft)' }}>
        {!topics.length ? (
          <div className="faint" style={{ fontSize: 12 }}>{t('You can’t send anything yet. {name} needs to open a tracker for comments, or you both need to turn on chat.', { name: firstName(p.name) })}</div>
        ) : (
          <>
            {topics.length > 1 && (
              <div role="radiogroup" aria-label={t('About')} className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                {topics.map((m) => <button key={m ?? 'chat'} type="button" role="radio" aria-checked={m === at} className={`note-pick${m === at ? ' on' : ''}`} style={{ minHeight: 28 }} onClick={() => setAbout(m)}>{m === null ? t('Chat') : label(m)}</button>)}
              </div>
            )}
            <Composer placeholder={at === null ? t('Message…') : t('Note about {module}…', { module: label(at) })} send={send} />
          </>
        )}
      </div>
    </div>
  );
}

/** What they can see of yours, tracker by tracker. */
function Sharing({ name, levels, onChange, children }: { name: string; levels: Levels; onChange: (module: string, level: ShareLevel) => void; children?: React.ReactNode }) {
  return (
    <div className="card" data-tip="sees">
      <div className="card-head"><span className="card-title">{t('What {v} can see', { v: name })}</span></div>
      {PARTNER_MODULES.map((m) => {
        const level = asLevel(levels[m] ?? 0);
        const label = t(TRACKER[m].label);
        return (
          <div key={m} className="list-row">
            <Glyph name={TRACKER[m].icon} size={18} color={level ? TRACKER[m].color : 'var(--text-3)'} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontWeight: 500 }}>{label}</span>
              <span className="faint" style={{ fontSize: 12 }}>{SHARE_LEVELS[level].blurb}</span>
            </span>
            <select className="select" aria-label={label} value={level} onChange={(e) => onChange(m, asLevel(e.target.value))} style={{ width: 184, flex: 'none' }}>
              {SHARE_LEVELS.map((l) => <option key={l.level} value={l.level}>{l.label}</option>)}
            </select>
          </div>
        );
      })}
      {children}
      <div className="faint" style={{ fontSize: 12, padding: '12px 16px', borderTop: '1px solid var(--line-soft)' }}>
        {asLevel(levels.finances ?? 0) > 0 ? t('Money never shows balances or account names, only whether you logged and what you spent this week.') : t('You can change this any time, and it counts from the next time {v} looks.', { v: name })}
      </div>
    </div>
  );
}
