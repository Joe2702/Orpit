import React, { useEffect, useMemo, useState } from 'react';
import { NavLink } from 'react-router-dom';
import type { PageMeta } from '@core/types';
import { dayKey } from '@core/lib/format';
import { dotHex, fontCss, inkHex, loadPageFonts, pageTree, paperHex } from '@core/lib/pages';
import { useData } from '../../store';
import { date, t, tn } from '../../i18n';
import { Icon } from '../../ui/Icon';
import { NotePage } from './NotePage';

/** A corner of the page's own paper, with its day on it. */
function Corner({ p, day }: { p: PageMeta | null; day: string }) {
  const paper = p?.paper ?? 'white';
  return (
    <span
      aria-hidden
      className="note-corner"
      style={{
        backgroundColor: paperHex(paper), backgroundImage: `radial-gradient(circle, ${dotHex(paper)} 1px, transparent 1.4px)`,
        color: inkHex(p?.ink ?? 'ink'), fontFamily: fontCss(p?.typeface ?? 'serif'),
      }}
    >
      {date(new Date(`${day}T12:00:00`), { day: 'numeric' })}
    </span>
  );
}

/** Notes: every page down the side, filed by month, and the one that's open beside them. */
export function Notes({ day }: { day: string }) {
  const s = useData();
  const pages = s.pages || [];
  const today = dayKey();
  const months = useMemo(() => pageTree(pages.filter((p) => p.day !== today)).flatMap((y) => y.months.map((m) => ({ key: `${y.year}-${m.month}`, year: y.year, ...m }))), [pages, today]);
  const here = months.find((m) => m.pages.some((p) => p.day === day))?.key ?? months[0]?.key;
  // The open page's month is unfolded; the others as they were left.
  const [folds, setFolds] = useState<Record<string, boolean>>({});
  useEffect(() => {
    pages.slice(0, 60).forEach((p) => loadPageFonts(p.typeface));
  }, [pages]);

  const row = (p: PageMeta | null, d: string, title: string) => (
    <NavLink key={d} to={`/journal/notes/${d}`} className={`note-row${d === day ? ' active' : ''}`} aria-current={d === day ? 'page' : undefined}>
      <Corner p={p} day={d} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="truncate" style={{ display: 'block', fontWeight: 500 }}>{title}</span>
        <span className="own-words faint truncate" style={{ fontSize: 12 }}>
          {p ? p.preview || t('A drawing') : t('Nothing on it yet')}
        </span>
      </span>
    </NavLink>
  );

  return (
    <div className="notes">
      <nav data-tip="pages" className="card notes-list" aria-label={t('Notes')}>
        {row(pages.find((p) => p.day === today) ?? null, today, t('Today’s page'))}
        {months.map((m) => {
          const shown = folds[m.key] ?? m.key === here;
          return (
            <div key={m.key}>
              <button type="button" className="note-month" aria-expanded={shown} onClick={() => setFolds((f) => ({ ...f, [m.key]: !shown }))}>
                <span className={shown ? undefined : 'flip-rtl'} style={{ display: 'flex' }}>
                  <Icon name={shown ? 'chevDown' : 'chevRight'} size={14} />
                </span>
                <span style={{ flex: 1, textAlign: 'start' }}>{date(new Date(m.year, m.month, 15), { month: 'long', year: 'numeric' })}</span>
                <span className="faint">{tn(m.pages.length, 'One page', '{n} pages')}</span>
              </button>
              {shown && m.pages.map((p) => row(p, p.day, date(new Date(`${p.day}T12:00:00`), { weekday: 'long', day: 'numeric' })))}
            </div>
          );
        })}
        {months.length === 0 && <div className="faint" style={{ padding: 12, fontSize: 12 }}>{t('Each page is filed by year and month, so any day is easy to find again.')}</div>}
      </nav>
      <NotePage key={day} day={day} />
    </div>
  );
}
