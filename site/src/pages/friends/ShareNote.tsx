import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Page } from '@core/types';
import type { NoteBody } from '@core/lib/friendCalls';
import { firstName, type SharedNote } from '@core/lib/friends';
import { getLive, putLive } from '@core/lib/live';
import { dayKey } from '@core/lib/format';
import { api } from '../../api';
import { useStore } from '../../store';
import { listJoin, t, tn } from '../../i18n';
import { Button, Dialog } from '../../ui/kit';
import { Failed, People, Wait, useAct, useFriends, useSharedNotes } from './data';

/** Stop sharing one's own, or take someone else's out of the box. Says whether it went. */
export function useDropNote() {
  const { confirm } = useStore();
  const act = useAct();
  return async (n: Pick<SharedNote, 'id' | 'mine' | 'day'>): Promise<boolean> => {
    const ok = await confirm(
      n.mine
        ? { title: t('Stop sharing this note?'), message: n.day ? t('It goes from everyone’s box, with its replies. Your journal page stays.') : t('It goes from everyone’s box, with its replies, and from yours.'), confirm: t('Stop sharing'), danger: true }
        : { title: t('Remove this note?'), message: t('It leaves your box. The others still have it.'), confirm: t('Remove'), danger: true }
    );
    if (!ok) return false;
    const r = await act(() => api.dropSharedNote(n.id));
    if (r) putLive('notes', r.notes);
    return !!r;
  };
}

/**
 * Who can read it: a journal page (a copy of it as it is now), a note just
 * written, or one that's shared already.
 */
export function ShareNote({ page, draft, note, people = [], onClose, onDone }: { page?: Page; draft?: NoteBody; note?: SharedNote; people?: string[]; onClose: () => void; onDone?: (id: string | null) => void }) {
  const nav = useNavigate();
  const { toast } = useStore();
  const act = useAct();
  const drop = useDropNote();
  const { data: f, error, reload } = useFriends();
  const { data: notes } = useSharedNotes();
  const had = note ?? (page ? notes?.find((n) => n.mine && n.day === page.day) : undefined);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const friends = [...(f?.friends ?? [])].sort((a, b) => Number(b.partner) - Number(a.partner));
  // Who has it now, once that's known; until someone clicks, which is theirs to keep.
  const now = had?.people?.map((p) => p.id) ?? people;
  const on = (picked ?? now).filter((id) => friends.some((x) => x.id === id));
  const same = !!had && on.length === now.length && on.every((id) => now.includes(id));
  const off = busy || (note ? same : !on.length);

  useEffect(() => {
    // The only friend there is needs no picking.
    if (picked == null && !had && notes && f?.friends.length === 1 && !people.length) setPicked([f.friends[0].id]);
  }, [f, notes, had, picked, people.length]);

  const save = async () => {
    if (off) return;
    setBusy(true);
    const r = await act(() => (note ? api.editSharedNote(note.id, { people: on }) : api.shareNote(page ? { ...look(page), day: page.day, title: null, people: on } : { ...draft, people: on })));
    setBusy(false);
    if (!r) return;
    putLive('notes', r.notes);
    const id = note?.id ?? r.id;
    const full = getLive<SharedNote>(`note:${id}`);
    const fresh = r.notes.find((n) => n.id === id);
    if (full && fresh) putLive(`note:${id}`, { ...full, people: fresh.people });
    if (!had) void api.countUse(dayKey(), 'note_share').catch(() => {});
    const names = friends.filter((x) => on.includes(x.id)).map((x) => firstName(x.name));
    toast(!on.length ? t('Only you can read it now') : names.length <= 3 ? t('Shared with {names}', { names: listJoin(names) }) : tn(names.length, 'Shared with one friend', 'Shared with {n} friends'));
    onClose();
    onDone?.(id);
  };

  return (
    <Dialog
      title={note ? t('Who can read this') : page ? t('Share this page') : t('Share this note')}
      onClose={onClose}
      onSubmit={() => void save()}
      footer={
        friends.length > 0 && (
          <>
            {had && <Button kind="danger" onClick={async () => { if (await drop(had)) { onClose(); toast(t('No longer shared')); onDone?.(null); } }}>{t('Stop sharing')}</Button>}
            <span className="spacer" />
            <Button kind="ghost" onClick={onClose}>{t('Cancel')}</Button>
            <Button kind="primary" type="submit" disabled={off}>{had && page ? (same ? t('Update what they see') : t('Save')) : note ? t('Save') : t('Share')}</Button>
          </>
        )
      }
    >
      <p className="muted" style={{ marginTop: 0 }}>
        {page
          ? had
            ? t('They have the page as it was when you last shared it. Update to send what you’ve written since.')
            : t('They get a copy of the page as it is now, in their Shared notes. What you write later stays with you until you share it again.')
          : t('It shows up in their Shared notes, where they can reply.')}
      </p>
      {!f ? (
        error ? <Failed why={error} again={reload} /> : <Wait />
      ) : friends.length ? (
        <People many label={t('Who can read this')} list={friends} on={on} note={(p) => p.partner && t('Your accountability partner')} pick={(id) => setPicked(on.includes(id) ? on.filter((x) => x !== id) : [...on, id])} />
      ) : (
        <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
          <span className="muted" style={{ flex: 1, minWidth: 220 }}>{t('You can share with people on your friends list, and there’s nobody on it yet.')}</span>
          <Button kind="primary" icon="addPerson" onClick={() => (onClose(), nav('/friends', { state: { add: f.started } }))}>{t('Add a friend')}</Button>
        </div>
      )}
    </Dialog>
  );
}

const look = ({ body, typeface, size, ink, paper, strokes }: Page): NoteBody => ({ body, typeface, size, ink, paper, strokes });
