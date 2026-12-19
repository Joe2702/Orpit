import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { api, ApiError } from '../api';
import { BackButton, Pressable } from '../ui';
import { OfflineQueuedError } from '../lib/offline';
import { track } from '../lib/usage';
import { dayKey } from '../lib/format';
import { PICK_COLORS } from '../lib/palette';
import {
  DEFAULT_LOOK, INKS, PAGE_FONTS, PAGE_MAX, PAGE_MAX_Y, PAGE_SIZES, PAPERS, cachePage, cachedPage, cleanPage, dotHex, fontCss, inkBottom, inkHex,
  isBlank, loadPageFonts, morePaper, pageMeta, paperHex, simplify, strokeNear, strokePath, uncachePage,
} from '../lib/pages';
import type { AppState, Page, PageLook, Stroke } from '../types';
import { date, t, tk } from '../i18n';

// A day's page of Notes: paper with a dotted grid, typed on in a font and
// colours of one's choosing, and drawn on by hand, with a finger or an Apple
// Pencil. An Apple Pencil draws even while typing, as on paper; a finger
// draws once the pencil or highlighter is picked, and two fingers scroll.
//
// Saved whole a moment after each change, and when leaving. The state only
// has each page's outline, so the page itself is fetched on opening and kept
// on the phone (lib/pages.ts), to be read and written with no connection.

type Tool = 'type' | 'pen' | 'hl' | 'eraser';
type Status = 'idle' | 'saving' | 'saved' | 'queued' | 'error';

const LOOK_KEY = 'orbit_page_look';
const PEN_W = [5, 9, 16];
/** The colours by name, for VoiceOver. */
const COLOUR: Record<string, string> = {
  ink: tk('Ink'), indigo: tk('Indigo'), teal: tk('Teal'), emerald: tk('Green'), amber: tk('Amber'), coral: tk('Coral'), rose: tk('Rose'), purple: tk('Purple'),
};
const HL_W = [28, 44, 60];

/** The look the last page was given, for the next new one. */
function lastLook(): PageLook {
  try {
    const v = JSON.parse(localStorage.getItem(LOOK_KEY) || 'null');
    if (!v || typeof v !== 'object') return DEFAULT_LOOK;
    const c = cleanPage('', v);
    return { typeface: c.typeface, size: c.size, ink: c.ink, paper: c.paper };
  } catch {
    return DEFAULT_LOOK;
  }
}
function keepLook(l: PageLook) {
  try {
    localStorage.setItem(LOOK_KEY, JSON.stringify(l));
  } catch {
    /* the next page starts plain */
  }
}

function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
}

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
  const toolRef = useRef<Tool>('type');
  toolRef.current = tool;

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

  // ---- The paper's size ----
  const paperRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [paperW, setPaperW] = useState(360);
  const [textH, setTextH] = useState(0);
  useLayoutEffect(() => {
    const el = paperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setPaperW(el.clientWidth || 360));
    ro.observe(el);
    setPaperW(el.clientWidth || 360);
    return () => ro.disconnect();
  }, [page != null]);
  // The text area grows with what's written in it, so the page scrolls as one.
  useLayoutEffect(() => {
    const a = areaRef.current;
    if (!a) return;
    a.style.height = '0px';
    a.style.height = `${a.scrollHeight}px`;
    setTextH(a.scrollHeight);
  }, [page?.body, page?.typeface, page?.size, paperW]);
  // While typing, a finger scrolls the page but an Apple Pencil still draws:
  // its touches (touchType 'stylus') are kept from scrolling, which leaves
  // the pointer events below to draw with them.
  useEffect(() => {
    const el = paperRef.current;
    if (!el) return;
    // With the pencil, highlighter or eraser picked, no touch scrolls the
    // page either (two fingers scroll it by hand, below), even in the moment
    // before iOS has taken in the page's touch-action.
    const stylus = (e: TouchEvent) => {
      if (toolRef.current !== 'type' || Array.from(e.changedTouches).some((x) => (x as Touch & { touchType?: string }).touchType === 'stylus')) e.preventDefault();
    };
    el.addEventListener('touchstart', stylus, { passive: false });
    el.addEventListener('touchmove', stylus, { passive: false });
    return () => {
      el.removeEventListener('touchstart', stylus);
      el.removeEventListener('touchmove', stylus);
    };
  }, [page != null, unreadable]);
  const unit = paperW / 1000; // px per page unit
  const drawn = page ? inkBottom(page.strokes) * unit : 0;
  // A screenful to begin with, and always room under what's written. The paper
  // only ever gets longer while the page is open: taking back a line or
  // rubbing one out leaves it as long as it was.
  const [tall, setTall] = useState(0);
  const minH = Math.max(tall, typeof window !== 'undefined' ? window.innerHeight : 720, textH + 96, drawn + (tool === 'type' ? 96 : 480));
  useLayoutEffect(() => {
    if (minH > tall) setTall(minH);
  }, [minH, tall]);
  // Scrolling down to the end of the paper adds another sheet to it, whether
  // or not anything is written yet.
  const paper = useRef({ h: minH, max: PAGE_MAX_Y * unit });
  paper.current = { h: minH, max: PAGE_MAX_Y * unit };
  useEffect(() => {
    let last: number | null = null;
    const onScroll = (e: Event) => {
      const sc = scrollerOf(paperRef.current);
      if (!sc || e.target !== sc) return;
      const down = sc.scrollTop > (last ?? 0);
      last = sc.scrollTop;
      if (down) setTall((h) => Math.max(h, morePaper(paper.current.h, sc.scrollHeight - sc.clientHeight - sc.scrollTop, sc.clientHeight, paper.current.max)));
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  // ---- Drawing ----
  const livePath = useRef<SVGPathElement>(null);
  const stroke = useRef<{ id: number; s: Stroke } | null>(null);
  const erasing = useRef<number | null>(null);
  const touches = useRef(new Map<number, number>());
  const pan = useRef<number | null>(null);
  const penSeen = useRef(0);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = paperRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * 1000, ((e.clientY - r.top) / r.width) * 1000];
  };
  const eraseAt = (x: number, y: number) =>
    change((p) => {
      const kept = p.strokes.filter((s) => !strokeNear(s, x, y, 14));
      return kept.length === p.strokes.length ? p : { ...p, strokes: kept };
    });

  const down = (e: React.PointerEvent) => {
    if (!page || unreadable) return;
    // An Apple Pencil draws whatever is picked; a finger only once a pencil, highlighter or eraser is.
    const pen = e.pointerType === 'pen';
    if (pen) penSeen.current = Date.now();
    const use: Tool | null = tool === 'type' ? (pen ? 'pen' : null) : tool;
    if (!use) return;
    // The side of a hand resting on the glass while the Pencil writes.
    if (e.pointerType === 'touch' && Date.now() - penSeen.current < 1500) return;
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, e.clientY);
      if (touches.current.size >= 2) {
        // Two fingers: scroll, and the line the first one started isn't one.
        stroke.current = null;
        livePath.current?.setAttribute('d', '');
        pan.current = [...touches.current.values()].reduce((a, b) => a + b, 0) / touches.current.size;
        return;
      }
    }
    e.preventDefault();
    paperRef.current?.setPointerCapture(e.pointerId);
    const [x, y] = at(e);
    if (use === 'eraser') {
      erasing.current = e.pointerId;
      setUndo((u) => [...u.slice(-29), page.strokes]);
      eraseAt(x, y);
      return;
    }
    const s: Stroke = use === 'hl' ? { t: 'hl', c: hlColor, w: hlW, p: [x, y] } : { t: 'pen', c: tool === 'type' ? 'ink' : penColor, w: tool === 'type' ? PEN_W[0] : penW, p: [x, y] };
    stroke.current = { id: e.pointerId, s };
    const el = livePath.current;
    if (el) {
      el.setAttribute('d', strokePath(s.p));
      el.setAttribute('stroke', inkHex(s.c));
      el.setAttribute('stroke-width', String(s.w));
      el.setAttribute('opacity', s.t === 'hl' ? '0.38' : '1');
      el.setAttribute('stroke-linecap', s.t === 'hl' ? 'square' : 'round');
    }
  };

  const move = (e: React.PointerEvent) => {
    if (touches.current.has(e.pointerId)) touches.current.set(e.pointerId, e.clientY);
    if (pan.current != null && touches.current.size >= 2) {
      const mid = [...touches.current.values()].reduce((a, b) => a + b, 0) / touches.current.size;
      const sc = scrollerOf(paperRef.current);
      if (sc) sc.scrollTop -= mid - pan.current;
      pan.current = mid;
      return;
    }
    if (erasing.current === e.pointerId) {
      const [x, y] = at(e);
      eraseAt(x, y);
      return;
    }
    const cur = stroke.current;
    if (!cur || cur.id !== e.pointerId) return;
    const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = at(ev);
      const p = cur.s.p;
      if (Math.hypot(x - p[p.length - 2], y - p[p.length - 1]) >= 1.5) p.push(x, y);
    }
    livePath.current?.setAttribute('d', strokePath(cur.s.p));
  };

  const up = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pan.current = null;
    if (erasing.current === e.pointerId) {
      erasing.current = null;
      return;
    }
    const cur = stroke.current;
    if (!cur || cur.id !== e.pointerId) return;
    stroke.current = null;
    livePath.current?.setAttribute('d', '');
    const s: Stroke = { ...cur.s, p: simplify(cur.s.p).map((v) => Math.round(v)) };
    haptic(4);
    setUndo((u) => [...u.slice(-29), page!.strokes]);
    change((p) => ({ ...p, strokes: [...p.strokes, s] }));
  };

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
        if (id !== 'type') areaRef.current?.blur();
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
  const colourName = (c: string) => t(COLOUR[c] ?? c);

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
          <div
            ref={paperRef}
            data-no-pull
            data-own-swipe={tool !== 'type' ? '' : undefined}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            style={{
              position: 'relative', minHeight: minH, borderRadius: 'calc(var(--r-lg) * var(--sq))', overflow: 'hidden',
              // backgroundColor, not the background shorthand: a change of paper would reset the dots' spacing.
              backgroundColor: paperHex(look.paper), backgroundImage: `radial-gradient(circle, ${dotHex(look.paper)} 1.1px, transparent 1.5px)`, backgroundSize: '22px 22px', backgroundPosition: '11px 11px',
              boxShadow: '0 1px 2px rgba(0,0,0,.08), 0 8px 24px -12px rgba(0,0,0,.35)', touchAction: tool === 'type' ? 'auto' : 'none',
              cursor: tool === 'type' ? 'text' : 'crosshair',
            }}
          >
            <textarea
              key={loadKey}
              ref={areaRef}
              defaultValue={page?.body ?? ''}
              readOnly={!page}
              // Empty, "auto" would be left to right, even in Arabic.
              dir={page?.body ? 'auto' : undefined}
              aria-label={t('Page for {date}', { date: when })}
              placeholder={page ? t('Write anything…') : t('Opening…')}
              maxLength={PAGE_MAX}
              onChange={(e) => {
                const v = e.target.value;
                change((p) => ({ ...p, body: v }));
              }}
              style={{
                position: 'relative', zIndex: 1, display: 'block', width: '100%', minHeight: 160, border: 'none', outline: 'none', resize: 'none', overflow: 'hidden',
                background: 'transparent', padding: '24px 20px', color: inkHex(look.ink), fontFamily: fontCss(look.typeface),
                fontSize: look.size === 'lg' ? 'var(--t-title2)' : look.size === 'sm' ? 'var(--t-callout)' : 'var(--t-title3)',
                lineHeight: 1.55, pointerEvents: tool === 'type' ? 'auto' : 'none', caretColor: inkHex(look.ink),
              }}
            />
            <svg
              aria-hidden
              viewBox={`0 0 1000 ${Math.max(1, (minH / unit) || 1)}`}
              preserveAspectRatio="xMinYMin meet"
              // Multiplied onto the paper, so a highlighter tints the words under it the way ink does.
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 2, pointerEvents: 'none', overflow: 'visible', mixBlendMode: 'multiply' }}
            >
              <g>
                {page?.strokes.filter((s) => s.t === 'hl').map((s, i) => (
                  <path key={`h${i}`} d={strokePath(s.p)} fill="none" stroke={inkHex(s.c)} strokeWidth={s.w} strokeLinecap="square" strokeLinejoin="round" opacity={0.38} />
                ))}
              </g>
              {page?.strokes.filter((s) => s.t === 'pen').map((s, i) => (
                <path key={`p${i}`} d={strokePath(s.p)} fill="none" stroke={inkHex(s.c)} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" />
              ))}
              <path ref={livePath} fill="none" strokeLinejoin="round" />
            </svg>
          </div>
        )}
      </div>

      {/* The tools, above the keyboard when it's up. */}
      {!unreadable && (
        <div style={{ position: 'sticky', bottom: 0, zIndex: 6, padding: '8px 16px calc(8px + env(safe-area-inset-bottom))' }}>
          <div className="glass-strong" data-lens="toolbar" style={{ borderRadius: 'calc(var(--r-xl) * var(--sq))', padding: 8, boxShadow: 'var(--shadow)' }}>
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
