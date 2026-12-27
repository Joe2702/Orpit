import React, { useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { SectionLabel, Segmented } from '../../ui';
import { Ring, WeekBars } from '../../FriendParts';
import { Glyph } from '../../lib/appIcons';
import { AREA, AREAS, firstName, goalLine, partLine, type FriendsInfo } from '../../lib/friends';
import { date, num, t, tn } from '../../i18n';
import { Cheer } from './Friends';
import { Face, Failed, IconSpot, Line, Page, Waiting, card, useBoard, useFriends, usePartner } from './parts';

/** One friend: how their week went, in the areas they show, and what to do together. */
export function Friend() {
  const { screenData, go, back, open, confirm, haptic, showToast } = useStore();
  const id = String(screenData?.id ?? '');
  const { data: f, error, reload, set } = useFriends();
  const { data: p } = usePartner();
  const [days, setDays] = useState<7 | 30>(7);
  const { data: b, error: boardError, reload: again } = useBoard(days);
  const who = f?.friends.find((x) => x.id === id);
  const row = b?.rows.find((r) => r.id === id);

  if (!who) return <Page title={t('Friend')}>{!f && !error ? <Waiting /> : <Failed why={error ?? t('You’re not friends any more')} again={reload} />}</Page>;
  const name = firstName(who.name);

  const leave = async (q: { title: string; message: string; yes: string }, run: () => Promise<FriendsInfo>, said: string) => {
    if (!(await confirm({ title: q.title, message: q.message, confirmLabel: q.yes }))) return;
    haptic();
    try {
      set(await run());
      showToast(said);
      back();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
  };

  const shown = AREAS.filter((a) => row && a in row.parts);
  return (
    <Page title={who.name}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', marginBottom: 20 }}>
        <Ring pct={row?.score ?? null} size={100}><Face who={who} size={84} /></Ring>
        <div style={{ fontSize: 'var(--t-title1)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', marginTop: 12 }}>
          {row?.score != null ? t('{n}% of the plan kept', { n: num(row.score) }) : t('No score yet')}
        </div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4 }}>
          {[row && row.streak > 1 ? tn(row.streak, 'One day in a row', '{n} days in a row') : null, t('Friends since {date}', { date: date(who.since, { month: 'long', year: 'numeric' }) })].filter(Boolean).join(' · ')}
        </div>
      </div>

      {row && <div style={{ marginBottom: 20 }}><Cheer row={row} name={who.name} big /></div>}

      <Segmented label={t('Time')} options={[{ value: 7, label: t('Last 7 days') }, { value: 30, label: t('Last 30 days') }]} value={days} onChange={setDays} style={{ marginBottom: 12 }} />
      {!b ? (
        boardError ? <Failed why={boardError} again={again} /> : <Waiting rows={2} />
      ) : shown.length ? (
        <div style={{ display: 'grid', gap: 12, marginBottom: 24 }}>
          {shown.map((a) => {
            const part = row!.parts[a];
            return (
              <div key={a} style={{ ...card, padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: part ? 16 : 0 }}>
                  <Glyph name={AREA[a].icon} size={22} color={AREA[a].color} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{t(AREA[a].label)}</div>
                    <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{part ? [partLine(a, part), goalLine(a, part)].filter(Boolean).join(' · ') : t('Nothing yet')}</div>
                  </div>
                  {part && <span style={{ fontSize: 'var(--t-title3)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{t('{n}%', { n: num(part.pct) })}</span>}
                </div>
                {part && <WeekBars week={part.week} color={AREA[a].color} />}
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ ...card, padding: 20, textAlign: 'center', fontSize: 'var(--t-sub)', color: 'var(--text2)', marginBottom: 24 }}>{t('{name} isn’t showing anything yet.', { name })}</div>
      )}

      <SectionLabel>{t('Together')}</SectionLabel>
      <div style={{ ...card, marginBottom: 24 }}>
        <Line icon={<IconSpot><Glyph name="notebook" size={21} color="var(--amber)" /></IconSpot>} title={t('Write {name} a note', { name })} onClick={() => go('sharedNoteEdit', { people: [id] })} />
        <Line
          icon={<IconSpot><Glyph name="handshake" size={21} color="var(--indigo)" /></IconSpot>}
          title={who.partner ? t('Your accountability partner') : t('Accountability partner')}
          note={who.partner ? undefined : p?.asks.some((x) => x.id === id) ? t('{name} asked you', { name }) : p?.asked.some((x) => x.id === id) ? t('Waiting for {name}', { name }) : p?.partner ? t('You already have one') : t('Ask {name} to check in on you', { name })}
          onClick={() => go('partner', { ask: id })}
          last
        />
      </div>

      <div style={{ ...card }}>
        <Line title={t('Remove friend')} onClick={() => leave({ title: t('Remove {name}?', { name }), message: t('You stop seeing each other’s weeks, and notes you shared with each other go from both sides. {name} isn’t told.', { name }), yes: t('Remove') }, () => api.removeFriend(id), t('{name} was removed', { name }))} danger />
        <Line title={t('Block')} onClick={() => leave({ title: t('Block {name}?', { name }), message: t('You’re no longer connected, and {name} can’t find you or ask again. They aren’t told.', { name }), yes: t('Block') }, () => api.blockFriend(id), t('{name} is blocked', { name }))} danger />
        <Line title={t('Report')} onClick={() => open('partnerReport', { id, name: who.name, done: back })} danger last />
      </div>
    </Page>
  );
}
