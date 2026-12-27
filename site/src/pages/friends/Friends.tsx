import React, { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
// Shared notes are written in the journal's faces.
import '@core/brandFonts';
import { AREA, AREAS, FIRST_SHOWS, firstName, goalLine, newsCount, partLine, ranked, waitingInvite, type Area, type Board as BoardData, type BoardBy, type BoardRow, type Friend, type FriendsInfo } from '@core/lib/friends';
import { getLive, putLive } from '@core/lib/live';
import { dayKey } from '@core/lib/format';
import { api } from '../../api';
import { useData, useStore } from '../../store';
import { date, listJoin, num, t, tn } from '../../i18n';
import { Avatar, Button, Drawer, Empty, Seg, Switch } from '../../ui/kit';
import { PageTabs } from '../../layout/Shell';
import { AddFriend } from './AddFriend';
import { Partner } from './Partner';
import { SharedNotes } from './SharedNotes';
import { ReportPerson } from './ReportPerson';
import { AreaIcon, Failed, Person, Ring, Wait, WeekBars, useAct, useBoard, useFriends, useNews, usePartner } from './data';

// Friends, the phone app's pages (web/src/screens/friends) laid out for a
// desk: the leaderboard as a table with every area side by side, one friend in
// a panel, and the accountability partner and shared notes on tabs. Nothing
// runs until someone chooses what their friends see.

export function Friends() {
  const nav = useNavigate();
  const loc = useLocation();
  const { data: f, error, reload, set } = useFriends();
  const { data: news } = useNews();
  const [adding, setAdding] = useState(false);
  const partnerNews = news ? news.partnerAsks + news.messages : 0;

  useEffect(() => {
    void api.countUse(dayKey(), 'friends_open').catch(() => {});
  }, []);
  // Here to add someone: from another page's button, or an invite link (App.tsx).
  const wants = !!(loc.state as { add?: boolean } | null)?.add || !!waitingInvite();
  useEffect(() => {
    if (!wants || !f?.started) return;
    setAdding(true);
    if (loc.state) nav('/friends', { replace: true, state: null });
  }, [wants, f?.started]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <div className="page-head">
        <div style={{ flex: 1 }}>
          <h1 className="page-title">{t('Friends')}</h1>
          <div className="page-sub">{t('See how each other’s weeks are going, and keep one another at it.')}</div>
        </div>
        {f?.started && <Button tip="add" kind="primary" icon="addPerson" onClick={() => setAdding(true)}>{t('Add friends')}</Button>}
      </div>
      {!f ? (
        <div className="card">{error ? <Failed why={error} again={reload} /> : <Wait rows={5} />}</div>
      ) : !f.started ? (
        <Begin onDone={set} />
      ) : (
        <>
          <PageTabs
            tabs={[
              { to: '/friends', label: t('Leaderboard'), end: true, badge: news ? newsCount(news) - partnerNews : 0 },
              { to: '/friends/partner', label: t('Accountability partner'), badge: partnerNews },
              { to: '/friends/notes', label: t('Shared notes'), badge: news?.notes },
            ]}
          />
          <Routes>
            <Route index element={<Home f={f} set={set} add={() => setAdding(true)} />} />
            <Route path="partner" element={<Partner />} />
            <Route path="notes/*" element={<SharedNotes f={f} />} />
            <Route path="*" element={<Navigate to="/friends" replace />} />
          </Routes>
          {adding && <AddFriend f={f} set={set} onClose={() => setAdding(false)} />}
        </>
      )}
    </div>
  );
}

/** The areas friends can see, as switches. */
function Shows({ shows, onChange }: { shows: Area[]; onChange: (next: Area[]) => void }) {
  return (
    <>
      {AREAS.map((a) => (
        <div key={a} className="list-row">
          <AreaIcon a={a} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontWeight: 500 }}>{t(AREA[a].label)}</span>
            <span className="faint" style={{ fontSize: 12 }}>{t(AREA[a].seen)}</span>
          </span>
          <Switch on={shows.includes(a)} label={t(AREA[a].label)} onChange={(on) => onChange(AREAS.filter((x) => (x === a ? on : shows.includes(x))))} />
        </div>
      ))}
    </>
  );
}

/** The first time: what it is, and what friends would see, before anything is shared. */
function Begin({ onDone }: { onDone: (f: FriendsInfo) => void }) {
  const act = useAct();
  const [shows, setShows] = useState<Area[]>(FIRST_SHOWS);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    const r = await act(() => api.setFriends({ shows }));
    setBusy(false);
    if (r) onDone(r);
  };
  return (
    <div className="card" style={{ maxWidth: 560, margin: '0 auto' }}>
      <Empty icon="friends" title={t('Keep each other going')}>{t('Connect with people you know, compare your weeks, and pick one as an accountability partner. It’s up to you, and you can stop any time.')}</Empty>
      <div className="card-head" style={{ borderTop: '1px solid var(--line-soft)' }}><span className="card-title">{t('What friends will see')}</span></div>
      <Shows shows={shows} onChange={setShows} />
      <div className="card-body" style={{ borderTop: '1px solid var(--line-soft)', display: 'grid', gap: 16 }}>
        <span className="faint" style={{ fontSize: 12 }}>{t('Friends see totals, never what you wrote or logged. Money is never shown.')}</span>
        <span><Button kind="primary" disabled={busy} onClick={() => void start()}>{t('Turn on Friends')}</Button></span>
      </div>
    </div>
  );
}

function Home({ f, set, add }: { f: FriendsInfo; set: (f: FriendsInfo) => void; add: () => void }) {
  const act = useAct();
  const news = useNews();
  const [open, setOpen] = useState<string | null>(null);
  const [days, setDays] = useState<'7' | '30'>('7');
  const done = async (run: () => Promise<FriendsInfo>, said?: string) => {
    const r = await act(run, said);
    if (r) set(r);
    void news.reload();
  };
  // As it was on arriving: marking them seen shouldn't take the line away while it's being read.
  const [cheered] = useState(() => [...new Set(f.cheers.filter((c) => c.fresh).map((c) => firstName(c.name)))]);
  const fresh = !!news.data && news.data.cheers + news.data.joined > 0;
  useEffect(() => {
    if (!fresh) return;
    api.friendsSeen().then(() => news.data && putLive('news', { ...news.data, cheers: 0, joined: 0 }), () => {});
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = f.friends.find((x) => x.id === open);

  return (
    <>
      {cheered.length > 0 && (
        <div className="banner" role="status" style={{ marginBottom: 16 }}>
          <span style={{ color: 'var(--area-todo)', display: 'flex' }}><Heart on /></span>
          {cheered.length > 3 ? tn(cheered.length, 'One friend cheered you on', '{n} friends cheered you on') : t('{names} cheered you on', { names: listJoin(cheered) })}
        </div>
      )}
      <div className="grid">
        <div className="c8">
          <Board f={f} days={days} setDays={setDays} onOpen={setOpen} add={add} />
        </div>
        <div className="c4" style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
          {f.asks.length > 0 && (
            <div className="card">
              <div className="card-head"><span className="card-title">{tn(f.asks.length, 'One request', '{n} requests')}</span></div>
              {f.asks.map((a) => (
                <div key={a.id} className="list-row">
                  <Person who={a} note={t('Wants to connect')}>
                    <Button size="sm" kind="ghost" title={t('Say no to {name}', { name: a.name })} onClick={() => done(() => api.declineFriend(a.id))}>{t('No')}</Button>
                    <Button size="sm" kind="primary" title={t('Accept {name}', { name: a.name })} onClick={() => done(() => api.acceptFriend(a.id), t('You and {name} are connected', { name: firstName(a.name) }))}>{t('Accept')}</Button>
                  </Person>
                </div>
              ))}
            </div>
          )}
          {f.asked.length > 0 && (
            <div className="card">
              <div className="card-head"><span className="card-title">{t('Waiting for an answer')}</span></div>
              {f.asked.map((a) => (
                <div key={a.id} className="list-row">
                  <Person who={a} size={30}><Button size="sm" kind="ghost" onClick={() => done(() => api.removeFriend(a.id))}>{t('Take back')}</Button></Person>
                </div>
              ))}
            </div>
          )}
          <WhatTheySee f={f} set={set} />
        </div>
      </div>
      {who && <OneFriend who={who} days={days} setDays={setDays} set={set} onClose={() => setOpen(null)} />}
    </>
  );
}

/** Each switch takes effect as it's clicked, for the next time any of them looks. */
function WhatTheySee({ f, set }: { f: FriendsInfo; set: (f: FriendsInfo) => void }) {
  const act = useAct();
  const change = async (shows: Area[]) => {
    set({ ...f, shows });
    const r = await act(() => api.setFriends({ shows }));
    set(r ?? f);
    if (r) for (const d of [7, 30] as const) void api.friendsBoard(d).then((b) => putLive(`board:${d}`, b), () => {});
  };
  return (
    <div className="card" data-tip="shows">
      <div className="card-head"><span className="card-title">{t('What friends see')}</span></div>
      <Shows shows={f.shows} onChange={(n) => void change(n)} />
      <div className="faint" style={{ fontSize: 12, padding: '12px 16px', borderTop: '1px solid var(--line-soft)' }}>{t('Friends see totals, never what you wrote or logged. Money is never shown.')}</div>
    </div>
  );
}

function Board({ f, days, setDays, onOpen, add }: { f: FriendsInfo; days: '7' | '30'; setDays: (d: '7' | '30') => void; onOpen: (id: string) => void; add: () => void }) {
  const me = useData().profile;
  const [by, setBy] = useState<BoardBy>('all');
  const { data: b, error, reload } = useBoard(days === '7' ? 7 : 30);
  const people = useMemo(() => new Map(f.friends.map((x) => [x.id, x])), [f.friends]);
  const rows = b?.rows ?? [];
  const used = AREAS.filter((a) => rows.some((r) => r.parts[a]));
  const at: BoardBy = by !== 'all' && !used.includes(by) ? 'all' : by;
  const head = (k: BoardBy, label: string) => (
    <th key={k} className="r" aria-sort={at === k ? 'descending' : undefined}>
      <button type="button" className={`th-btn${at === k ? ' on' : ''}`} onClick={() => setBy(k)}>{label}</button>
    </th>
  );
  return (
    <div className="card" data-tip="board">
      <div className="card-head">
        <span className="card-title" style={{ flex: 1 }}>{t('Leaderboard')}</span>
        <Seg value={days} onChange={setDays} options={[['7', t('Last 7 days')], ['30', t('Last 30 days')]]} />
      </div>
      {!b ? (
        error ? <Failed why={error} again={reload} /> : <Wait rows={4} />
      ) : (
        <div className="table-wrap">
          <table className="t">
            <thead>
              <tr>
                <th className="r" style={{ width: 44 }}>{t('Place')}</th>
                <th>{t('Name')}</th>
                {head('all', t('Score'))}
                {used.map((a) => head(a, t(AREA[a].label)))}
                <th className="r">{t('Days in a row')}</th>
                <th style={{ width: 52 }} />
              </tr>
            </thead>
            <tbody>
              {ranked(rows, at).map(({ row, place }) => {
                const who = row.me ? { name: me.name || t('You'), avatar: me.avatar ?? null } : people.get(row.id);
                if (!who) return null;
                return (
                  <tr key={row.id} className={row.me ? 'sel' : 'click'} onClick={row.me ? undefined : () => onOpen(row.id)}>
                    <td className="r" style={{ fontWeight: 600, color: place === 1 ? 'var(--area-counters)' : 'var(--text-2)', fontVariantNumeric: 'tabular-nums' }}>{place == null ? '' : num(place)}</td>
                    <td>
                      <span className="row" style={{ gap: 12 }}>
                        <Ring pct={at === 'all' ? row.score : row.parts[at]?.pct ?? null} color={at === 'all' ? undefined : AREA[at].color} size={42}><Avatar name={who.name} src={who.avatar} size={32} /></Ring>
                        {row.me ? <b style={{ fontWeight: 600 }}>{t('You')}</b> : <button type="button" className="link-plain own-words" onClick={(e) => (e.stopPropagation(), onOpen(row.id))}>{who.name}</button>}
                      </span>
                    </td>
                    <td className="r" style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{row.score == null ? <span className="faint">–</span> : t('{n}%', { n: num(row.score) })}</td>
                    {used.map((a) => {
                      const p = row.parts[a];
                      return (
                        <td key={a} className="r" title={p ? partLine(a, p) : a in row.parts ? t('Nothing yet') : t('Not showing this')} style={{ fontVariantNumeric: 'tabular-nums' }}>
                          {p ? t('{n}%', { n: num(p.pct) }) : <span className="faint">–</span>}
                        </td>
                      );
                    })}
                    <td className="r" style={{ fontVariantNumeric: 'tabular-nums' }}>{row.streak ? num(row.streak) : <span className="faint">–</span>}</td>
                    <td className="r">{!row.me && <Cheer row={row} name={who.name} />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!f.friends.length && (
        <div style={{ borderTop: '1px solid var(--line-soft)' }}>
          <Empty icon="friends" title={t('It’s just you so far')} action={<Button kind="primary" icon="addPerson" onClick={add}>{t('Add your first friend')}</Button>}>{t('Send someone your link, or look for them by number or email.')}</Empty>
        </div>
      )}
      <div className="faint" style={{ fontSize: 12, padding: '12px 16px', borderTop: '1px solid var(--line-soft)' }}>{t('The score is how much of your own plan you kept, so nobody has to do more than they set out to.')}</div>
    </div>
  );
}

const Heart = ({ on }: { on: boolean }) => (
  <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden style={{ fill: on ? 'var(--area-todo)' : 'none', stroke: 'var(--area-todo)', strokeWidth: 1.9, strokeLinejoin: 'round' }}>
    <path d="M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 5.5-8 10.2-8 10.2z" />
  </svg>
);

/** One a day to each friend: a heart that fills. */
function Cheer({ row, name, label }: { row: BoardRow; name: string; label?: boolean }) {
  const { toast } = useStore();
  const act = useAct();
  const cheer = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (row.cheered) return;
    const mark = (cheered: boolean) => {
      for (const d of [7, 30] as const) {
        const b = getLive<BoardData>(`board:${d}`);
        if (b) putLive(`board:${d}`, { ...b, rows: b.rows.map((r) => (r.id === row.id ? { ...r, cheered } : r)) });
      }
    };
    mark(true);
    if (await act(() => api.cheerFriend(row.id))) toast(t('{name} will see your cheer', { name: firstName(name) }));
    else mark(false);
  };
  const said = row.cheered ? t('You cheered {name} today', { name }) : t('Cheer {name} on', { name });
  return (
    <button type="button" className={`btn${label ? '' : ' ghost icon'}`} aria-pressed={row.cheered} aria-label={said} title={said} onClick={cheer}>
      <Heart on={row.cheered} />
      {label && (row.cheered ? t('Cheered today') : t('Cheer {name} on', { name: firstName(name) }))}
    </button>
  );
}

/** One friend: how their week went, in the areas they show, and what to do together. */
function OneFriend({ who, days, setDays, set, onClose }: { who: Friend; days: '7' | '30'; setDays: (d: '7' | '30') => void; set: (f: FriendsInfo) => void; onClose: () => void }) {
  const nav = useNavigate();
  const { confirm } = useStore();
  const act = useAct();
  const { data: p } = usePartner();
  const { data: b, error, reload } = useBoard(days === '7' ? 7 : 30);
  const [report, setReport] = useState(false);
  const row = b?.rows.find((r) => r.id === who.id);
  const shown = AREAS.filter((a) => row && a in row.parts);
  const name = firstName(who.name);

  const leave = async (q: { title: string; message: string; confirm: string }, run: () => Promise<FriendsInfo>, said: string) => {
    if (!(await confirm({ ...q, danger: true }))) return;
    const r = await act(run, said);
    if (!r) return;
    onClose();
    set(r);
  };

  return (
    <Drawer title={who.name} sub={t('Friends since {date}', { date: date(who.since, { month: 'long', year: 'numeric' }) })} onClose={onClose}>
      <div className="row" style={{ gap: 16, marginBottom: 20 }}>
        <Ring pct={row?.score ?? null} size={72}><Avatar name={who.name} src={who.avatar} size={58} /></Ring>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontSize: 20, fontWeight: 600, letterSpacing: '-0.015em' }}>{row?.score != null ? t('{n}% of the plan kept', { n: num(row.score) }) : t('No score yet')}</span>
          {row && row.streak > 1 && <span className="muted">{tn(row.streak, 'One day in a row', '{n} days in a row')}</span>}
        </span>
        {row && <Cheer row={row} name={who.name} label />}
      </div>
      <div style={{ marginBottom: 12 }}><Seg full value={days} onChange={setDays} options={[['7', t('Last 7 days')], ['30', t('Last 30 days')]]} /></div>
      {!b ? (
        error ? <Failed why={error} again={reload} /> : <Wait rows={2} />
      ) : shown.length ? (
        <div style={{ display: 'grid', gap: 12 }}>
          {shown.map((a) => {
            const part = row!.parts[a];
            return (
              <div key={a} className="card card-pad">
                <div className="row" style={{ gap: 12, marginBottom: part ? 12 : 0 }}>
                  <AreaIcon a={a} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600 }}>{t(AREA[a].label)}</span>
                    <span className="faint" style={{ fontSize: 12 }}>{part ? [partLine(a, part), goalLine(a, part)].filter(Boolean).join(' · ') : t('Nothing yet')}</span>
                  </span>
                  {part && <span style={{ fontSize: 16, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{t('{n}%', { n: num(part.pct) })}</span>}
                </div>
                {part && <WeekBars week={part.week} color={AREA[a].color} height={22} />}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card"><Empty title={t('{name} isn’t showing anything yet.', { name })} /></div>
      )}
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 20 }}>
        <Button icon="pencil" onClick={() => nav('/friends/notes/new', { state: { people: [who.id] } })}>{t('Write {name} a note', { name })}</Button>
        <Button icon="handshake" onClick={() => nav('/friends/partner', { state: { ask: who.id } })}>
          {who.partner ? t('Your accountability partner') : p?.asks.some((x) => x.id === who.id) ? t('{name} asked you', { name }) : p?.partner ? t('Accountability partner') : t('Ask {name} to check in on you', { name })}
        </Button>
      </div>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 24, paddingTop: 16, borderTop: '1px solid var(--line-soft)' }}>
        <Button size="sm" kind="danger" onClick={() => leave({ title: t('Remove {name}?', { name }), message: t('You stop seeing each other’s weeks, and notes you shared with each other go from both sides. {name} isn’t told.', { name }), confirm: t('Remove') }, () => api.removeFriend(who.id), t('{name} was removed', { name }))}>{t('Remove friend')}</Button>
        <Button size="sm" kind="danger" onClick={() => leave({ title: t('Block {name}?', { name }), message: t('You’re no longer connected, and {name} can’t find you or ask again. They aren’t told.', { name }), confirm: t('Block') }, () => api.blockFriend(who.id), t('{name} is blocked', { name }))}>{t('Block')}</Button>
        <Button size="sm" kind="danger" onClick={() => setReport(true)}>{t('Report')}</Button>
      </div>
      {report && <ReportPerson who={who} onClose={() => setReport(false)} onDone={onClose} />}
    </Drawer>
  );
}
