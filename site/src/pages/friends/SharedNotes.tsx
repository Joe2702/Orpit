import React, { useEffect, useRef, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { Page } from '@core/types';
import { PaperSheet } from '@core/Paper';
import { firstName, noteFrom, noteTitle, type FriendsInfo, type SharedNote, type SharedNoteFull } from '@core/lib/friends';
import type { NoteBody } from '@core/lib/friendCalls';
import { getLive, putLive, useLive } from '@core/lib/live';
import { cleanPage, dotHex, fontCss, inkHex, isBlank, lastLook, loadPageFonts, paperHex } from '@core/lib/pages';
import { dayKey } from '@core/lib/format';
import { api, ApiError } from '../../api';
import { useStore } from '../../store';
import { date, listJoin, t, tn } from '../../i18n';
import { Button, Empty } from '../../ui/kit';
import { Icon } from '../../ui/Icon';
import { NoteDesk, SCALE, SHEET } from '../journal/NoteDesk';
import { Composer, Talk } from './Talk';
import { ReportPerson } from './ReportPerson';
import { ShareNote, useDropNote } from './ShareNote';
import { Failed, NoFriends, Person, Wait, useAct, useSharedNotes } from './data';

// The Shared notes box: notes friends shared, and one's own that others can
// read, down the side like the journal's, with the open one beside them. A
// journal page in it is a copy, so writing on in the journal shows nobody
// anything until it's shared again.

export function SharedNotes({ f }: { f: FriendsInfo }) {
  const { data: notes, error, reload } = useSharedNotes();
  if (!notes) return <div className="card">{error ? <Failed why={error} again={reload} /> : <Wait />}</div>;
  if (!f.friends.length && !notes.length)
    return <NoFriends f={f} icon="journal" title={t('Notes you share')}>{t('Write a friend a note, or share a page of your journal with them. They can read it and reply here.')}</NoFriends>;
  return (
    <div className="notes">
      <Box notes={notes} />
      <Routes>
        <Route index element={notes.length ? <Navigate to={`/friends/notes/${notes[0].id}`} replace /> : <None />} />
        <Route path="new" element={<Write key="new" />} />
        <Route path=":id" element={<Open />} />
        <Route path=":id/edit" element={<EditOne />} />
      </Routes>
    </div>
  );
}

function None() {
  const nav = useNavigate();
  return (
    <div className="card">
      <Empty icon="journal" title={t('Notes you share')} action={<Button kind="primary" icon="pencil" onClick={() => nav('/friends/notes/new')}>{t('Write a note')}</Button>}>
        {t('Write a friend a note, or share a page of your journal with them. They can read it and reply here.')}
      </Empty>
    </div>
  );
}

function Box({ notes }: { notes: SharedNote[] }) {
  useEffect(() => {
    notes.slice(0, 60).forEach((n) => loadPageFonts(n.typeface));
  }, [notes]);
  return (
    <nav className="card notes-list" aria-label={t('Shared notes')}>
      <NavLink to="/friends/notes/new" className={({ isActive }) => `note-row${isActive ? ' active' : ''}`}>
        <span aria-hidden className="note-corner" style={{ boxShadow: 'none', background: 'var(--panel-2)', color: 'var(--text-2)' }}><Icon name="pencil" size={16} /></span>
        <span style={{ fontWeight: 500 }}>{t('New shared note')}</span>
      </NavLink>
      {notes.map((n) => (
        <NavLink key={n.id} to={`/friends/notes/${n.id}`} className={({ isActive }) => `note-row${isActive ? ' active' : ''}`}>
          <span aria-hidden className="note-corner" style={{ backgroundColor: paperHex(n.paper), backgroundImage: `radial-gradient(circle, ${dotHex(n.paper)} 1px, transparent 1.4px)`, color: inkHex(n.ink), fontFamily: fontCss(n.typeface) }}>
            {n.day ? date(new Date(`${n.day}T12:00:00`), { day: 'numeric' }) : <Icon name="pencil" size={14} />}
          </span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span className="own-words truncate" style={{ fontWeight: n.fresh ? 700 : 500 }}>{noteTitle(n)}</span>
            <span className="faint truncate" style={{ display: 'block', fontSize: 12 }}>{noteFrom(n)}</span>
            {n.replies > 0 && <span className="faint" style={{ display: 'block', fontSize: 12 }}>{tn(n.replies, 'One reply', '{n} replies')}</span>}
          </span>
          {n.fresh && <span role="img" aria-label={t('New')} className="nav-dot" style={{ flex: 'none' }} />}
        </NavLink>
      ))}
    </nav>
  );
}

function Open() {
  const { id = '' } = useParams();
  return <Note key={id} id={id} />;
}

function Note({ id }: { id: string }) {
  const nav = useNavigate();
  const { confirm, toast } = useStore();
  const act = useAct();
  const drop = useDropNote();
  const { data: n, error, reload, set } = useLive<SharedNoteFull>(`note:${id}`, () => api.sharedNote(id), 20_000);
  const [sharing, setSharing] = useState(false);
  const [report, setReport] = useState(false);

  // Opened, so it's no longer new in the box or on the badge.
  useEffect(() => {
    if (!n) return;
    const list = getLive<SharedNote[]>('notes');
    const was = list?.find((x) => x.id === id);
    if (!was || (!was.fresh && was.replies === n.thread.length)) return;
    putLive('notes', list!.map((x) => (x.id === id ? { ...x, fresh: false, replies: n.thread.length } : x)));
    const news = getLive<{ notes: number }>('news');
    if (was.fresh && news?.notes) putLive('news', { ...news, notes: news.notes - 1 });
  }, [n, id]);

  if (!n) return <div className="card">{error ? <Failed why={error} again={reload} /> : <Wait />}</div>;

  const reply = async (body: string) => {
    try {
      set(await api.replyToNote(id, body));
      return true;
    } catch (e) {
      toast(e instanceof Error ? e.message : t('That didn’t save.'), { bad: true });
      if (e instanceof ApiError && e.status === 404) nav('/friends/notes', { replace: true });
      return false;
    }
  };
  const takeBack = async (reply: string) => {
    if (!(await confirm({ title: t('Delete this reply?'), message: t('It goes for everyone who can read the note.'), confirm: t('Delete'), danger: true }))) return;
    const r = await act(() => api.dropReply(id, reply));
    if (r) set(r);
  };
  const title = n.title || (n.day ? date(new Date(`${n.day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' }) : t('Note'));
  const many = (n.people?.length ?? 0) > 1 || !n.mine;
  return (
    <section className="note-desk" aria-label={title}>
      <div className="card">
        <div className="list-row" style={{ flexWrap: 'wrap' }}>
          {n.mine ? (
            <span style={{ flex: 1, minWidth: 200 }}>
              <span style={{ display: 'block', fontWeight: 500 }}>{n.people?.length ? t('With {names}', { names: listJoin(n.people.map((p) => firstName(p.name))) }) : t('Only you now')}</span>
              <span className="faint" style={{ fontSize: 12 }}>{n.people?.length ? readBy(n.people) : t('Choose who can read it')}</span>
            </span>
          ) : (
            <Person who={{ name: n.ownerName, avatar: n.ownerAvatar }} note={date(n.ts, { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })} size={32} />
          )}
          {n.mine ? (
            <>
              <Button size="sm" icon="friends" onClick={() => setSharing(true)}>{t('Who can read this')}</Button>
              <Button size="sm" icon="pencil" onClick={() => nav(n.day ? `/journal/notes/${n.day}` : `/friends/notes/${n.id}/edit`)}>{n.day ? t('Open the page') : t('Edit')}</Button>
            </>
          ) : (
            <>
              <Button size="sm" kind="ghost" onClick={async () => (await drop(n)) && nav('/friends/notes', { replace: true })}>{t('Remove from my box')}</Button>
              <Button size="sm" kind="ghost" onClick={() => setReport(true)}>{t('Report')}</Button>
            </>
          )}
        </div>
      </div>
      <div className="note-sheet" style={{ maxWidth: SHEET }}>
        <h2 className="note-when own-words">{title}</h2>
        <PaperSheet page={n} scale={SCALE} />
      </div>
      <div className="card" style={{ maxWidth: SHEET, margin: '24px auto 0' }}>
        <div className="card-head"><span className="card-title">{n.thread.length ? tn(n.thread.length, 'One reply', '{n} replies') : t('Replies')}</span></div>
        <div className="card-body">
          {n.thread.length ? (
            <Talk list={n.thread.map((r) => ({ ...r, name: !r.mine && many ? firstName(r.name) : undefined, mayDrop: r.mine || n.mine }))} onRemove={(r) => void takeBack(r.id)} />
          ) : (
            <span className="muted">{n.mine ? t('Nobody has replied yet.') : t('Tell {name} what you think.', { name: firstName(n.ownerName) })}</span>
          )}
        </div>
        {(!n.mine || !!n.people?.length) && <div style={{ padding: 12, borderTop: '1px solid var(--line-soft)' }}><Composer placeholder={t('Reply…')} send={reply} max={1000} /></div>}
      </div>
      {sharing && <ShareNote note={n} onClose={() => setSharing(false)} onDone={(x) => !x && nav('/friends/notes', { replace: true })} />}
      {report && <ReportPerson who={{ id: n.ownerId, name: n.ownerName }} onClose={() => setReport(false)} onDone={() => nav('/friends')} />}
    </section>
  );
}

/** "Read by Sara", "Everyone has read it", "Not read yet". */
function readBy(people: { name: string; seen: boolean }[]): string {
  const seen = people.filter((p) => p.seen);
  if (!seen.length) return t('Not read yet');
  if (seen.length === people.length) return people.length > 1 ? t('Everyone has read it') : t('Read');
  return t('Read by {names}', { names: listJoin(seen.map((p) => firstName(p.name))) });
}

function EditOne() {
  const { id = '' } = useParams();
  return <Write key={id} id={id} />;
}

interface Draft { page: Page; title: string }

/**
 * A note written for friends, on the journal's paper. A new one goes nowhere
 * until Share, where who reads it is chosen; one that's shared already changes
 * for them on Save. Going to another page of the site keeps the draft until
 * then, and closing the tab asks.
 */
function Write({ id }: { id?: string }) {
  const nav = useNavigate();
  const { toast } = useStore();
  const act = useAct();
  const people = (useLocation().state as { people?: string[] } | null)?.people;
  const kept = `draft:${id ?? 'new'}`;
  const [draft, setDraft] = useState<Draft | null>(() => getLive<Draft>(kept) ?? (id ? null : { page: { day: dayKey(), body: '', strokes: [], ts: 0, ...lastLook() }, title: '' }));
  const [dirty, setDirty] = useState(() => !!getLive(kept));
  const [failed, setFailed] = useState<string | null>(null);
  const [loadKey, setLoadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState<NoteBody | null>(null);
  const latest = useRef(draft);
  latest.current = draft;

  const load = () => {
    if (!id || latest.current) return;
    setFailed(null);
    api.sharedNote(id).then(
      (n) => {
        setDraft({ page: cleanPage(dayKey(), { ...n, day: undefined }, n.ts), title: n.title ?? '' });
        setLoadKey((k) => k + 1);
      },
      (e) => setFailed(e instanceof Error ? e.message : t('That didn’t save.'))
    );
  };
  useEffect(load, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const change = (fn: (d: Draft) => Draft) => {
    const cur = latest.current;
    if (!cur) return;
    const next = fn(cur);
    latest.current = next;
    setDraft(next);
    setDirty(true);
    putLive(kept, next);
  };
  const gone = (to: string) => {
    putLive(kept, undefined);
    setDirty(false);
    nav(to, { replace: true });
  };
  const finish = async () => {
    const d = latest.current;
    if (!d || busy) return;
    if (isBlank(d.page)) return toast(t('Write something first'));
    const { body, typeface, size, ink, paper, strokes } = cleanPage(d.page.day, d.page);
    const note = { title: d.title.trim() || null, body, typeface, size, ink, paper, strokes };
    if (!id) return setSharing(note);
    setBusy(true);
    const r = await act(() => api.editSharedNote(id, note), t('Saved'));
    setBusy(false);
    if (!r) return;
    putLive('notes', r.notes);
    gone(`/friends/notes/${id}`);
  };

  return (
    <>
      <NoteDesk
        page={draft?.page ?? null}
        look={draft?.page ?? lastLook()}
        loadKey={loadKey}
        label={t('Shared note')}
        heading={<input className="note-title" dir={draft?.title ? 'auto' : undefined} value={draft?.title ?? ''} disabled={!draft} onChange={(e) => change((d) => ({ ...d, title: e.target.value }))} placeholder={t('Title')} aria-label={t('Title')} maxLength={80} />}
        change={(fn) => change((d) => ({ ...d, page: fn(d.page) }))}
        end={
          <>
            {dirty && <Button size="sm" kind="ghost" style={{ height: 36 }} onClick={() => gone(id ? `/friends/notes/${id}` : '/friends/notes')}>{t('Discard')}</Button>}
            <Button size="sm" kind="primary" disabled={busy || !draft} onClick={() => void finish()} style={{ height: 36, marginInlineStart: 4 }}>{id ? t('Save') : t('Share')}</Button>
          </>
        }
        instead={failed && <div className="card"><Failed why={failed} again={load} /></div>}
      />
      {sharing && <ShareNote draft={sharing} people={people} onClose={() => setSharing(null)} onDone={(x) => gone(x ? `/friends/notes/${x}` : '/friends/notes')} />}
    </>
  );
}
