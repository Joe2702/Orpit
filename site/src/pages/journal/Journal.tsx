import React, { useState } from 'react';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { dayKey } from '@core/lib/format';
// The faces pages are written in and the recap is set in; the rest of the site has its own.
import '@core/brandFonts';
import '@core/story.css';
import { t } from '../../i18n';
import { useOpen } from '../../forms/host';
import { Button } from '../../ui/kit';
import { PageTabs } from '../../layout/Shell';
import { Notes } from './Notes';
import { Reflections } from './Reflections';
import { Recaps } from './Recaps';
import { RecapPlayer } from './RecapPlayer';

// The written side of a day, the phone app's Notes, "Get better tomorrow" and
// monthly recap: the same pages, reflections and story, laid out for a desk.

export function Journal() {
  const open = useOpen();
  const [playing, setPlaying] = useState<{ year: number; month: number } | null>(null);
  return (
    <div className="page">
      <div className="page-head">
        <div style={{ flex: 1 }}>
          <h1 className="page-title">{t('Journal')}</h1>
          <div className="page-sub">{t('A page for every day, a word on how it went, and the month as a story.')}</div>
        </div>
        <Routes>
          <Route path="reflections" element={<Button tip="write" kind="primary" icon="pencil" onClick={() => open({ kind: 'reflect' })}>{t('Today’s reflection')}</Button>} />
          <Route path="*" element={null} />
        </Routes>
      </div>
      <PageTabs
        tabs={[
          { to: '/journal/notes', label: t('Notes') },
          { to: '/journal/reflections', label: t('Get better tomorrow') },
          { to: '/journal/recap', label: t('Monthly recap') },
        ]}
      />
      <Routes>
        <Route path="notes/:day?" element={<NotesFor />} />
        <Route path="reflections" element={<Reflections />} />
        <Route path="recap" element={<Recaps play={(year, month) => setPlaying({ year, month })} />} />
        <Route path="*" element={<Navigate to="/journal/notes" replace />} />
      </Routes>
      {playing && <RecapPlayer year={playing.year} month={playing.month} onClose={() => setPlaying(null)} />}
    </div>
  );
}

function NotesFor() {
  const { day } = useParams();
  const real = !!day && /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(Date.parse(day));
  return <Notes day={real ? day : dayKey()} />;
}
