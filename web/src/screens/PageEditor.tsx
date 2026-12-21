import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { api, ApiError } from '../api';
import { BackButton, Pressable } from '../ui';
import { HL_W, PEN_W, Paper, type Tool } from '../Paper';
import { OfflineQueuedError } from '../lib/offline';
import { track } from '../lib/usage';
import { dayKey } from '../lib/format';
import { PICK_COLORS } from '../lib/palette';
import {
  DEFAULT_LOOK, INKS, INK_NAMES, PAGE_FONTS, PAGE_SIZES, PAPERS, cachePage, cachedPage, cleanPage, fontCss, inkHex, isBlank, keepLook, lastLook, loadPageFonts, pageMeta, paperHex, uncachePage,
} from '../lib/pages';
import type { AppState, Page, PageLook, Stroke } from '../types';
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
  const { state, screenData, back, applyState, haptic, showToast, confirm } = useStore();
  const day: string = typeof screenData?.day === 'string' ? screenData.day : dayKey();
  const meta = (state!.pages || []).find((p) => p.day === day) ?? null;
  const live = useRef<AppState>(state!);
  live.current = state!;

  const [page, setPage] = useState<Page | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [tool, setTool] = useState<Tool>('type');
  const [penColor, setPenColor] = useState('ink');
  const [hlColor, setHlColor] = useState('amber');
  const [penW, setPenW] = useState(PEN_W[1]);
  const [hlW, setHlW] = useState(HL_W[1]);
  const [styling, setStyling] = useState(false);
  const [undo, setUndo] = useState<Stroke[][]>([]);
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

  useEffect(() => {
    if (page) loadPageFonts(page.typeface);
  }, [page?.typeface]);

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
  const restyle = (l: Partial<PageLook>) => {
    change((p) => {
      const next = { ...p, ...l };
      keepLook({ typeface: next.typeface, size: next.size, ink: next.ink, paper: next.paper });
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

  const takeBack = () => {
    const prev = undo[undo.length - 1];
    if (!prev) return;
    haptic();
    setUndo((u) => u.slice(0, -1));
    change((p) => ({ ...p, strokes: prev }));
  };

  const remove = async () => {
    if (!(await confirm({ title: t('Delete this page?'), message: t('Its words and drawings go for good.'), confirmLabel: t('Delete'), danger: true }))) return;
    const gone = { ...(page as Page), body: '', strokes: [] };
    pending.current = gone;
    edited.current = true;
    setStyling(false);
    await send();
    // What the list of notes is told on the way out: this day has no page.
    latest.current = gone;
    back();
  };

  // ---- Drawing it ----
  const when = date(new Date(`${day}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' });
  const look = page ?? { ...DEFAULT_LOOK, ...(meta ?? {}) };
  const said =
    status === 'saving' ? t('Saving…') : status === 'queued' ? t('On this phone · syncs when online') : status === 'error' ? t('Not saved') : tool !== 'type' ? t('Scroll with two fingers') : status === 'saved' ? t('Saved') : '';
  const toolBtn = (id: Tool, label: string, icon: React.ReactNode) => (
    <Pressable
      onClick={() => {
        haptic(6);
        setTool(id);
        setStyling(false);
        // The keyboard goes with the typing.
        if (id !== 'type') (document.activeElement as HTMLElement | null)?.blur?.();
      }}
      aria-pressed={tool === id}
      aria-label={label}
      className="press92 hit"
      style={{ width: 48, height: 44, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: tool === id ? 'color-mix(in srgb,var(--indigo) 16%,transparent)' : 'transparent', color: tool === id ? 'var(--indigo)' : 'var(--text)' }}
    >
      {icon}
    </Pressable>
  );
  const svgIcon = (d: string) => (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      <path d={d} />
    </svg>
  );
  const swatch = (c: string, on: boolean, pick: () => void, label: string, bg = inkHex(c)) => (
    <Pressable key={c} onClick={pick} aria-pressed={on} aria-label={label} style={{ width: 32, height: 32, flex: 'none', borderRadius: '50%', background: bg, cursor: 'pointer', boxShadow: on ? `0 0 0 2px var(--surface), 0 0 0 4px ${inkHex(c)}` : 'inset 0 0 0 1px rgba(0,0,0,.12)' }} />
  );
  const sizeDot = (w: number, on: boolean, pick: () => void, label: string, scale: number) => (
    <Pressable key={w} onClick={pick} aria-pressed={on} aria-label={label} className="hit" style={{ width: 36, height: 36, flex: 'none', borderRadius: 'var(--r-pill)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: on ? 'color-mix(in srgb,var(--indigo) 14%,transparent)' : 'transparent' }}>
      <span style={{ width: Math.max(4, w * scale), height: Math.max(4, w * scale), borderRadius: '50%', background: 'var(--text)' }} />
    </Pressable>
  );
  const sizeName = (i: number) => [t('Thin'), t('Medium'), t('Thick')][i];
  const colourName = (c: string) => t(INK_NAMES[c] ?? c);

  return (
    <div style={{ minHeight: '100%', display: 'flex', flexDirection: 'column', animation: 'fadeIn .3s ease' }}>
      <div style={{ position: 'sticky', top: 0, zIndex: 6, display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px 8px', background: 'var(--bg)' }}>
        {/* Over the status bar too, or the paper scrolling by shows through above the header. */}
        <div aria-hidden style={{ position: 'absolute', insetInline: 0, bottom: '100%', height: 'env(safe-area-inset-top)', background: 'var(--bg)' }} />
        <BackButton onClick={back} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="display" style={{ fontSize: 'var(--t-title2)', lineHeight: 1.15, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{when}</div>
          <div aria-live="polite" style={{ fontSize: 'var(--t-cap)', color: status === 'error' ? 'var(--danger)' : 'var(--text3)', minHeight: 16 }}>{said}</div>
        </div>
        <Pressable onClick={() => setStyling((v) => !v)} aria-pressed={styling} aria-label={t('Page style')} className="press92 hit" style={{ height: 40, padding: '0 16px', borderRadius: 'var(--r-pill)', border: 'var(--card-line) solid var(--border)', background: styling ? 'var(--indigo)' : 'var(--surface)', color: styling ? 'var(--on-accent)' : 'var(--text)', display: 'flex', alignItems: 'center', fontFamily: fontCss(look.typeface), fontSize: 'var(--t-callout)', fontWeight: 600, cursor: 'pointer' }}>
          Aa
        </Pressable>
      </div>

      <div style={{ flex: 1, padding: '8px 16px 16px' }}>
        {unreadable ? (
          <div style={{ background: paperHex(look.paper), borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: 24, color: inkHex(look.ink), fontFamily: fontCss(look.typeface) }}>
            <div dir="auto" style={{ fontSize: 'var(--t-title3)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{meta?.preview}…</div>
            <div style={{ fontFamily: 'var(--font-ui)', fontSize: 'var(--t-foot)', color: '#5c5f6a', marginTop: 16 }}>{t('This page isn’t on this phone yet. Connect to open it.')}</div>
          </div>
        ) : (
          <Paper
            page={page}
            look={look}
            loadKey={loadKey}
            tool={tool}
            pen={{ c: penColor, w: penW }}
            hl={{ c: hlColor, w: hlW }}
            label={t('Page for {date}', { date: when })}
            change={change}
            remember={(strokes) => setUndo((u) => [...u.slice(-29), strokes])}
            haptic={haptic}
          />
        )}
      </div>

      {/* The tools, above the keyboard when it's up. */}
      {!unreadable && (
        <div style={{ position: 'sticky', bottom: 0, zIndex: 6, padding: '8px 16px calc(8px + env(safe-area-inset-bottom))' }}>
          {/* Clear glass over the paper; its own shadow and lit rim (theme.css). */}
          <div className="glass glass-on-paper" data-lens="toolbar" style={{ position: 'relative', borderRadius: 'calc(var(--r-xl) * var(--sq))', padding: 8 }}>
            {styling && (
              <div style={{ padding: '8px 8px 12px', borderBottom: '1px solid var(--hairline)', marginBottom: 8 }}>
                <div style={{ fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Font')}</div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                  {PAGE_FONTS.map((f) => (
                    <Pressable key={f.id} onClick={() => { loadPageFonts(f.id); restyle({ typeface: f.id }); }} aria-pressed={look.typeface === f.id} className="press96" style={{ flex: 1, height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: `1px solid ${look.typeface === f.id ? 'var(--indigo)' : 'var(--border)'}`, background: look.typeface === f.id ? 'color-mix(in srgb,var(--indigo) 10%,var(--surface))' : 'var(--surface)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                      <span style={{ fontFamily: f.css, fontSize: 'var(--t-headline)', color: 'var(--text)', lineHeight: 1 }}>Aa</span>
                      <span style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 4 }}>{t(f.label)}</span>
                    </Pressable>
                  ))}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <div style={{ fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', flex: 1 }}>{t('Size')}</div>
                  {PAGE_SIZES.map((z) => (
                    <Pressable key={z.id} onClick={() => restyle({ size: z.id })} aria-pressed={look.size === z.id} className="press96" style={{ height: 36, padding: '0 12px', borderRadius: 'var(--r-pill)', border: `1px solid ${look.size === z.id ? 'var(--indigo)' : 'var(--border)'}`, color: look.size === z.id ? 'var(--indigo)' : 'var(--text)', fontSize: 'var(--t-foot)', fontWeight: 600, display: 'flex', alignItems: 'center', cursor: 'pointer' }}>
                      {t(z.label)}
                    </Pressable>
                  ))}
                </div>
                <div style={{ fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Text colour')}</div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  {INKS.map((c) => swatch(c, look.ink === c, () => restyle({ ink: c }), colourName(c)))}
                </div>
                <div style={{ fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Paper')}</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  {PAPERS.map((c) => swatch(c === 'white' ? 'ink' : c, look.paper === c, () => restyle({ paper: c }), c === 'white' ? t('White') : colourName(c), paperHex(c)))}
                </div>
                {(meta || !!page?.body || !!page?.strokes.length) && (
                  <Pressable onClick={() => void remove()} className="press96" style={{ minHeight: 36, display: 'inline-flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer' }}>
                    {t('Delete page')}
                  </Pressable>
                )}
              </div>
            )}
            {(tool === 'pen' || tool === 'hl') && !styling && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 8px 8px', overflowX: 'auto' }}>
                {(tool === 'pen' ? INKS : PICK_COLORS).map((c) =>
                  swatch(c, (tool === 'pen' ? penColor : hlColor) === c, () => (tool === 'pen' ? setPenColor(c) : setHlColor(c)), colourName(c))
                )}
                <span style={{ width: 1, alignSelf: 'stretch', background: 'var(--hairline)', margin: '0 4px', flex: 'none' }} />
                {(tool === 'pen' ? PEN_W : HL_W).map((w, i) =>
                  sizeDot(w, (tool === 'pen' ? penW : hlW) === w, () => (tool === 'pen' ? setPenW(w) : setHlW(w)), sizeName(i), tool === 'pen' ? 0.9 : 0.32)
                )}
              </div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
              {toolBtn('type', t('Type'), svgIcon('M5 5h14M12 5v14M9 19h6'))}
              {toolBtn('pen', t('Pencil'), svgIcon('M4 20l1-4.5L15.5 5a2.1 2.1 0 0 1 3 3L8 18.5zM13.5 7l3 3'))}
              {toolBtn('hl', t('Highlighter'), svgIcon('M9 14l-4 4v2h5l3-3M9 14l7-9 4 3-7 9zM9 14l4 3'))}
              {toolBtn('eraser', t('Eraser'), svgIcon('M8 20h12M5.5 15.5l9-9a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L11 18H8z'))}
              <Pressable onClick={takeBack} aria-label={t('Undo drawing')} aria-disabled={!undo.length || undefined} className="press92 hit" style={{ width: 48, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text)', opacity: undo.length ? 1 : 0.3, cursor: 'pointer' }}>
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                  <path className="flip-rtl" d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
                </svg>
              </Pressable>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
