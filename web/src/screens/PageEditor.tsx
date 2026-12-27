import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { api, ApiError } from '../api';
import { PaperDesk } from '../PaperDesk';
import { Glyph } from '../lib/appIcons';
import { RoundButton, useSharedNotes } from './friends/parts';
import { OfflineQueuedError } from '../lib/offline';
import { track } from '../lib/usage';
import { dayKey } from '../lib/format';
import { DEFAULT_LOOK, cachePage, cachedPage, cleanPage, fontCss, inkHex, isBlank, lastLook, pageMeta, paperHex, uncachePage } from '../lib/pages';
import type { AppState, Page } from '../types';
import { date, t } from '../i18n';

// A day's page of Notes: paper with a dotted grid, typed on in a font and
// colours of one's choosing, and drawn on by hand, with a finger or an Apple
// Pencil. An Apple Pencil draws even while typing, as on paper; a finger
// draws once the pencil or highlighter is picked, and two fingers scroll.
//
// Saved whole a moment after each change, and when leaving. The state only
// has each page's outline, so the page itself is fetched on opening and kept
// on the phone (lib/pages.ts), to be read and written with no connection.

type Status = 'idle' | 'saving' | 'saved' | 'queued' | 'error';

export function PageEditor() {
  const { state, screenData, back, applyState, showToast, confirm, open, guest, needAccount } = useStore();
  const day: string = typeof screenData?.day === 'string' ? screenData.day : dayKey();
  const meta = (state!.pages || []).find((p) => p.day === day) ?? null;
  const live = useRef<AppState>(state!);
  live.current = state!;

  const [page, setPage] = useState<Page | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  // The text area isn't controlled while it's typed in: React writing a value
  // back mid-word loses keystrokes on an iPhone. A page loaded from outside
  // (the cache, the server) gives it a new key, so it starts from that text.
  const [loadKey, setLoadKey] = useState(0);
  const load = (p: Page) => {
    setPage(p);
    setLoadKey((k) => k + 1);
  };
  const edited = useRef(false);
  const latest = useRef<Page | null>(null);
  latest.current = page;

  // ---- Opening ----
  useEffect(() => {
    let alive = true;
    const kept = cachedPage(day);
    const blank: Page = { day, body: '', strokes: [], ts: 0, ...lastLook() };
    if (kept) load(kept);
    else if (!meta) load(blank);
    if (!meta && !kept) return;
    api
      .page(day)
      .then((p) => {
        if (!alive || edited.current) return;
        const got = p ? cleanPage(day, p, p.ts) : blank;
        if (p) cachePage(got);
        if (!kept || got.ts >= kept.ts) load(got);
      })
      .catch((e) => {
        if (!alive || edited.current) return;
        if (e instanceof ApiError && e.status === 404) {
          if (!kept) load(blank);
        }
        // Not here and not reachable: show what the list knows, and say why it can't be opened.
        else if (!kept) setUnreadable(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day]);

  // ---- Saving ----
  const pending = useRef<Page | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const flying = useRef(false);
  const counted = useRef(false);

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next || flying.current) return;
    pending.current = null;
    flying.current = true;
    const p = cleanPage(day, next);
    const blank = isBlank(p);
    if (blank) uncachePage(day);
    else cachePage(p);
    // The rest of the app hears of it on the way out (below), not on every
    // save: putting the whole account through the store while someone types
    // keeps the phone busy enough to drop their keystrokes.
    if (!counted.current && !blank) {
      counted.current = true;
      track('page_write');
    }
    setStatus('saving');
    try {
      const s = await api.savePage(day, { body: p.body, typeface: p.typeface, size: p.size, ink: p.ink, paper: p.paper, strokes: p.strokes });
      // Kept with the server's time, so the next opening knows it's current.
      const m = (s.pages || []).find((x) => x.day === day);
      if (m && !blank) cachePage({ ...p, ts: m.ts });
      setStatus('saved');
    } catch (e) {
      setStatus(e instanceof OfflineQueuedError ? 'queued' : 'error');
      if (!(e instanceof OfflineQueuedError)) showToast(e instanceof Error ? e.message : t('Something went wrong'));
    } finally {
      flying.current = false;
      if (pending.current) timer.current = setTimeout(() => void send(), 400);
    }
  }, [day, showToast]);

  const change = (fn: (p: Page) => Page) => {
    setPage((cur) => {
      if (!cur) return cur;
      const next = fn(cur);
      edited.current = true;
      pending.current = next;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void send(), 2000);
      return next;
    });
  };
  // Leaving saves what's waiting straight away, and the list of notes shows
  // the page as it now is.
  const sendRef = useRef(send);
  sendRef.current = send;
  useEffect(
    () => () => {
      void sendRef.current();
      const p = latest.current;
      if (!edited.current || !p) return;
      const c = cleanPage(day, p);
      const cur = live.current;
      applyState({ ...cur, pages: [...(isBlank(c) ? [] : [pageMeta(c)]), ...(cur.pages || []).filter((x) => x.day !== day)].sort((a, b) => (a.day < b.day ? 1 : -1)) }, false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const remove = async () => {
    if (!(await confirm({ title: t('Delete this page?'), message: t('Its words and drawings go for good.'), confirmLabel: t('Delete'), danger: true }))) return;
    const gone = { ...(page as Page), body: '', strokes: [] };
    pending.current = gone;
    edited.current = true;
    await send();
    // What the list of notes is told on the way out: this day has no page.
    latest.current = gone;
    back();
  };

  // ---- Sharing it ----
  const { data: shared } = useSharedNotes(!guest);
  const copy = shared?.find((n) => n.mine && n.day === day);
  const share = async () => {
    if (guest) return void needAccount();
    // What's on the paper now, saved or not.
    const now = latest.current;
    if (!now || isBlank(now)) return showToast(t('Write something first'));
    void send();
    open('shareNote', { page: cleanPage(day, now) });
  };
  // Come from "Share with a friend" on a list: straight to it once the page is here.
  const asked = useRef(!!screenData?.share);
  useEffect(() => {
    if (!asked.current || !page) return;
    asked.current = false;
    void share();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  const when = date(new Date(`${day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' });
  const look = page ?? { ...DEFAULT_LOOK, ...(meta ?? {}) };
  const said = status === 'saving' ? t('Saving…') : status === 'queued' ? t('On this phone · syncs when online') : status === 'error' ? t('Not saved') : status === 'saved' ? t('Saved') : copy?.people?.length ? t('A copy is shared') : '';
  return (
    <PaperDesk
      title={when}
      label={t('Page for {date}', { date: when })}
      said={said}
      busy={status === 'saving' || status === 'queued'}
      bad={status === 'error'}
      page={page}
      look={look}
      loadKey={loadKey}
      change={change}
      onDelete={meta || !!page?.body || !!page?.strokes.length ? () => void remove() : undefined}
      deleteLabel={t('Delete page')}
      end={
        !unreadable && (
          <RoundButton label={copy ? t('Shared. See who with') : t('Share this page')} onClick={() => void share()}>
            <Glyph name={copy ? 'people' : 'addPerson'} size={20} color={copy ? 'var(--indigo)' : 'currentColor'} />
          </RoundButton>
        )
      }
      instead={
        unreadable && (
          <div style={{ background: paperHex(look.paper), borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: 24, color: inkHex(look.ink), fontFamily: fontCss(look.typeface) }}>
            <div dir="auto" style={{ fontSize: 'var(--t-title3)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{meta?.preview}…</div>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--t-foot)', color: '#5c5f6a', marginTop: 16 }}>{t('This page isn’t on this phone yet. Connect to open it.')}</div>
          </div>
        )
      }
    />
  );
}
