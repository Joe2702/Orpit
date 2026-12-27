import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Page, PageLook } from '@core/types';
import { dayKey } from '@core/lib/format';
import { DEFAULT_LOOK, cachePage, cachedPage, cleanPage, isBlank, lastLook, uncachePage } from '@core/lib/pages';
import { api, ApiError } from '../../api';
import { useData, useStore } from '../../store';
import { date, t } from '../../i18n';
import { Button, Empty } from '../../ui/kit';
import { NoteDesk } from './NoteDesk';
import { ShareNote } from '../friends/ShareNote';

// One day's page. Saved whole a moment after each change. What couldn't
// be saved is kept in this browser and goes out when the connection is back,
// or the next time the page is opened.

type Status = 'idle' | 'saving' | 'saved' | 'error';

export function NotePage({ day }: { day: string }) {
  const { mutate, confirm } = useStore();
  const meta = (useData().pages || []).find((p) => p.day === day) ?? null;

  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [sharing, setSharing] = useState(false);
  // The text isn't controlled while it's typed in; a page from outside gets a new key and starts again from it.
  const [loadKey, setLoadKey] = useState(0);
  const load = (p: Page) => {
    setPage(p);
    setLoadKey((k) => k + 1);
  };

  // ---- Saving ----
  const pending = useRef<Page | null>(null);
  const flying = useRef<Page | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seen = useRef(0); // when the copy on screen was saved, by the server's clock
  const counted = useRef(false);

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    const next = pending.current;
    if (!next || flying.current) return;
    pending.current = null;
    flying.current = next;
    const p = cleanPage(day, next);
    if (!counted.current && !isBlank(p)) {
      counted.current = true;
      void api.countUse(dayKey(), 'page_write').catch(() => {});
    }
    setStatus('saving');
    const ok = await mutate(null, async () => {
      const st = await api.savePage(day, { body: p.body, typeface: p.typeface, size: p.size, ink: p.ink, paper: p.paper, strokes: p.strokes });
      seen.current = (st.pages || []).find((x) => x.day === day)?.ts ?? seen.current;
      return st;
    });
    flying.current = null;
    if (ok) uncachePage(day);
    else {
      // Kept here, and tried again: see the effects below.
      pending.current ??= next;
      cachePage({ ...cleanPage(day, pending.current), ts: Date.now() });
    }
    setStatus(ok ? 'saved' : 'error');
    if (ok && pending.current) timer.current = setTimeout(() => void send(), 400);
  }, [day, mutate]);

  const change = (fn: (p: Page) => Page) =>
    setPage((cur) => {
      if (!cur) return cur;
      const next = fn(cur);
      if (next === cur) return cur;
      pending.current = next;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void send(), 1500);
      return next;
    });

  useEffect(() => {
    const again = () => void send();
    const keep = () => {
      const p = pending.current ?? flying.current;
      if (p) cachePage({ ...cleanPage(day, p), ts: Date.now() });
    };
    const ask = (e: BeforeUnloadEvent) => {
      if (!pending.current && !flying.current) return;
      keep();
      void send();
      e.preventDefault();
    };
    window.addEventListener('online', again);
    window.addEventListener('pagehide', keep);
    window.addEventListener('beforeunload', ask);
    return () => {
      window.removeEventListener('online', again);
      window.removeEventListener('pagehide', keep);
      window.removeEventListener('beforeunload', ask);
      // Going to another page saves what's waiting straight away.
      void send();
    };
  }, [day, send]);

  // ---- Opening, and opening again when the phone has saved it since ----
  const metaTs = meta?.ts ?? 0;
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (pending.current || flying.current || (page && metaTs <= seen.current)) return;
    let alive = true;
    const show = (server: Page | null) => {
      if (!alive || pending.current || flying.current) return;
      seen.current = Math.max(server?.ts ?? 0, metaTs);
      const kept = cachedPage(day);
      setFailed(false);
      if (kept && kept.ts > seen.current) {
        // Written here and never saved: it goes out now.
        load(kept);
        pending.current = kept;
        void send();
      } else load(server ?? { day, body: '', strokes: [], ts: 0, ...lastLook() });
    };
    if (!meta) show(null);
    else
      api
        .page(day)
        .then((p) => show(cleanPage(day, p, p.ts)))
        .catch((e) => {
          if (e instanceof ApiError && e.status === 404) show(null);
          else if (alive) setFailed(true);
        });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, metaTs, tries]);

  const remove = async () => {
    if (!(await confirm({ title: t('Delete this page?'), message: t('Its words and drawings go for good.'), confirm: t('Delete'), danger: true }))) return;
    const gone = { day, ts: 0, ...lastLook(), body: '', strokes: [] };
    load(gone);
    pending.current = gone;
    void send();
  };

  const look: PageLook = page ?? { ...DEFAULT_LOOK, ...(meta ?? {}) };
  const when = date(new Date(`${day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <>
      <NoteDesk
        page={page}
        look={look}
        loadKey={loadKey}
        label={t('Page for {date}', { date: when })}
        heading={<h2 className="note-when">{when}</h2>}
        change={change}
        onDelete={() => void remove()}
        status={
          <>
            <span role="status" className="faint" style={{ fontSize: 12, color: status === 'error' ? 'var(--bad)' : undefined }}>
              {status === 'saving' ? t('Saving…') : status === 'saved' ? t('Saved') : status === 'error' ? t('Not saved') : ''}
            </span>
            {status === 'error' && <Button size="sm" onClick={() => void send()}>{t('Try again')}</Button>}
          </>
        }
        end={page && !isBlank(page) && <Button tip="share" icon="friends" size="sm" title={t('Share with a friend')} onClick={() => setSharing(true)} style={{ height: 36, marginInlineStart: 4 }}>{t('Share')}</Button>}
        instead={
          failed && !page ? (
            <div className="card">
              <Empty icon="journal" title={t('Can’t open this page right now')} action={<Button icon="repeat" onClick={() => setTries((x) => x + 1)}>{t('Try again')}</Button>}>
                {t('It’s safe. Check your connection.')}
              </Empty>
            </div>
          ) : null
        }
      />
      {sharing && page && <ShareNote page={cleanPage(day, page)} onClose={() => setSharing(false)} />}
    </>
  );
}
