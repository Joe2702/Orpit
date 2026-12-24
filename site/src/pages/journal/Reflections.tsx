import React, { useState } from 'react';
import { dayKey } from '@core/lib/format';
import { reflectionOn, skippedDays, skipMessage } from '@core/lib/reflection';
import { useData } from '../../store';
import { useOpen } from '../../forms/host';
import { date, num, t } from '../../i18n';
import { MoodFace } from '@core/MoodFace';
import { moodOf } from '@core/lib/journal';
import { Button, paint } from '../../ui/kit';

const pad = (n: number) => String(n).padStart(2, '0');

/** "Get better tomorrow", a month at a time: what was written each day, and the days skipped. */
export function Reflections() {
  const s = useData();
  const open = useOpen();
  const [now] = useState(() => Date.now());
  const today = dayKey(now);
  const began = dayKey(s.profile.createdAt || now);
  const max = new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  const min = Number(began.slice(0, 4)) * 12 + Number(began.slice(5, 7)) - 1;
  const [at, setAt] = useState(max);
  const year = Math.floor(at / 12);
  const month = at % 12;
  const count = skippedDays(s, year, month, now);
  const message = skipMessage(count);

  const days: string[] = [];
  for (let d = new Date(year, month + 1, 0).getDate(); d >= 1; d--) {
    const k = `${year}-${pad(month + 1)}-${pad(d)}`;
    if (k <= today && k >= began) days.push(k);
  }

  return (
    <div className="grid">
      <div className="card c8">
        <div className="card-head">
          <span className="card-title">{date(new Date(year, month, 15), { month: 'long', year: 'numeric' })}</span>
          <span className="spacer" />
          <span className="row flip-rtl" style={{ gap: 4 }}>
            <Button size="sm" kind="ghost" icon="chevLeft" title={t('Previous month')} disabled={at <= min} onClick={() => setAt(at - 1)} />
            <Button size="sm" kind="ghost" icon="chevRight" title={t('Next month')} disabled={at >= max} onClick={() => setAt(at + 1)} />
          </span>
        </div>
        {days.map((k) => {
          const r = reflectionOn(s, k);
          const when = new Date(`${k}T12:00:00`);
          const words = [r?.summary, r?.good, r?.body].filter((w): w is string => !!w);
          return (
            <button type="button" key={k} data-tip="day" className="list-row click reflect-row" onClick={() => open({ kind: 'reflect', day: k })}>
              <span className="reflect-day">
                <span className="faint" style={{ fontSize: 11 }}>{date(when, { weekday: 'short' })}</span>
                <span className={r ? undefined : 'faint'} style={{ fontSize: 16, fontWeight: 600 }}>{date(when, { day: 'numeric' })}</span>
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                {r ? (
                  <>
                    <span className="own-words" style={{ fontWeight: 500 }}>{words[0] ?? t(moodOf(r.mood)?.name ?? '')}</span>
                    {words.slice(1).map((w, i) => <span key={i} className="own-words muted">{w}</span>)}
                  </>
                ) : (
                  <span className="faint">{k === today ? t('Not written yet') : t('Skipped')}</span>
                )}
              </span>
              {r?.mood != null && <MoodFace mood={r.mood} size={32} paint={paint} />}
            </button>
          );
        })}
      </div>
      <div className="card card-pad c4" style={{ alignSelf: 'start' }}>
        <div className="row" style={{ gap: 32 }}>
          <div>
            <div className="stat-label">{t('Written')}</div>
            <div className="stat-value">{num(count.written)}</div>
          </div>
          <div>
            <div className="stat-label">{t('Skipped')}</div>
            <div className="stat-value">{num(count.skipped)}</div>
          </div>
        </div>
        {message && <div className="muted" style={{ marginTop: 12 }}>{message}</div>}
        <div className="faint" style={{ marginTop: 12, fontSize: 12 }}>{t('Best in the evening, while the day is fresh.')}</div>
      </div>
    </div>
  );
}
