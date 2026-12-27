import React, { useEffect, useRef, useState } from 'react';
import { date, t } from '../../i18n';
import { Button } from '../../ui/kit';

export interface Said { id: string; mine: boolean; name?: string; tag?: string; body: string; ts: number; /** May be deleted by whoever is reading. */ mayDrop?: boolean }

/** A conversation, in days: one's own on the far side, as on the phone. */
export function Talk({ list, onRemove }: { list: Said[]; onRemove?: (m: Said) => void }) {
  let last = '';
  return (
    <div className="talk">
      {list.map((m) => {
        const day = date(m.ts, { weekday: 'long', month: 'short', day: 'numeric' });
        const first = day !== last;
        last = day;
        return (
          <React.Fragment key={m.id}>
            {first && <div className="talk-day">{day}</div>}
            <div className={`said${m.mine ? ' mine' : ''}`}>
              {(m.name || m.tag) && <span className="said-who">{[m.name, m.tag].filter(Boolean).join(' · ')}</span>}
              <span className="own-words" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.body}</span>
              <span className="said-when">
                {onRemove && m.mayDrop && <button type="button" onClick={() => onRemove(m)}>{t('Delete')}</button>}
                {date(m.ts, { hour: 'numeric', minute: '2-digit' })}
              </span>
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** Enter sends, Shift and Enter starts a line. It keeps what's typed until it has gone. */
export function Composer({ placeholder, send, max = 500 }: { placeholder: string; send: (body: string) => Promise<boolean>; max?: number }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const a = box.current;
    if (!a) return;
    a.style.height = '0px';
    a.style.height = `${Math.min(140, Math.max(38, a.scrollHeight + 2))}px`;
  }, [text]);
  const go = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    if (await send(body)) setText('');
    setBusy(false);
    box.current?.focus();
  };
  return (
    <form className="row" style={{ alignItems: 'flex-end', gap: 8 }} onSubmit={(e) => (e.preventDefault(), void go())}>
      <textarea
        ref={box}
        className="textarea"
        dir={text ? 'auto' : undefined}
        rows={1}
        maxLength={max}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void go();
          }
        }}
        style={{ flex: 1, minHeight: 38, resize: 'none', padding: '8px 12px' }}
      />
      <Button type="submit" kind="primary" icon="arrowUp" title={t('Send')} disabled={!text.trim() || busy} style={{ height: 38, width: 38 }} />
    </form>
  );
}
