import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { Pressable, SectionLabel, toggleKnob, toggleTrack } from '../ui';
import { WeekBars } from '../FriendParts';
import { FIRST_SHARES, PARTNER_MODULES, SHARE_LEVELS, asLevel, type ShareLevel } from '../lib/partner';
import { TRACKER, cardFigures, firstName, type Face as Person } from '../lib/friends';
import { Glyph } from '../lib/appIcons';
import { getLive, putLive } from '../lib/live';
import { track } from '../lib/usage';
import type { PartnerCard, PartnerInfo, PartnerState } from '../types';
import { date, num, t, tn } from '../i18n';
import { BigButton, Count, Face, Failed, Hello, IconSpot, Line, Page, Pill, Waiting, card, small, useFriends, usePartner } from './friends/parts';

// The accountability partner: one friend who sees more than the others, and
// can say something about it.
//
// Asking, and saying yes, both show what that shares before anything is.
// Afterwards the page leads with *them* (what they did this week) and puts
// what you show them lower down, always in reach: sharing can be turned down
// at any second and takes effect the next time they look.

type Levels = Record<string, ShareLevel>;

export function Partner() {
  const { data: st, error, reload } = usePartner();
  useEffect(() => {
    track('partner_open');
  }, []);
  return (
    <Page title={t('Accountability partner')}>
      {!st ? error ? <Failed why={error} again={reload} /> : <Waiting /> : st.partner ? <Together p={st.partner} st={st} reload={reload} /> : <Nobody st={st} reload={reload} />}
    </Page>
  );
}

// ---- Before there's one ----

function Nobody({ st, reload }: { st: PartnerState; reload: () => Promise<void> }) {
  const { go, open, screenData, haptic, showToast } = useStore();
  const { data: f } = useFriends();
  const [pick, setPick] = useState<string | null>(typeof screenData?.ask === 'string' ? screenData.ask : null);
  const [levels, setLevels] = useState<Levels>(FIRST_SHARES);
  const [busy, setBusy] = useState(false);

  const act = async (run: () => Promise<unknown>, said: string) => {
    haptic();
    setBusy(true);
    try {
      await run();
      showToast(said);
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
    await reload();
    setBusy(false);
  };

  const ask = st.asks[0];
  if (ask) {
    const name = firstName(ask.name);
    return (
      <>
        <Hello icon={<Face who={ask} size={64} />} title={t('{name} wants to be partners', { name })}>
          {t('You each choose what the other sees, and you can leave each other notes about it. Either of you can stop any time.')}
        </Hello>
        <Sharing name={name} levels={levels} onChange={(m, l) => setLevels({ ...levels, [m]: l })} />
        <div style={{ display: 'grid', gap: 8, marginBottom: 24 }}>
          <BigButton busy={busy} onClick={() => act(() => api.answerPartner({ id: ask.id, yes: true, shares: levels }), t('You and {name} are partners', { name }))}>{t('Accept')}</BigButton>
          <BigButton kind="soft" busy={busy} onClick={() => act(() => api.answerPartner({ id: ask.id, yes: false }), t('Said no. {name} isn’t told.', { name }))}>{t('Not now')}</BigButton>
        </div>
      </>
    );
  }

  const out = st.asked[0];
  const friends = f?.friends ?? [];
  const who = friends.find((x) => x.id === pick) ?? null;
  return (
    <>
      <Hello icon={<Glyph name="handshake" size={30} />} title={t('One friend who keeps you honest')}>
        {t('A partner sees more of your week than your other friends do, and can leave you a note about it. You choose exactly what.')}
      </Hello>

      {out ? (
        <div style={{ ...card, marginBottom: 24 }}>
          <Line icon={<Face who={out} />} title={out.name} note={t('Waiting for an answer')} end={<Pill kind="plain" busy={busy} onClick={() => act(() => api.unaskPartner(out.id), t('Request taken back'))}>{t('Take back')}</Pill>} last />
        </div>
      ) : !f ? (
        <Waiting rows={2} />
      ) : friends.length ? (
        <>
          <SectionLabel>{t('Who?')}</SectionLabel>
          <div role="radiogroup" aria-label={t('Who?')} style={{ ...card, marginBottom: 24 }}>
            {friends.map((x, i) => <Choice key={x.id} who={x} on={x.id === pick} role="radio" onClick={() => setPick(x.id)} last={i === friends.length - 1} />)}
          </div>
          {who && (
            <>
              <Sharing name={firstName(who.name)} levels={levels} onChange={(m, l) => setLevels({ ...levels, [m]: l })} />
              <div style={{ marginBottom: 24 }}>
                <BigButton busy={busy} onClick={() => act(() => api.askPartner({ id: who.id, shares: levels }), t('Request sent to {name}', { name: firstName(who.name) }))}>{t('Ask {name}', { name: firstName(who.name) })}</BigButton>
              </div>
            </>
          )}
        </>
      ) : (
        <div style={{ marginBottom: 24 }}>
          <div style={{ ...small, textAlign: 'center', marginBottom: 16 }}>{t('A partner is someone on your friends list, so add them there first.')}</div>
          <BigButton onClick={() => go(f.started ? 'addFriends' : 'friends')}><Glyph name="addPerson" size={20} />{t('Add a friend')}</BigButton>
        </div>
      )}

      {st.recent && (
        <div style={card}>
          <Line title={t('Report {v}, your last partner', { v: firstName(st.recent.name) })} onClick={() => open('partnerReport', { id: st.recent!.id, name: st.recent!.name, done: reload })} danger last />
        </div>
      )}
    </>
  );
}

/** A person to pick, with a tick. */
export function Choice({ who, on, note, onClick, last, role }: { who: Person; on: boolean; note?: string; onClick: () => void; last?: boolean; role: 'radio' | 'checkbox' }) {
  return (
    <Pressable block role={role} aria-checked={on} onClick={onClick} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', minHeight: 60, cursor: 'pointer', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
      <Face who={who} size={40} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span dir="auto" className="own-line" style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{who.name}</span>
        {note && <span style={{ display: 'block', fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>{note}</span>}
      </span>
      <span aria-hidden style={{ width: 24, height: 24, flex: 'none', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: on ? 'var(--indigo)' : 'transparent', border: on ? 'none' : '1.5px solid color-mix(in srgb, var(--text2) 45%, transparent)' }}>
        {on && <svg width="14" height="14" viewBox="0 0 14 14" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M3 7.5l2.8 2.8L11 4.5" /></svg>}
      </span>
    </Pressable>
  );
}

// ---- With one ----

function Together({ p, st, reload }: { p: PartnerInfo; st: PartnerState; reload: () => Promise<void> }) {
  const { go, open, confirm, haptic, showToast } = useStore();
  const name = firstName(p.name);
  const last = p.notes[p.notes.length - 1];

  // The control has to feel instant, and it's a switch on one's own data: if
  // it doesn't take, the reload puts it back.
  const change = async (now: Partial<PartnerInfo>, run: () => Promise<unknown>) => {
    haptic();
    const cur = getLive<PartnerState>('partner') ?? st;
    if (cur.partner) putLive('partner', { ...cur, partner: { ...cur.partner, ...now } });
    try {
      await run();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not save that'));
    }
    void reload();
  };

  const end = async () => {
    if (!(await confirm({ title: t('Stop being partners with {name}?', { name: p.name }), message: t('You both stop seeing each other’s trackers and messages straight away. You stay friends, and can be partners again later.'), confirmLabel: t('End partnership') }))) return;
    try {
      await api.endPartnership();
      showToast(t('Partnership ended'));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('That didn’t go through. Try again.'));
    }
    void reload();
  };

  return (
    <>
      <div style={{ ...card, marginBottom: 24 }}>
        <Line icon={<Face who={p} size={52} />} title={<b style={{ fontWeight: 700 }}>{p.name}</b>} note={t('Partners since {v}', { v: date(p.since, { day: 'numeric', month: 'short' }) })} />
        <Line
          icon={<IconSpot><Glyph name="chat" size={21} color="var(--indigo)" /></IconSpot>}
          title={t('Messages')}
          note={last ? `${last.mine ? t('You: ') : ''}${last.body.slice(0, 60)}` : p.chat.open ? t('Say hello') : t('Nothing yet')}
          end={<Count n={p.unread} />}
          onClick={() => go('partnerThread', { module: null })}
        />
        <Line icon={<IconSpot><Glyph name="notebook" size={21} color="var(--amber)" /></IconSpot>} title={t('Write {name} a note', { name })} onClick={() => go('sharedNoteEdit', { people: [p.id] })} last />
      </div>

      <SectionLabel>{t('{v}’s week', { v: name })}</SectionLabel>
      {p.cards.length ? (
        <div style={{ display: 'grid', gap: 12, marginBottom: 24 }}>
          {p.cards.map((c) => <Tracker key={c.module} c={c} notes={p.notes.filter((n) => n.module === c.module).length} onNote={() => go('partnerThread', { module: c.module })} />)}
        </div>
      ) : (
        <div style={{ ...card, padding: 20, textAlign: 'center', marginBottom: 24 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>{t('Nothing shared yet')}</div>
          <div style={small}>{t('{v} hasn’t opened any trackers to you. Sharing one of yours first is usually what gets it going.', { v: name })}</div>
        </div>
      )}

      <Sharing name={name} levels={p.myLevels as Levels} onChange={(m, l) => void change({ myLevels: { ...p.myLevels, [m]: l } }, () => api.setPartnerShare({ module: m, level: l }))} />

      <div style={{ ...card, marginBottom: 24 }}>
        <Line
          title={t('Chat')}
          note={p.chat.open ? t('Open. You can both message freely.') : p.chat.mine ? t('Waiting for {v} to turn it on too', { v: name }) : t('Both of you need to turn this on')}
          end={
            <Pressable className="hit" role="switch" aria-checked={p.chat.mine} aria-label={t('Chat')} onClick={() => void change({ chat: { ...p.chat, mine: !p.chat.mine, open: !p.chat.mine && p.chat.theirs } }, () => api.setPartnerShare({ module: 'chat', on: !p.chat.mine }))} style={toggleTrack(p.chat.mine)}>
              <div style={toggleKnob(p.chat.mine)} />
            </Pressable>
          }
          last
        />
      </div>

      <div style={card}>
        <Line title={t('End partnership')} onClick={() => void end()} danger />
        <Line title={t('Report {v}', { v: name })} onClick={() => open('partnerReport', { id: p.id, name: p.name, done: reload })} danger last />
      </div>
    </>
  );
}

/** One of their trackers: which days, how much, and a way to say something about it. */
function Tracker({ c, notes, onNote }: { c: PartnerCard; notes: number; onNote: () => void }) {
  const a = TRACKER[c.module];
  if (!a) return null;
  const figures = cardFigures(c);
  const days = c.week.filter(Boolean).length;
  return (
    <div style={{ ...card, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        <Glyph name={a.icon} size={22} color={a.color} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{t(a.label)}</div>
          {/* Days in the last week, not an unbroken run: one missed day showed
              "no streak", which reads as failure to both of them. */}
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>
            {[t('{n} of the last 7 days', { n: num(days) }), c.streak >= 3 ? tn(c.streak, 'One day in a row', '{n} days in a row') : null].filter(Boolean).join(' · ')}
          </div>
        </div>
        {c.today && <span style={{ flex: 'none', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)', background: `color-mix(in srgb, ${a.color} 18%, transparent)`, borderRadius: 'var(--r-pill)', padding: '4px 8px' }}>{t('Done today')}</span>}
      </div>
      <WeekBars week={c.week} color={a.color} height={22} />
      {figures.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 24px', marginTop: 16 }}>
          {figures.map((s) => (
            <div key={s.label} style={{ minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-callout)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{s.value}</div>
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{s.label}</div>
            </div>
          ))}
        </div>
      )}
      {c.level >= 3 && (
        <Pressable block onClick={onNote} className="press99" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, marginTop: 16, borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'color-mix(in srgb, var(--indigo) 10%, transparent)', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
          <Glyph name="chat" size={18} />
          {notes > 0 ? tn(notes, '{n} note', '{n} notes') : t('Leave a note')}
        </Pressable>
      )}
    </div>
  );
}

/** What they can see of yours, tracker by tracker, a step at a time. */
function Sharing({ name, levels, onChange }: { name: string; levels: Levels; onChange: (module: string, level: ShareLevel) => void }) {
  const [at, setAt] = useState<string | null>(null);
  return (
    <>
      <SectionLabel>{t('What {v} can see', { v: name })}</SectionLabel>
      <div style={{ ...card, marginBottom: 8 }}>
        {PARTNER_MODULES.map((m, i) => {
          const level = asLevel(levels[m] ?? 0);
          const shown = at === m;
          return (
            <div key={m} style={{ borderBottom: i === PARTNER_MODULES.length - 1 ? 'none' : '1px solid var(--hairline)' }}>
              <Pressable block aria-expanded={shown} onClick={() => setAt(shown ? null : m)} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', minHeight: 52, cursor: 'pointer' }}>
                <IconSpot><Glyph name={TRACKER[m].icon} size={20} color={level ? TRACKER[m].color : 'var(--text2)'} /></IconSpot>
                <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-body)', color: 'var(--text)' }}>{t(TRACKER[m].label)}</span>
                <span style={{ flex: 'none', fontSize: 'var(--t-sub)', color: level ? 'var(--indigo)' : 'var(--text2)', fontWeight: level ? 600 : 400 }}>{SHARE_LEVELS[level].label}</span>
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none', transform: shown ? 'rotate(180deg)' : 'none', transition: 'transform .2s' }}><path d="M4 6l4 4 4-4" /></svg>
              </Pressable>
              {shown && (
                <div role="radiogroup" aria-label={t(TRACKER[m].label)} style={{ padding: '0 16px 16px', display: 'grid', gap: 8 }}>
                  {SHARE_LEVELS.map((l) => {
                    const on = l.level === level;
                    return (
                      <Pressable key={l.level} role="radio" aria-checked={on} onClick={() => onChange(m, l.level)} className="press99" style={{ textAlign: 'start', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px', cursor: 'pointer', border: `1px solid ${on ? 'var(--indigo)' : 'var(--border)'}`, background: on ? 'color-mix(in srgb, var(--indigo) 10%, transparent)' : 'transparent' }}>
                        <span style={{ display: 'block', fontSize: 'var(--t-sub)', fontWeight: 600, color: on ? 'var(--indigo)' : 'var(--text)' }}>{l.label}</span>
                        <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{l.blurb}</span>
                      </Pressable>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div style={{ ...small, margin: '0 4px 24px' }}>
        {asLevel(levels.finances ?? 0) > 0
          ? t('Money never shows balances or account names, only whether you logged and what you spent this week.')
          : t('You can change this any time, and it counts from the next time {v} looks.', { v: name })}
      </div>
    </>
  );
}
