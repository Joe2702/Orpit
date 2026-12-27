import React, { useEffect, useRef } from 'react';
import { useStore } from '../../store';
import { api, ApiError } from '../../api';
import { Pressable, SectionLabel } from '../../ui';
import { IconChevron } from '../../icons';
import { PaperSheet } from '../../Paper';
import { Glyph } from '../../lib/appIcons';
import { Hold } from '../../HoldMenu';
import { firstName, noteFrom, noteTitle, type SharedNote as Note, type SharedNoteFull } from '../../lib/friends';
import { getLive, putLive, useLive } from '../../lib/live';
import { date, listJoin, t, tn } from '../../i18n';
import { Swatch } from '../Notes';
import { BigButton, Bubble, Composer, Face, Failed, Hello, Line, Page, RoundButton, Talk, Waiting, card, small, useFriends, useSharedNotes } from './parts';

// The Shared notes box: notes friends shared, and one's own that others can
// read. A journal page in it is a copy, so writing on in the journal shows
// nobody anything until it's shared again.

/** Stop sharing one's own, or take someone else's out of the box. Says whether it went. */
export function useDropNote() {
  const { confirm, showToast, haptic } = useStore();
  return async (n: Pick<Note, 'id' | 'mine' | 'day'>): Promise<boolean> => {
    const ok = await confirm(
      n.mine
        ? { title: t('Stop sharing this note?'), message: n.day ? t('It goes from everyone’s box, with its replies. Your journal page stays.') : t('It goes from everyone’s box, with its replies, and from yours.'), confirmLabel: t('Stop sharing') }
        : { title: t('Remove this note?'), message: t('It leaves your box. The others still have it.'), confirmLabel: t('Remove') }
    );
    if (!ok) return false;
    haptic();
    try {
      putLive('notes', (await api.dropSharedNote(n.id)).notes);
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
      return false;
    }
  };
}

export function SharedNotes() {
  const { go } = useStore();
  const { data: notes, error, reload } = useSharedNotes();
  const { data: f } = useFriends();
  const drop = useDropNote();
  const alone = !!f && !f.friends.length;
  const write = () => go('sharedNoteEdit');

  return (
    <Page title={t('Shared notes')} end={!alone && <RoundButton label={t('New shared note')} tip="new" onClick={write}><Glyph name="pencil" size={19} /></RoundButton>}>
      {!notes ? (
        error ? <Failed why={error} again={reload} /> : <Waiting />
      ) : notes.length ? (
        <div data-tip="list" style={card}>
          {notes.map((n, i) => (
            <Hold
              key={n.id}
              items={() => [
                { label: t('Open'), icon: 'open', run: () => go('sharedNote', { id: n.id }) },
                { label: n.mine ? t('Stop sharing') : t('Remove'), icon: 'delete', danger: true, run: () => void drop(n) },
              ]}
            >
              <NoteRow n={n} last={i === notes.length - 1} onClick={() => go('sharedNote', { id: n.id })} />
            </Hold>
          ))}
        </div>
      ) : (
        <>
          <Hello icon={<Glyph name="notebook" size={30} />} title={t('Notes you share')}>
            {t('Write a friend a note, or share a page of your journal with them. They can read it and reply here.')}
          </Hello>
          {alone ? <BigButton onClick={() => go(f!.started ? 'addFriends' : 'friends')}><Glyph name="addPerson" size={20} />{t('Add a friend')}</BigButton> : <BigButton onClick={write}><Glyph name="pencil" size={20} />{t('Write a note')}</BigButton>}
        </>
      )}
      <div style={{ ...small, margin: '12px 4px 0' }}>{t('Only the people you pick can read a note. Your journal and your other pages stay private.')}</div>
    </Page>
  );
}

function NoteRow({ n, last, onClick }: { n: Note; last: boolean; onClick: () => void }) {
  return (
    <Pressable block onClick={onClick} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: 'pointer', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
      <Swatch p={n} day={n.day ?? undefined}><Glyph name={n.marks && !n.preview ? 'pencil' : 'notebook'} size={20} /></Swatch>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', fontWeight: n.fresh ? 700 : 400, color: 'var(--text)' }}>{noteTitle(n)}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2 }}>{noteFrom(n)}</div>
        {n.replies > 0 && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2 }}>{tn(n.replies, 'One reply', '{n} replies')}</div>}
      </div>
      {n.fresh && <span role="img" aria-label={t('New')} style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--indigo)', flex: 'none' }} />}
      <IconChevron />
    </Pressable>
  );
}

export function SharedNote() {
  const { screenData, go, back, open, confirm, showToast } = useStore();
  const id = String(screenData?.id ?? '');
  const { data: n, error, reload, set } = useLive<SharedNoteFull>(id ? `note:${id}` : null, () => api.sharedNote(id), 20_000);
  const drop = useDropNote();
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef<number | null>(null);

  // Opened, so it's no longer new in the box or on the badge.
  useEffect(() => {
    if (!n) return;
    const list = getLive<Note[]>('notes');
    if (list?.some((x) => x.id === id && (x.fresh || x.replies !== n.thread.length))) putLive('notes', list.map((x) => (x.id === id ? { ...x, fresh: false, replies: n.thread.length } : x)));
    // Down to a new reply, but not on opening: the note itself comes first.
    if (seen.current != null && n.thread.length > seen.current) end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
    seen.current = n.thread.length;
  }, [n, id]);

  const reply = async (body: string) => {
    try {
      set(await api.replyToNote(id, body));
      return true;
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not send'));
      if (e instanceof ApiError && e.status === 404) back();
      return false;
    }
  };
  const takeBack = async (r: SharedNoteFull['thread'][number]) => {
    if (!(await confirm({ title: t('Delete this reply?'), message: t('It goes for everyone who can read the note.'), confirmLabel: t('Delete') }))) return;
    try {
      set(await api.dropReply(id, r.id));
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Something went wrong'));
    }
  };

  if (!n) return <Page title={t('Shared note')}>{error ? <Failed why={error} again={reload} /> : <Waiting />}</Page>;

  const title = n.title || (n.day ? date(new Date(`${n.day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' }) : t('Note'));
  const many = (n.people?.length ?? 0) > 1 || !n.mine;
  return (
    <Page
      title={title}
      end={
        n.mine && (
          <RoundButton label={n.day ? t('Open the page') : t('Edit')} onClick={() => (n.day ? go('page', { day: n.day }) : go('sharedNoteEdit', { id: n.id }))}>
            <Glyph name="pencil" size={19} />
          </RoundButton>
        )
      }
    >
      <div style={{ ...card, marginBottom: 16 }}>
        {n.mine ? (
          <Line
            icon={<span style={{ width: 36, display: 'flex', justifyContent: 'center' }}><Glyph name="people" size={22} color="var(--indigo)" /></span>}
            title={n.people?.length ? listJoin(n.people.map((p) => firstName(p.name))) : t('Only you now')}
            note={n.people?.length ? readBy(n.people) : t('Choose who can read it')}
            onClick={() => open('shareNote', { note: n })}
            last
          />
        ) : (
          <Line icon={<Face who={{ name: n.ownerName, avatar: n.ownerAvatar }} size={36} />} title={n.ownerName} note={date(n.ts, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} onClick={() => go('friend', { id: n.ownerId })} last />
        )}
      </div>

      <PaperSheet page={n} />

      <div style={{ marginTop: 24 }}>
        <SectionLabel>{n.thread.length ? tn(n.thread.length, 'One reply', '{n} replies') : t('Replies')}</SectionLabel>
        {n.thread.length ? (
          <Talk list={n.thread} draw={(r) => <Bubble body={r.body} mine={r.mine} ts={r.ts} name={!r.mine && many ? firstName(r.name) : undefined} onClick={r.mine || n.mine ? () => void takeBack(r) : undefined} />} />
        ) : (
          <div style={{ ...small, margin: '0 2px' }}>{n.mine ? t('Nobody has replied yet.') : t('Tell {name} what you think.', { name: firstName(n.ownerName) })}</div>
        )}
        <div ref={end} style={{ height: 1 }} />
      </div>
      {(!n.mine || !!n.people?.length) && (
        <div style={{ margin: '12px 0 28px' }}>
          <Composer placeholder={t('Reply…')} send={reply} max={1000} />
        </div>
      )}

      {/* One's own is stopped where who can read it is chosen. */}
      {!n.mine && (
        <div style={card}>
          <Line title={t('Remove from my box')} onClick={async () => (await drop(n)) && back()} danger />
          <Line title={t('Report')} onClick={() => open('partnerReport', { id: n.ownerId, name: n.ownerName, done: back })} danger last />
        </div>
      )}
    </Page>
  );
}

/** "Read by Sara", "Read by everyone", "Not read yet". */
function readBy(people: { name: string; seen: boolean }[]): string {
  const seen = people.filter((p) => p.seen);
  if (!seen.length) return t('Not read yet');
  if (seen.length === people.length) return people.length > 1 ? t('Everyone has read it') : t('Read');
  return t('Read by {names}', { names: listJoin(seen.map((p) => firstName(p.name))) });
}
