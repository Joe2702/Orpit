import React, { useEffect, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { Pressable, SectionLabel, Segmented } from '../../ui';
import { Ring } from '../../FriendParts';
import { Glyph } from '../../lib/appIcons';
import { AREA, AREAS, FIRST_SHOWS, firstName, partLine, ranked, waitingInvite, type Area, type Board as BoardData, type BoardBy, type BoardRow, type FriendsInfo } from '../../lib/friends';
import { getLive, putLive } from '../../lib/live';
import { track } from '../../lib/usage';
import { listJoin, num, t, tn } from '../../i18n';
import { BigButton, Count, Face, Failed, Hello, IconSpot, Line, Page, Pill, RoundButton, SwitchRow, Waiting, card, small, useBoard, useFriends, useNews, usePartner, useSharedNotes } from './parts';

// Friends: who's waiting for an answer, the leaderboard, the accountability
// partner and the shared notes. Nothing here runs until someone turns it on by
// choosing what their friends see.

const AreaIcon = ({ a, size = 20 }: { a: Area; size?: number }) => <IconSpot><Glyph name={AREA[a].icon} size={size} color={AREA[a].color} /></IconSpot>;

/** The areas friends can see, as switches. */
export function Shows({ shows, onChange }: { shows: Area[]; onChange: (next: Area[]) => void }) {
  return (
    <div style={card}>
      {AREAS.map((a, i) => (
        <SwitchRow
          key={a}
          icon={<AreaIcon a={a} />}
          title={t(AREA[a].label)}
          note={t(AREA[a].seen)}
          on={shows.includes(a)}
          onChange={(on) => onChange(AREAS.filter((x) => (x === a ? on : shows.includes(x))))}
          last={i === AREAS.length - 1}
        />
      ))}
    </div>
  );
}

export function Friends() {
  const { go, open, haptic, showToast } = useStore();
  const { data: f, error, reload, set } = useFriends();
  const news = useNews();

  useEffect(() => {
    track('friends_open');
  }, []);
  // Here from an invite link (App.tsx): on to whose it is.
  const invited = !!f?.started && !!waitingInvite();
  useEffect(() => {
    if (invited) go('addFriends');
  }, [invited, go]);
  // Looked at: the badge on You goes, and stays gone.
  const fresh = !!news.data && news.data.cheers + news.data.joined > 0;
  useEffect(() => {
    if (!fresh || !f?.started) return;
    api
      .friendsSeen()
      .then(() => news.data && putLive('news', { ...news.data, cheers: 0, joined: 0 }))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fresh, f?.started]);

  if (!f) return <Page title={t('Friends')}>{error ? <Failed why={error} again={reload} /> : <Waiting />}</Page>;
  if (!f.started) return <Page title={t('Friends')}><Begin onDone={set} /></Page>;

  const act = async (run: () => Promise<FriendsInfo>, said?: string) => {
    haptic();
    try {
      set(await run());
      if (said) showToast(said);
      void news.reload();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
      void reload();
    }
  };

  return (
    <Page
      title={t('Friends')}
      end={<RoundButton label={t('Add friends')} tip="add" onClick={() => go('addFriends')}><Glyph name="addPerson" size={20} /></RoundButton>}
    >
      <Cheers f={f} />

      {f.asks.length > 0 && (
        <>
          <SectionLabel>{tn(f.asks.length, 'One request', '{n} requests')}</SectionLabel>
          <div style={{ ...card, marginBottom: 24 }}>
            {f.asks.map((a, i) => (
              <Line
                key={a.id}
                icon={<Face who={a} />}
                title={a.name}
                note={t('Wants to connect')}
                last={i === f.asks.length - 1}
                end={
                  <span style={{ display: 'flex', gap: 4, flex: 'none' }}>
                    <Pill kind="plain" label={t('Say no to {name}', { name: a.name })} onClick={() => act(() => api.declineFriend(a.id))}>{t('No')}</Pill>
                    <Pill label={t('Accept {name}', { name: a.name })} onClick={() => act(() => api.acceptFriend(a.id), t('You and {name} are connected', { name: firstName(a.name) }))}>{t('Accept')}</Pill>
                  </span>
                }
              />
            ))}
          </div>
        </>
      )}

      <Board f={f} />
      <Together />

      {f.asked.length > 0 && (
        <>
          <SectionLabel>{t('Waiting for an answer')}</SectionLabel>
          <div style={{ ...card, marginBottom: 24 }}>
            {f.asked.map((a, i) => (
              <Line key={a.id} icon={<Face who={a} size={36} />} title={a.name} last={i === f.asked.length - 1} end={<Pill kind="plain" onClick={() => act(() => api.removeFriend(a.id))}>{t('Take back')}</Pill>} />
            ))}
          </div>
        </>
      )}

      <div style={{ ...card, marginBottom: 8 }}>
        <Line
          tip="shows"
          icon={<IconSpot><Glyph name="shield" size={20} color="var(--text2)" /></IconSpot>}
          title={t('What friends see')}
          note={f.shows.length ? listJoin(f.shows.map((a) => t(AREA[a].label))) : t('Only your name and photo')}
          onClick={() => open('friendShows')}
          last
        />
      </div>
      <div style={{ ...small, margin: '0 4px 24px' }}>{t('Friends see totals, never what you wrote or logged. Money is never shown.')}</div>
    </Page>
  );
}

/** The first time: what it is, and what friends would see, before anything is shared. */
function Begin({ onDone }: { onDone: (f: FriendsInfo) => void }) {
  const { haptic, showToast } = useStore();
  const [shows, setShows] = useState<Area[]>(FIRST_SHOWS);
  const [busy, setBusy] = useState(false);
  const start = async () => {
    haptic();
    setBusy(true);
    try {
      onDone(await api.setFriends({ shows }));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
    setBusy(false);
  };
  return (
    <>
      <Hello icon={<Glyph name="people" size={30} />} title={t('Keep each other going')}>
        {t('Connect with people you know, compare your weeks, and pick one as an accountability partner. It’s up to you, and you can stop any time.')}
      </Hello>
      <SectionLabel>{t('What friends will see')}</SectionLabel>
      <Shows shows={shows} onChange={setShows} />
      <div style={{ ...small, margin: '8px 4px 20px' }}>{t('Friends see totals, never what you wrote or logged. Money is never shown.')}</div>
      <BigButton onClick={start} busy={busy}>{t('Turn on Friends')}</BigButton>
    </>
  );
}

/** Who cheered since they last looked. */
function Cheers({ f }: { f: FriendsInfo }) {
  // As it was on arriving: marking them seen shouldn't take the line away while it's being read.
  const [names] = useState(() => [...new Set(f.cheers.filter((c) => c.fresh).map((c) => firstName(c.name)))]);
  if (!names.length) return null;
  return (
    <div role="status" style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, padding: 16, marginBottom: 20, background: 'color-mix(in srgb, var(--area-todo) 9%, var(--surface))' }}>
      <Glyph name="heart" size={22} color="var(--area-todo)" />
      <div style={{ flex: 1, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>
        {names.length > 3 ? tn(names.length, 'One friend cheered you on', '{n} friends cheered you on') : t('{names} cheered you on', { names: listJoin(names) })}
      </div>
    </div>
  );
}

function Board({ f }: { f: FriendsInfo }) {
  const { go, state } = useStore();
  const [days, setDays] = useState<7 | 30>(7);
  const [by, setBy] = useState<BoardBy>('all');
  const { data: b, error, reload } = useBoard(days);
  const rows = b?.rows ?? [];
  const used = AREAS.filter((a) => rows.some((r) => r.parts[a]));
  const at: BoardBy = by !== 'all' && !used.includes(by) ? 'all' : by;
  const people = new Map(f.friends.map((x) => [x.id, x]));

  return (
    <div data-tip="board" style={{ marginBottom: 24 }}>
      <SectionLabel>{t('Leaderboard')}</SectionLabel>
      <Segmented label={t('Time')} options={[{ value: 7, label: t('Last 7 days') }, { value: 30, label: t('Last 30 days') }]} value={days} onChange={setDays} style={{ marginBottom: 12 }} />
      {used.length > 1 && (
        <div role="radiogroup" aria-label={t('Compare')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          {(['all', ...used] as BoardBy[]).map((k) => {
            const on = k === at;
            const col = k === 'all' ? 'var(--indigo)' : AREA[k].color;
            return (
              <Pressable key={k} role="radio" aria-checked={on} onClick={() => setBy(k)} className="press96 hit" style={{ minHeight: 32, padding: '4px 12px', borderRadius: 'var(--r-pill)', cursor: 'pointer', fontSize: 'var(--t-foot)', fontWeight: 600, color: on ? 'var(--text)' : 'var(--text2)', background: on ? `color-mix(in srgb, ${col} 18%, var(--surface))` : 'transparent', border: `1px solid ${on ? `color-mix(in srgb, ${col} 45%, transparent)` : 'var(--border)'}` }}>
                {k === 'all' ? t('All') : t(AREA[k].label)}
              </Pressable>
            );
          })}
        </div>
      )}
      {!b ? (
        error ? <Failed why={error} again={reload} /> : <Waiting />
      ) : (
        <div style={card}>
          {ranked(rows, at).map(({ row, pct, place }, i, all) => {
            const who = row.me ? { name: state!.profile.name || t('You'), avatar: state!.profile.avatar ?? null } : people.get(row.id);
            if (!who) return null;
            return <BoardLine key={row.id} row={row} who={who} pct={pct} place={place} by={at} last={i === all.length - 1} onOpen={() => (row.me ? null : go('friend', { id: row.id }))} />;
          })}
        </div>
      )}
      {!f.friends.length && (
        <div style={{ marginTop: 12 }}>
          <BigButton onClick={() => go('addFriends')}><Glyph name="addPerson" size={20} />{t('Add your first friend')}</BigButton>
        </div>
      )}
      <div style={{ ...small, margin: '8px 4px 0' }}>{t('The score is how much of your own plan you kept, so nobody has to do more than they set out to.')}</div>
    </div>
  );
}

function BoardLine({ row, who, pct, place, by, last, onOpen }: { row: BoardRow; who: { name: string; avatar: string | null }; pct: number | null; place: number | null; by: BoardBy; last: boolean; onOpen: () => void }) {
  const part = by === 'all' ? null : row.parts[by];
  const note =
    pct == null
      ? Object.keys(row.parts).length ? t('Nothing yet') : row.me ? t('You’re not showing anything') : t('Not showing this')
      : part && by !== 'all'
        ? partLine(by, part)
        : row.streak > 1
          ? tn(row.streak, 'One day in a row', '{n} days in a row')
          : listJoin(AREAS.filter((a) => row.parts[a]).map((a) => t(AREA[a].label)));
  const inside = (
    <>
      <span style={{ width: 22, flex: 'none', textAlign: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, color: place === 1 ? 'var(--area-counters)' : 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>{place == null ? '' : num(place)}</span>
      <Ring pct={pct} color={by === 'all' ? 'var(--indigo)' : AREA[by].color}><Face who={who} size={42} /></Ring>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', fontWeight: row.me ? 700 : 500, color: 'var(--text)' }}>{row.me ? t('You') : who.name}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{note}</div>
      </div>
      {pct != null && <span style={{ flex: 'none', fontSize: 'var(--t-title3)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{t('{n}%', { n: num(pct) })}</span>}
    </>
  );
  const look: React.CSSProperties = { flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', paddingInlineStart: 12 };
  return (
    <div style={{ display: 'flex', alignItems: 'center', paddingInlineEnd: row.me ? 52 : 8, borderBottom: last ? 'none' : '1px solid var(--hairline)', background: row.me ? 'color-mix(in srgb, var(--indigo) 7%, transparent)' : undefined }}>
      {row.me ? <div style={look}>{inside}</div> : <Pressable onClick={onOpen} className="pressRow" style={{ ...look, cursor: 'pointer', textAlign: 'start' }}>{inside}</Pressable>}
      {!row.me && <Cheer row={row} name={who.name} />}
    </div>
  );
}

/** One a day to each friend: a heart that fills. */
export function Cheer({ row, name, big }: { row: BoardRow; name: string; big?: boolean }) {
  const { haptic, showToast } = useStore();
  const cheer = async () => {
    if (row.cheered) return;
    haptic();
    const mark = (cheered: boolean) => {
      for (const d of [7, 30] as const) {
        const b = getLive<BoardData>(`board:${d}`);
        if (b) putLive(`board:${d}`, { ...b, rows: b.rows.map((r) => (r.id === row.id ? { ...r, cheered } : r)) });
      }
    };
    mark(true);
    try {
      await api.cheerFriend(row.id);
      showToast(t('{name} will see your cheer', { name: firstName(name) }));
    } catch (e) {
      mark(false);
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
  };
  const icon = (
    <svg width={big ? 20 : 22} height={big ? 20 : 22} viewBox="0 0 24 24" aria-hidden style={{ fill: row.cheered ? 'var(--area-todo)' : 'none', stroke: 'var(--area-todo)', strokeWidth: 1.9, strokeLinejoin: 'round', transition: 'fill .2s' }}>
      <path d="M12 19.5S4 14.8 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 5.5-8 10.2-8 10.2z" />
    </svg>
  );
  if (big) return <BigButton kind="soft" onClick={cheer} off={row.cheered}>{icon}{row.cheered ? t('Cheered today') : t('Cheer {name} on', { name: firstName(name) })}</BigButton>;
  return (
    <Pressable onClick={cheer} aria-pressed={row.cheered} aria-label={row.cheered ? t('You cheered {name} today', { name }) : t('Cheer {name} on', { name })} className="press92" style={{ width: 44, height: 44, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
      {icon}
    </Pressable>
  );
}

/** The accountability partner and the shared notes: the two things done with one person rather than all of them. */
function Together() {
  const { go } = useStore();
  const { data: p } = usePartner();
  const { data: notes } = useSharedNotes();
  const fresh = (notes ?? []).filter((n) => n.fresh).length;
  const ask = p?.asks[0];
  return (
    <>
      <SectionLabel>{t('Together')}</SectionLabel>
      <div style={{ ...card, marginBottom: 24 }}>
        <Line
          tip="partner"
          icon={p?.partner ? <Face who={p.partner} size={36} /> : <span style={{ width: 36, display: 'flex', justifyContent: 'center' }}><Glyph name="handshake" size={22} color="var(--indigo)" /></span>}
          title={p?.partner ? p.partner.name : t('Accountability partner')}
          note={
            p?.partner
              ? t('Your accountability partner')
              : ask
                ? t('{name} asked you', { name: firstName(ask.name) })
                : p?.asked.length
                  ? t('Waiting for {name}', { name: firstName(p.asked[0].name) })
                  : t('One friend who sees more and checks in')
          }
          end={<Count n={p ? (p.partner?.unread ?? p.asks.length) : 0} />}
          onClick={() => go('partner')}
        />
        <Line
          tip="notes"
          icon={<span style={{ width: 36, display: 'flex', justifyContent: 'center' }}><Glyph name="notebook" size={22} color="var(--amber)" /></span>}
          title={t('Shared notes')}
          note={notes?.length ? tn(notes.length, 'One note', '{n} notes') : t('Notes you and your friends share')}
          end={<Count n={fresh} />}
          onClick={() => go('sharedNotes')}
          last
        />
      </div>
    </>
  );
}
