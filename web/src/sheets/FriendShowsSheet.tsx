import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { Shows } from '../screens/friends/Friends';
import { small, useFriends } from '../screens/friends/parts';
import { FIRST_SHOWS, type Area } from '../lib/friends';
import { t } from '../i18n';

/** What friends see: each switch takes effect as it's tapped, for the next time any of them looks. */
export function FriendShowsSheet() {
  const { haptic, showToast } = useStore();
  const { data: f, set } = useFriends();
  const [shows, setShows] = useState<Area[]>(f?.shows ?? FIRST_SHOWS);
  const change = async (next: Area[]) => {
    const before = shows;
    haptic();
    setShows(next);
    try {
      set(await api.setFriends({ shows: next }));
    } catch (e) {
      setShows(before);
      showToast(e instanceof Error ? e.message : t('Could not save that'));
    }
  };
  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0' }}>{t('What friends see')}</div>
      <div style={{ ...small, marginBottom: 16 }}>{t('Every friend sees the same. Your accountability partner has settings of their own.')}</div>
      <Shows shows={shows} onChange={(n) => void change(n)} />
      <div style={{ ...small, margin: '8px 4px 0' }}>{t('Friends see totals, never what you wrote or logged. Money is never shown.')}</div>
    </div>
  );
}
