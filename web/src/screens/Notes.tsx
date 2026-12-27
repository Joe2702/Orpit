import React, { useMemo } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable, SectionLabel } from '../ui';
import { IconChevron } from '../icons';
import { Hold } from '../HoldMenu';
import { useItemMenus } from '../lib/itemMenus';
import { Glyph } from '../lib/appIcons';
import { dayKey } from '../lib/format';
import { dotHex, fontCss, inkHex, pageTree, paperHex } from '../lib/pages';
import type { PageMeta } from '../types';
import { date, t, tn, yearStr } from '../i18n';
import { Count, useSharedNotes } from './friends/parts';

// Notes → a folder for each year → a folder for each month → a page for each
// day. Three screens, so Back walks up the folders the way it came down.

const card: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 };
const monthName = (year: number, month: number) => date(new Date(year, month, 15), { month: 'long' });

function Header({ title, sub }: { title: string; sub?: string }) {
  const { back } = useStore();
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{title}</div>
      </div>
      {sub && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 2px 24px' }}>{sub}</div>}
    </>
  );
}

/** A folder: a year, or a month in it. */
function Folder({ title, note, onClick, last }: { title: string; note: string; onClick: () => void; last: boolean }) {
  return (
    <Pressable block onClick={onClick} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', cursor: 'pointer', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
      <span style={{ width: 24, flex: 'none', display: 'flex', justifyContent: 'center' }}>
        <Glyph name="folder" size={20} color="var(--amber)" />
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{title}</div>
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{note}</div>
      </div>
      <IconChevron />
    </Pressable>
  );
}

/** A small piece of the page's own paper, dots and all, with its day on it (or what it's handed instead). */
export function Swatch({ p, day, children }: { p: Pick<PageMeta, 'paper' | 'ink' | 'typeface'> | null; day?: string; children?: React.ReactNode }) {
  const paper = p?.paper ?? 'white';
  return (
    <span
      aria-hidden
      style={{
        width: 44, height: 52, flex: 'none', borderRadius: 'calc(var(--r-sm) * var(--sq))', backgroundColor: paperHex(paper),
        backgroundImage: `radial-gradient(circle, ${dotHex(paper)} 1px, transparent 1.4px)`, backgroundSize: '8px 8px',
        boxShadow: '0 1px 3px rgba(0,0,0,.18), inset 0 0 0 1px rgba(0,0,0,.06)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: inkHex(p?.ink ?? 'ink'), fontFamily: fontCss(p?.typeface ?? 'serif'), fontSize: 'var(--t-title3)', fontWeight: 600,
      }}
    >
      {day ? date(new Date(`${day}T12:00:00`), { day: 'numeric' }) : children}
    </span>
  );
}

/** One page in a list: its day, how long it is, and how it starts. */
function PageRow({ p, last }: { p: PageMeta; last: boolean }) {
  const { go } = useStore();
  const menus = useItemMenus();
  const at = new Date(`${p.day}T12:00:00`);
  return (
    <Hold items={() => menus.page(p)}>
    <Pressable block onClick={() => go('page', { day: p.day })} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: 'pointer', borderBottom: last ? 'none' : '1px solid var(--hairline)' }}>
      <Swatch p={p} day={p.day} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{date(at, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2 }}>
          {p.preview || (p.marks ? t('A drawing') : '')}
        </div>
        <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', marginTop: 2 }}>
          {[p.words ? tn(p.words, 'one word', '{n} words') : null, p.marks ? tn(p.marks, 'one stroke drawn', '{n} strokes drawn') : null].filter(Boolean).join(' · ')}
        </div>
      </div>
      <IconChevron />
    </Pressable>
    </Hold>
  );
}

/** Notes: today's page, then a folder for each year. */
export function Notes() {
  const { state, go, guest, needAccount } = useStore();
  const { data: shared } = useSharedNotes(!guest);
  const fresh = (shared ?? []).filter((n) => n.fresh).length;
  const pages = state!.pages || [];
  const tree = useMemo(() => pageTree(pages), [pages]);
  const today = dayKey();
  const todays = pages.find((p) => p.day === today) ?? null;

  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <Header title={t('Notes')} sub={t('A page of paper for every day. Write, draw, highlight.')} />

      <Pressable block data-tip="today" onClick={() => go('page', { day: today })} className="press99" style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, padding: 16, cursor: 'pointer' }}>
        <Swatch p={todays} day={today} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{todays ? t('Today’s page') : t('Start today’s page')}</div>
          <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2 }}>
            {todays ? todays.preview || t('A drawing') : date(Date.now(), { weekday: 'long', month: 'long', day: 'numeric' })}
          </div>
        </div>
        <IconChevron />
      </Pressable>

      {/* Everything friends shared, and what's shared with them. */}
      <Pressable block data-tip="shared" onClick={() => (guest ? void needAccount() : go('sharedNotes'))} className="pressRow" style={{ ...card, display: 'flex', alignItems: 'center', gap: 12, padding: 16, cursor: 'pointer' }}>
        <span style={{ width: 24, flex: 'none', display: 'flex', justifyContent: 'center' }}><Glyph name="people" size={21} color="var(--indigo)" /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{t('Shared notes')}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{shared?.length ? tn(shared.length, 'One note', '{n} notes') : t('Notes you and your friends share')}</div>
        </div>
        <Count n={fresh} />
        <IconChevron />
      </Pressable>

      {tree.length > 0 ? (
        <>
          <SectionLabel>{t('Years')}</SectionLabel>
          <div data-tip="years" style={card}>
            {tree.map((y, i) => (
              <Folder
                key={y.year}
                title={yearStr(y.year)}
                note={tn(y.months.reduce((a, m) => a + m.pages.length, 0), 'One page', '{n} pages')}
                onClick={() => go('notesYear', { year: y.year })}
                last={i === tree.length - 1}
              />
            ))}
          </div>
        </>
      ) : (
        <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'center', margin: '8px 16px', lineHeight: 1.5 }}>{t('Each page is filed by year and month, so any day is easy to find again.')}</div>
      )}
    </div>
  );
}

/** A year: a folder for each month that has pages. */
export function NotesYear() {
  const { state, go, screenData } = useStore();
  const year = Number(screenData?.year) || new Date().getFullYear();
  const months = useMemo(() => pageTree(state!.pages || []).find((y) => y.year === year)?.months ?? [], [state, year]);
  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <Header title={yearStr(year)} sub={tn(months.reduce((a, m) => a + m.pages.length, 0), 'One page this year', '{n} pages this year')} />
      {months.length > 0 && (
        <div style={card}>
          {months.map((m, i) => (
            <Folder key={m.month} title={monthName(year, m.month)} note={tn(m.pages.length, 'One page', '{n} pages')} onClick={() => go('notesMonth', { year, month: m.month })} last={i === months.length - 1} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A month: its pages, newest first. */
export function NotesMonth() {
  const { state, screenData } = useStore();
  const year = Number(screenData?.year) || new Date().getFullYear();
  const month = Number.isFinite(Number(screenData?.month)) ? Number(screenData.month) : new Date().getMonth();
  const pages = useMemo(() => pageTree(state!.pages || []).find((y) => y.year === year)?.months.find((m) => m.month === month)?.pages ?? [], [state, year, month]);
  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <Header title={date(new Date(year, month, 15), { month: 'long', year: 'numeric' })} sub={tn(pages.length, 'One page', '{n} pages')} />
      {pages.length > 0 && (
        <div style={card}>
          {pages.map((p, i) => (
            <PageRow key={p.day} p={p} last={i === pages.length - 1} />
          ))}
        </div>
      )}
    </div>
  );
}
