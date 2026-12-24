import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Page, PageLook, Stroke } from '@core/types';
import { HL_W, PEN_W, Paper, type Tool } from '@core/Paper';
import { dayKey } from '@core/lib/format';
import { PICK_COLORS } from '@core/lib/palette';
import {
  DEFAULT_LOOK, INKS, INK_NAMES, PAGE_FONTS, PAGE_SIZES, PAPERS, cachePage, cachedPage, cleanPage, fontCss, inkHex, isBlank, keepLook, lastLook, loadPageFonts, paperHex, uncachePage,
} from '@core/lib/pages';
import { api, ApiError } from '../../api';
import { useData, useStore } from '../../store';
import { date, t } from '../../i18n';
import { Button, Empty } from '../../ui/kit';
import { Icon, type IconName } from '../../ui/Icon';

// One day's page, on the phone app's own paper (web/src/Paper.tsx), with the
// tools along the top. Saved whole a moment after each change. What couldn't
// be saved is kept in this browser and goes out when the connection is back,
// or the next time the page is opened.

// A phone's sheet, about 370 wide, drawn this much larger.
const SHEET = 560;
const SCALE = SHEET / 370;

type Status = 'idle' | 'saving' | 'saved' | 'error';

export function NotePage({ day }: { day: string }) {
  const { mutate, confirm } = useStore();
  const meta = (useData().pages || []).find((p) => p.day === day) ?? null;

  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [tool, setTool] = useState<Tool>('type');
  const [pen, setPen] = useState({ c: 'ink', w: PEN_W[1] });
  const [hl, setHl] = useState({ c: 'amber', w: HL_W[1] });
  const [styling, setStyling] = useState(false);
  const [undo, setUndo] = useState<Stroke[][]>([]);
  // The text isn't controlled while it's typed in; a page from outside gets a new key and starts again from it.
  const [loadKey, setLoadKey] = useState(0);
  const load = (p: Page) => {
    setPage(p);
    setUndo([]);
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
  const restyle = (l: Partial<PageLook>) =>
    change((p) => {
      const next = { ...p, ...l };
      keepLook({ typeface: next.typeface, size: next.size, ink: next.ink, paper: next.paper });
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

  useEffect(() => {
    if (page) loadPageFonts(page.typeface);
  }, [page?.typeface]);

  // ---- Undo ----
  const takeBack = () => {
    const prev = undo[undo.length - 1];
    if (!prev) return;
    setUndo((u) => u.slice(0, -1));
    change((p) => ({ ...p, strokes: prev }));
  };
  const back = useRef(takeBack);
  back.current = takeBack;
  useEffect(() => {
    // While typing, the browser undoes the typing.
    if (tool === 'type') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !document.querySelector('.dialog, .palette')) {
        e.preventDefault();
        back.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tool]);

  const remove = async () => {
    if (!(await confirm({ title: t('Delete this page?'), message: t('Its words and drawings go for good.'), confirm: t('Delete'), danger: true }))) return;
    setStyling(false);
    const gone = { day, ts: 0, ...lastLook(), body: '', strokes: [] };
    load(gone);
    pending.current = gone;
    void send();
  };

  // ---- Drawing it ----
  const look: PageLook = page ?? { ...DEFAULT_LOOK, ...(meta ?? {}) };
  const when = date(new Date(`${day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' });
  const colourName = (c: string) => t(INK_NAMES[c] ?? c);
  const toolBtn = (id: Tool, label: string, icon: IconName) => (
    <button type="button" className={`tool${tool === id ? ' on' : ''}`} aria-pressed={tool === id} aria-label={label} title={label} onClick={() => setTool(id)}>
      <Icon name={icon} size={18} />
    </button>
  );
  const dot = (c: string, on: boolean, pick: () => void, label: string, bg = inkHex(c)) => (
    <button type="button" key={c} className={`ink-dot${on ? ' on' : ''}`} aria-pressed={on} aria-label={label} title={label} onClick={pick} style={{ background: bg, ['--dot' as string]: inkHex(c) }} />
  );
  const drawing = tool === 'pen' || tool === 'hl';
  const cur = tool === 'hl' ? hl : pen;
  const setCur = tool === 'hl' ? setHl : setPen;

  return (
    <section className="note-desk" aria-label={when}>
      <div className="card note-tools">
        <div data-tip="tools" className="row" style={{ flexWrap: 'wrap', gap: 4 }}>
          {toolBtn('type', t('Type'), 'type')}
          {toolBtn('pen', t('Pencil'), 'pencil')}
          {toolBtn('hl', t('Highlighter'), 'marker')}
          {toolBtn('eraser', t('Eraser'), 'eraser')}
          <button type="button" className="tool" aria-label={t('Undo drawing')} title={t('Undo drawing')} disabled={!undo.length} onClick={takeBack}>
            <Icon name="undo" size={18} />
          </button>
          {drawing && (
            <span className="row note-tray">
              <span className="note-sep" />
              {(tool === 'pen' ? INKS : PICK_COLORS).map((c) => dot(c, cur.c === c, () => setCur({ ...cur, c }), colourName(c)))}
              <span className="note-sep" />
              {(tool === 'pen' ? PEN_W : HL_W).map((w, i) => {
                const d = Math.max(4, Math.round(w * (tool === 'pen' ? 0.9 : 0.32)));
                const label = [t('Thin'), t('Medium'), t('Thick')][i];
                return (
                  <button type="button" key={w} className={`tool${cur.w === w ? ' on' : ''}`} aria-pressed={cur.w === w} aria-label={label} title={label} onClick={() => setCur({ ...cur, w })}>
                    <span style={{ width: d, height: d, borderRadius: '50%', background: 'currentColor' }} />
                  </button>
                );
              })}
            </span>
          )}
          <span className="spacer" />
          <span role="status" className="faint" style={{ fontSize: 12, color: status === 'error' ? 'var(--bad)' : undefined }}>
            {status === 'saving' ? t('Saving…') : status === 'saved' ? t('Saved') : status === 'error' ? t('Not saved') : ''}
          </span>
          {status === 'error' && <Button size="sm" onClick={() => void send()}>{t('Try again')}</Button>}
          <button type="button" data-tip="style" className={`tool${styling ? ' on' : ''}`} aria-expanded={styling} aria-label={t('Page style')} title={t('Page style')} onClick={() => setStyling((v) => !v)} style={{ fontFamily: fontCss(look.typeface), fontSize: 16, fontWeight: 600 }}>
            Aa
          </button>
        </div>
        {styling && (
          <div className="card note-style">
            <span className="label">{t('Font')}</span>
            <span className="row">
              {PAGE_FONTS.map((f) => (
                <button type="button" key={f.id} className={`note-pick${look.typeface === f.id ? ' on' : ''}`} aria-pressed={look.typeface === f.id} onClick={() => restyle({ typeface: f.id })}>
                  <span style={{ fontFamily: f.css, fontSize: 16 }}>Aa</span> {t(f.label)}
                </button>
              ))}
            </span>
            <span className="label">{t('Size')}</span>
            <span className="row">
              {PAGE_SIZES.map((z) => (
                <button type="button" key={z.id} className={`note-pick${look.size === z.id ? ' on' : ''}`} aria-pressed={look.size === z.id} onClick={() => restyle({ size: z.id })}>
                  {t(z.label)}
                </button>
              ))}
            </span>
            <span className="label">{t('Text color')}</span>
            <span className="row">{INKS.map((c) => dot(c, look.ink === c, () => restyle({ ink: c }), colourName(c)))}</span>
            <span className="label">{t('Paper')}</span>
            <span className="row">{PAPERS.map((c) => dot(c === 'white' ? 'ink' : c, look.paper === c, () => restyle({ paper: c }), c === 'white' ? t('White') : colourName(c), paperHex(c)))}</span>
            {page && !isBlank(page) && (
              <>
                <span />
                <span>
                  <Button size="sm" kind="danger" icon="trash" onClick={() => void remove()}>{t('Delete page')}</Button>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="note-sheet" style={{ maxWidth: SHEET }} onPointerDown={() => setStyling(false)}>
        <h2 className="note-when">{when}</h2>
        {failed && !page ? (
          <div className="card">
            <Empty icon="journal" title={t('Can’t open this page right now')} action={<Button icon="repeat" onClick={() => setTries((n) => n + 1)}>{t('Try again')}</Button>}>
              {t('It’s safe. Check your connection.')}
            </Empty>
          </div>
        ) : (
          <Paper
            page={page}
            look={look}
            loadKey={loadKey}
            tool={tool}
            pen={pen}
            hl={hl}
            scale={SCALE}
            label={t('Page for {date}', { date: when })}
            change={change}
            remember={(strokes) => setUndo((u) => [...u.slice(-29), strokes])}
          />
        )}
      </div>
    </section>
  );
}
