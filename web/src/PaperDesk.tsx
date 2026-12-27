import React, { useEffect, useState } from 'react';
import { useStore } from './store';
import { BackButton, Pressable } from './ui';
import { HL_W, PEN_W, Paper, type Tool } from './Paper';
import { PICK_COLORS } from './lib/palette';
import { INKS, INK_NAMES, PAGE_FONTS, PAGE_SIZES, PAPERS, fontCss, inkHex, keepLook, loadPageFonts, paperHex } from './lib/pages';
import type { Page, PageLook, Stroke } from './types';
import { t } from './i18n';

/**
 * A sheet of paper with its tools: the type, the pencil, the highlighter, and
 * the page's own font and colours. What's written, and where it's kept, is the
 * caller's: a day's page (screens/PageEditor.tsx) or a shared note
 * (screens/friends/SharedNoteEdit.tsx).
 */
export function PaperDesk({ title, label, said, busy, bad, page, look, loadKey, change, onDelete, deleteLabel, end, instead }: {
  title: React.ReactNode;
  /** What the paper is called, for a screen reader. */
  label: string;
  /** Where the saving stands, under the title. */
  said: string;
  busy?: boolean;
  bad?: boolean;
  page: Page | null;
  look: PageLook;
  loadKey: number;
  change: (fn: (p: Page) => Page) => void;
  onDelete?: () => void;
  deleteLabel?: string;
  /** Another button in the header. */
  end?: React.ReactNode;
  /** Shown in the paper's place, with no tools, when it can't be opened. */
  instead?: React.ReactNode;
}) {
  const { back, haptic } = useStore();
  const [tool, setTool] = useState<Tool>('type');
  const [penColor, setPenColor] = useState('ink');
  const [hlColor, setHlColor] = useState('amber');
  const [penW, setPenW] = useState(PEN_W[1]);
  const [hlW, setHlW] = useState(HL_W[1]);
  const [styling, setStyling] = useState(false);
  const [undo, setUndo] = useState<Stroke[][]>([]);

  useEffect(() => {
    if (page) loadPageFonts(page.typeface);
  }, [page?.typeface]);

  const restyle = (l: Partial<PageLook>) => {
    change((p) => {
      const next = { ...p, ...l };
      keepLook({ typeface: next.typeface, size: next.size, ink: next.ink, paper: next.paper });
      return next;
    });
  };
  const takeBack = () => {
    const prev = undo[undo.length - 1];
    if (!prev) return;
    haptic();
    setUndo((u) => u.slice(0, -1));
    change((p) => ({ ...p, strokes: prev }));
  };

  // ---- Drawing it ----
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
          {typeof title === 'string' ? <div className="display" style={{ fontSize: 'var(--t-title2)', lineHeight: 1.15, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div> : title}
          <div aria-live="polite" style={{ fontSize: 'var(--t-cap)', color: bad ? 'var(--danger)' : 'var(--text3)', minHeight: typeof title === 'string' ? 16 : 0 }}>{tool !== 'type' && !busy && !bad ? t('Scroll with two fingers') : said}</div>
        </div>
        <Pressable onClick={() => setStyling((v) => !v)} aria-pressed={styling} aria-label={t('Page style')} className="press92 hit" style={{ height: 40, padding: '0 16px', borderRadius: 'var(--r-pill)', border: 'var(--card-line) solid var(--border)', background: styling ? 'var(--indigo)' : 'var(--surface)', color: styling ? 'var(--on-accent)' : 'var(--text)', display: 'flex', alignItems: 'center', fontFamily: fontCss(look.typeface), fontSize: 'var(--t-callout)', fontWeight: 600, cursor: 'pointer' }}>
          Aa
        </Pressable>
        {end}
      </div>

      <div style={{ flex: 1, padding: '8px 16px 16px' }}>
        {instead || (
          <Paper
            page={page}
            look={look}
            loadKey={loadKey}
            tool={tool}
            pen={{ c: penColor, w: penW }}
            hl={{ c: hlColor, w: hlW }}
            label={label}
            change={change}
            remember={(strokes) => setUndo((u) => [...u.slice(-29), strokes])}
            haptic={haptic}
          />
        )}
      </div>

      {/* The tools, above the keyboard when it's up. */}
      {!instead && (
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
                <div style={{ fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Text color')}</div>
                <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
                  {INKS.map((c) => swatch(c, look.ink === c, () => restyle({ ink: c }), colourName(c)))}
                </div>
                <div style={{ fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Paper')}</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                  {PAPERS.map((c) => swatch(c === 'white' ? 'ink' : c, look.paper === c, () => restyle({ paper: c }), c === 'white' ? t('White') : colourName(c), paperHex(c)))}
                </div>
                {onDelete && (
                  <Pressable
                    onClick={() => {
                      setStyling(false);
                      onDelete();
                    }}
                    className="press96" style={{ minHeight: 36, display: 'inline-flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer' }}>
                    {deleteLabel}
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
