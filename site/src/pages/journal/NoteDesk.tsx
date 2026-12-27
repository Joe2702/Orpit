import React, { useEffect, useRef, useState } from 'react';
import type { Page, PageLook, Stroke } from '@core/types';
import { HL_W, PEN_W, Paper, type Tool } from '@core/Paper';
import { PICK_COLORS } from '@core/lib/palette';
import { INKS, INK_NAMES, PAGE_FONTS, PAGE_SIZES, PAPERS, fontCss, inkHex, isBlank, keepLook, loadPageFonts, paperHex } from '@core/lib/pages';
import { t } from '../../i18n';
import { Button } from '../../ui/kit';
import { Icon, type IconName } from '../../ui/Icon';

// The phone app's own paper (web/src/Paper.tsx) with the tools along the top:
// what a journal page and a shared note are both written on.

// A phone's sheet, about 370 wide, drawn this much larger.
export const SHEET = 560;
export const SCALE = SHEET / 370;

export function NoteDesk({ page, look, loadKey, label, heading, status, end, change, onDelete, instead }: {
  page: Page | null;
  look: PageLook;
  /** A new one when the page was loaded from outside, so the text and the undoing start again from it. */
  loadKey: number;
  /** What the page is, for a screen reader. */
  label: string;
  heading: React.ReactNode;
  /** Beside the tools: whether it's saved. */
  status?: React.ReactNode;
  end?: React.ReactNode;
  change: (fn: (p: Page) => Page) => void;
  onDelete?: () => void;
  /** Shown where the paper would be, when it can't be opened. */
  instead?: React.ReactNode;
}) {
  const [tool, setTool] = useState<Tool>('type');
  const [pen, setPen] = useState({ c: 'ink', w: PEN_W[1] });
  const [hl, setHl] = useState({ c: 'amber', w: HL_W[1] });
  const [styling, setStyling] = useState(false);
  const [undo, setUndo] = useState<Stroke[][]>([]);
  useEffect(() => {
    setUndo([]);
  }, [loadKey]);
  useEffect(() => {
    if (page) loadPageFonts(page.typeface);
  }, [page?.typeface]);
  const restyle = (l: Partial<PageLook>) =>
    change((p) => {
      const next = { ...p, ...l };
      keepLook({ typeface: next.typeface, size: next.size, ink: next.ink, paper: next.paper });
      return next;
    });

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

  // ---- Drawing it ----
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
    <section className="note-desk" aria-label={label}>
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
          {status}
          <button type="button" data-tip="style" className={`tool${styling ? ' on' : ''}`} aria-expanded={styling} aria-label={t('Page style')} title={t('Page style')} onClick={() => setStyling((v) => !v)} style={{ fontFamily: fontCss(look.typeface), fontSize: 16, fontWeight: 600 }}>
            Aa
          </button>
          {end}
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
            {onDelete && page && !isBlank(page) && (
              <>
                <span />
                <span>
                  <Button size="sm" kind="danger" icon="trash" onClick={() => (setStyling(false), onDelete())}>{t('Delete page')}</Button>
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <div className="note-sheet" style={{ maxWidth: SHEET }} onPointerDown={() => setStyling(false)}>
        {heading}
        {instead ?? (
          <Paper
            page={page}
            look={look}
            loadKey={loadKey}
            tool={tool}
            pen={pen}
            hl={hl}
            scale={SCALE}
            label={label}
            change={change}
            remember={(strokes) => setUndo((u) => [...u.slice(-29), strokes])}
          />
        )}
      </div>
    </section>
  );
}
