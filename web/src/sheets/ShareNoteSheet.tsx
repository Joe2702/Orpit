import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { BigButton, Failed, Pill, Waiting, card, small, useFriends, useSharedNotes } from '../screens/friends/parts';
import { Choice } from '../screens/Partner';
import { useDropNote } from '../screens/friends/SharedNotes';
import { firstName, type SharedNote } from '../lib/friends';
import type { NoteBody } from '../lib/friendCalls';
import { getLive, putLive } from '../lib/live';
import { track } from '../lib/usage';
import type { Page } from '../types';
import { listJoin, t, tn } from '../i18n';

/**
 * Who can read it. Opened with a journal page to share (a copy of it as it is
 * now), a note just written, or one that's shared already.
 */
export function ShareNoteSheet() {
  const { closeSheet, sheetData, haptic, showToast, go } = useStore();
  const { page, draft, note, people = [], done } = (sheetData ?? {}) as { page?: Page; draft?: NoteBody; note?: SharedNote; people?: string[]; done?: () => void };
  const { data: f, error, reload } = useFriends();
  const { data: notes } = useSharedNotes();
  const had = note ?? (page ? notes?.find((n) => n.mine && n.day === page.day) : undefined);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const drop = useDropNote();
  const friends = [...(f?.friends ?? [])].sort((a, b) => Number(b.partner) - Number(a.partner));
  // Who has it now, once that's known; until someone taps, which is theirs to keep.
  const now = had?.people?.map((p) => p.id) ?? people;
  const on = (picked ?? now).filter((id) => friends.some((x) => x.id === id));
  const same = !!had && on.length === now.length && on.every((id) => now.includes(id));

  useEffect(() => {
    // The only friend there is needs no picking.
    if (picked == null && !had && notes && f?.friends.length === 1 && !people.length) setPicked([f.friends[0].id]);
  }, [f, notes, had, picked, people.length]);

  const save = async () => {
    haptic();
    setBusy(true);
    try {
      const r = note ? await api.editSharedNote(note.id, { people: on }) : await api.shareNote(page ? { ...look(page), day: page.day, title: null, people: on } : { ...draft, people: on });
      putLive('notes', r.notes);
      if (note) {
        const full = getLive<SharedNote>(`note:${note.id}`);
        const fresh = r.notes.find((n) => n.id === note.id);
        if (full && fresh) putLive(`note:${note.id}`, { ...full, people: fresh.people });
      }
      if (!had) track('note_share');
      closeSheet();
      const names = friends.filter((x) => on.includes(x.id)).map((x) => firstName(x.name));
      showToast(!on.length ? t('Only you can read it now') : names.length <= 3 ? t('Shared with {names}', { names: listJoin(names) }) : tn(names.length, 'Shared with one friend', 'Shared with {n} friends'));
      done?.();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
      setBusy(false);
    }
  };
  const stop = async () => {
    if (had && (await drop(had))) {
      closeSheet();
      showToast(t('No longer shared'));
    }
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0' }}>{note ? t('Who can read this') : page ? t('Share this page') : t('Share this note')}</div>
      <div style={{ ...small, marginBottom: 16 }}>
        {page
          ? had
            ? t('They have the page as it was when you last shared it. Update to send what you’ve written since.')
            : t('They get a copy of the page as it is now, in their Shared notes. What you write later stays with you until you share it again.')
          : t('It shows up in their Shared notes, where they can reply.')}
      </div>
      {!f ? (
        error ? <Failed why={error} again={reload} /> : <Waiting />
      ) : !friends.length ? (
        <div style={{ ...card, padding: 20, textAlign: 'center' }}>
          <div style={{ ...small, marginBottom: 12 }}>{t('You can share with people on your friends list, and there’s nobody on it yet.')}</div>
          <Pill
            kind="soft"
            onClick={() => {
              closeSheet();
              go(f.started ? 'addFriends' : 'friends');
            }}
          >
            {t('Add a friend')}
          </Pill>
        </div>
      ) : (
        <>
          <div style={{ ...card, marginBottom: 16 }}>
            {friends.map((x, i) => (
              <Choice key={x.id} who={x} role="checkbox" note={x.partner ? t('Your accountability partner') : undefined} on={on.includes(x.id)} onClick={() => setPicked(on.includes(x.id) ? on.filter((id) => id !== x.id) : [...on, x.id])} last={i === friends.length - 1} />
            ))}
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            <BigButton onClick={() => void save()} busy={busy} off={note ? same : !on.length}>{had && page ? (same ? t('Update what they see') : t('Save')) : note ? t('Save') : t('Share')}</BigButton>
            {had && <BigButton kind="danger" onClick={() => void stop()}>{t('Stop sharing')}</BigButton>}
          </div>
        </>
      )}
    </div>
  );
}

const look = ({ body, typeface, size, ink, paper, strokes }: Page): NoteBody => ({ body, typeface, size, ink, paper, strokes });
