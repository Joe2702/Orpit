import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PAGE_MAX, PAGE_MAX_Y, dotHex, fontCss, inkBottom, inkHex, loadPageFonts, morePaper, paperHex, simplify, strokeNear, strokePath } from './lib/pages';
import type { Page, PageLook, Stroke } from './types';
import { t } from './i18n';

// The paper of a Notes page: a dotted sheet to type on and draw on by hand,
// that grows as it's scrolled. The phone app's editor (screens/PageEditor.tsx)
// and the website's (site/src/pages/journal/Notes.tsx) put their own tools and
// saving round it, so a page looks and behaves the same on both.

export type Tool = 'type' | 'pen' | 'hl' | 'eraser';
export const PEN_W = [5, 9, 16];
export const HL_W = [28, 44, 60];

function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement as HTMLElement | null;
}

/** The sheet itself: its colour, its dots and its shadow. */
const dotted = (look: PageLook, scale: number): React.CSSProperties => ({
  // backgroundColor, not the background shorthand: a change of paper would reset the dots' spacing.
  backgroundColor: paperHex(look.paper), backgroundImage: `radial-gradient(circle, ${dotHex(look.paper)} ${1.1 * scale}px, transparent ${1.5 * scale}px)`, backgroundSize: `${22 * scale}px ${22 * scale}px`, backgroundPosition: `${11 * scale}px ${11 * scale}px`,
  boxShadow: '0 1px 2px rgba(0,0,0,.08), 0 8px 24px -12px rgba(0,0,0,.35)',
});
/** How the words sit on it. The same to write and to read, or a highlight would miss its words. */
const lettering = (look: PageLook, scale: number): React.CSSProperties => ({
  padding: `${24 * scale}px ${20 * scale}px`, color: inkHex(look.ink), fontFamily: fontCss(look.typeface),
  fontSize: `calc(${look.size === 'lg' ? 'var(--t-title2)' : look.size === 'sm' ? 'var(--t-callout)' : 'var(--t-title3)'} * ${scale})`,
  lineHeight: 1.55,
});

/** What's drawn: the highlighter under the pencil. */
function Ink({ strokes }: { strokes: Stroke[] }) {
  return (
    <>
      <g>
        {strokes.filter((s) => s.t === 'hl').map((s, i) => (
          <path key={`h${i}`} d={strokePath(s.p)} fill="none" stroke={inkHex(s.c)} strokeWidth={s.w} strokeLinecap="square" strokeLinejoin="round" opacity={0.38} />
        ))}
      </g>
      {strokes.filter((s) => s.t === 'pen').map((s, i) => (
        <path key={`p${i}`} d={strokePath(s.p)} fill="none" stroke={inkHex(s.c)} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </>
  );
}

/** The same paper to read and not write on: a shared note, as long as what's on it. */
export function PaperSheet({ page, scale = 1 }: { page: PageLook & { body: string; strokes: Stroke[] }; scale?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(360);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.clientWidth || 360);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 360));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    loadPageFonts(page.typeface);
  }, [page.typeface]);
  return (
    <div ref={ref} style={{ position: 'relative', minHeight: Math.max(160, (inkBottom(page.strokes) * w) / 1000 + 32), borderRadius: 'calc(var(--r-lg) * var(--sq))', overflow: 'hidden', ...dotted(page, scale) }}>
      <div dir="auto" style={{ ...lettering(page, scale), whiteSpace: 'pre-wrap', overflowWrap: 'break-word', userSelect: 'text', WebkitUserSelect: 'text' }}>{page.body}</div>
      {page.strokes.length > 0 && (
        <svg role="img" aria-label={t('A drawing')} viewBox="0 0 1000 1000" style={{ position: 'absolute', insetInline: 0, top: 0, width: '100%', height: w, pointerEvents: 'none', overflow: 'visible', mixBlendMode: 'multiply' }}>
          <Ink strokes={page.strokes} />
        </svg>
      )}
    </div>
  );
}

export function Paper({ page, look, loadKey, tool, pen, hl, label, scale = 1, change, remember, haptic }: {
  page: Page | null;
  look: PageLook;
  /** A new one when the page was loaded from outside, so the text starts again from it. */
  loadKey: number;
  tool: Tool;
  pen: { c: string; w: number };
  hl: { c: string; w: number };
  /** What the page is called, for a screen reader. */
  label: string;
  /**
   * How much larger than on a phone everything is drawn. The website's sheet is
   * a phone's sheet enlarged, not a wider one: the lines break at the same
   * words, so a highlight made on one is still over its words on the other.
   */
  scale?: number;
  change: (fn: (p: Page) => Page) => void;
  /** The drawing as it was before a stroke or a rub, for undoing it. */
  remember: (strokes: Stroke[]) => void;
  haptic?: (ms?: number) => void;
}) {
  const toolRef = useRef<Tool>(tool);
  toolRef.current = tool;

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
  }, [page != null]);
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
      // On the website the page itself scrolls, and says so as the document.
      const from = e.target === document ? document.scrollingElement : e.target;
      if (!sc || from !== sc) return;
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
    // A mouse draws with its main button; the others keep what they do.
    if (!page || (e.pointerType === 'mouse' && e.button !== 0)) return;
    // An Apple Pencil draws whatever is picked; a finger only once a pencil, highlighter or eraser is.
    const stylus = e.pointerType === 'pen';
    if (stylus) penSeen.current = Date.now();
    const use: Tool | null = tool === 'type' ? (stylus ? 'pen' : null) : tool;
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
      remember(page.strokes);
      eraseAt(x, y);
      return;
    }
    const s: Stroke = use === 'hl' ? { t: 'hl', c: hl.c, w: hl.w, p: [x, y] } : { t: 'pen', c: tool === 'type' ? 'ink' : pen.c, w: tool === 'type' ? PEN_W[0] : pen.w, p: [x, y] };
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
    haptic?.(4);
    remember(page!.strokes);
    change((p) => ({ ...p, strokes: [...p.strokes, s] }));
  };

  return (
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
        ...dotted(look, scale), touchAction: tool === 'type' ? 'auto' : 'none',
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
        aria-label={label}
        placeholder={page ? t('Write anything…') : t('Opening…')}
        maxLength={PAGE_MAX}
        onChange={(e) => {
          const v = e.target.value;
          change((p) => ({ ...p, body: v }));
        }}
        style={{
          position: 'relative', zIndex: 1, display: 'block', width: '100%', minHeight: 160, border: 'none', outline: 'none', resize: 'none', overflow: 'hidden',
          background: 'transparent', ...lettering(look, scale), pointerEvents: tool === 'type' ? 'auto' : 'none', caretColor: inkHex(look.ink),
        }}
      />
      <svg
        aria-hidden
        viewBox={`0 0 1000 ${Math.max(1, (minH / unit) || 1)}`}
        preserveAspectRatio="xMinYMin meet"
        // Multiplied onto the paper, so a highlighter tints the words under it the way ink does.
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', zIndex: 2, pointerEvents: 'none', overflow: 'visible', mixBlendMode: 'multiply' }}
      >
        {page && <Ink strokes={page.strokes} />}
        <path ref={livePath} fill="none" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
