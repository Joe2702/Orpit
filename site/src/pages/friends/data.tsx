import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Ring as CoreRing, WeekBars as CoreBars } from '@core/FriendParts';
import { Glyph } from '@core/lib/appIcons';
import { AREA, type Area, type FriendsInfo } from '@core/lib/friends';
import { useLive } from '@core/lib/live';
import { api } from '../../api';
import { useStore } from '../../store';
import { t } from '../../i18n';
import { Avatar, Button, Empty } from '../../ui/kit';

// What the friends, partner and shared notes pages share. Everything here is
// other people's news, so it's asked for on opening a page and on coming back
// to the tab, and never kept in the browser (lib/live).

export const useFriends = () => useLive('friends', api.friends);
export const useNews = (on = true) => useLive(on ? 'news' : null, api.friendNews);
export const useBoard = (days: 7 | 30) => useLive(`board:${days}`, () => api.friendsBoard(days));
export const usePartner = (every = 0) => useLive('partner', api.partner, every);
export const useSharedNotes = () => useLive('notes', () => api.sharedNotes().then((r) => r.notes));

/** Do it, say so, and hand back the answer; null when it didn't work, which has been said too. */
export function useAct() {
  const { toast } = useStore();
  return async <T,>(run: () => Promise<T>, said?: string): Promise<T | null> => {
    try {
      const r = await run();
      if (said) toast(said);
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : t('That didn’t save.'), { bad: true });
      return null;
    }
  };
}

export interface Who { name: string; avatar: string | null }

export function Person({ who, note, size = 36, children, strong }: { who: Who; note?: React.ReactNode; size?: number; children?: React.ReactNode; strong?: boolean }) {
  return (
    <>
      <Avatar name={who.name} src={who.avatar} size={size} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="own-words truncate" style={{ fontWeight: strong ? 600 : 500 }}>{who.name}</span>
        {note && <span className="faint" style={{ display: 'block', fontSize: 12 }}>{note}</span>}
      </span>
      {children}
    </>
  );
}

export const AreaIcon = ({ a, size = 18 }: { a: Area; size?: number }) => <Glyph name={AREA[a].icon} size={size} color={AREA[a].color} />;

/** The phone app's ring and week bars, in this site's colours. */
export const Ring = (p: React.ComponentProps<typeof CoreRing>) => <span className="core-look"><CoreRing {...p} /></span>;
export const WeekBars = (p: React.ComponentProps<typeof CoreBars>) => <div className="core-look"><CoreBars {...p} /></div>;

export function Wait({ rows = 3 }: { rows?: number }) {
  return <div style={{ padding: 16, display: 'grid', gap: 12 }}>{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height: 36 }} />)}</div>;
}

export function Failed({ why, again }: { why: string; again: () => void }) {
  return <Empty icon="alert" title={t('Can’t load this right now')} action={<Button icon="repeat" onClick={again}>{t('Try again')}</Button>}>{why}</Empty>;
}

/** Nobody to do it with yet: over to Friends, which adds them. */
export function NoFriends({ f, icon, title, children }: { f: FriendsInfo; icon: 'handshake' | 'journal'; title: string; children: React.ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="card">
      <Empty icon={icon} title={title} action={<Button kind="primary" icon="addPerson" onClick={() => nav('/friends', { state: { add: f.started } })}>{t('Add a friend')}</Button>}>
        {children}
      </Empty>
    </div>
  );
}

/** A choice of people, one or several. */
export function People<T extends Who & { id: string }>({ list, on, pick, many, label, note }: { list: T[]; on: string[]; pick: (id: string) => void; many?: boolean; label: string; note?: (p: T) => React.ReactNode }) {
  return (
    <div role={many ? 'group' : 'radiogroup'} aria-label={label} style={{ display: 'grid', gap: 4 }}>
      {list.map((p) => {
        const is = on.includes(p.id);
        return (
          <button key={p.id} type="button" role={many ? 'checkbox' : 'radio'} aria-checked={is} className={`person-pick${is ? ' on' : ''}`} onClick={() => pick(p.id)}>
            <Person who={p} note={note?.(p)} size={32} />
            <span aria-hidden className={`check round${is ? ' on' : ''}`}>
              {is && <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7.5l2.8 2.8L11 4.5" /></svg>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
