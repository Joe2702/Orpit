import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable } from '../ui';
import { IconChevron } from '../icons';
import { dayKey } from '../lib/format';
import { reflectionOn, skippedDays, skipMessage } from '../lib/reflection';
import { date, t } from '../i18n';

const card: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden', marginBottom: 24 };
const pad = (n: number) => String(n).padStart(2, '0');

/** Back and forward a month: "‹ December 2026 ›". */
export function MonthStep({ year, month, onChange, min, max }: { year: number; month: number; onChange: (y: number, m: number) => void; min: number; max: number }) {
  const at = year * 12 + month;
  const step = (d: number) => {
    const n = at + d;
    if (n < min || n > max) return;
    onChange(Math.floor(n / 12), n % 12);
  };
  const arrow = (d: 1 | -1, label: string) => (
    <Pressable onClick={() => step(d)} aria-label={label} aria-disabled={at + d < min || at + d > max || undefined} className="press92 hit" style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--r-pill)', opacity: at + d < min || at + d > max ? 0.3 : 1, cursor: 'pointer' }}>
      <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
        <path className="flip-rtl" d={d < 0 ? 'M11 4L6 9l5 5' : 'M7 4l5 5-5 5'} />
      </svg>
    </Pressable>
  );
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 16 }}>
      {arrow(-1, t('Previous month'))}
      <div style={{ flex: 1, textAlign: 'center', fontSize: 'var(--t-headline)', fontWeight: 600, color: 'var(--text)' }}>{date(new Date(year, month, 15), { month: 'long', year: 'numeric' })}</div>
      {arrow(1, t('Next month'))}
    </div>
  );
}

/**
 * "Get better tomorrow", looking back: each day of a month with what was
 * written, the days skipped, and a word on how the month is going.
 */
export function Reflections() {
  const { state, back, open } = useStore();
  const s = state!;
  const [now] = useState(() => Date.now());
  const today = dayKey(now);
  const began = dayKey(s.profile.createdAt || now);
  const [ym, setYm] = useState(() => ({ year: new Date(now).getFullYear(), month: new Date(now).getMonth() }));
  const min = Number(began.slice(0, 4)) * 12 + Number(began.slice(5, 7)) - 1;
  const max = new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  const count = useMemo(() => skippedDays(s, ym.year, ym.month, now), [s, ym, now]);
  const message = skipMessage(count);
  const todays = reflectionOn(s, today);

  const days: string[] = [];
  const last = new Date(ym.year, ym.month + 1, 0).getDate();
  for (let d = last; d >= 1; d--) {
    const k = `${ym.year}-${pad(ym.month + 1)}-${pad(d)}`;
    if (k <= today && k >= began) days.push(k);
  }

  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, fontSize: 'clamp(var(--t-title1), 9vw, var(--t-large))', lineHeight: 1.1, color: 'var(--text)' }}>{t('Get better tomorrow')}</div>
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 2px 24px' }}>{t('A line about the day, and what would make tomorrow better.')}</div>

      <Pressable block onClick={() => open('reflect', { day: today })} className="press99" style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, padding: 16, cursor: 'pointer' }}>
        <span aria-hidden style={{ width: 40, height: 40, flex: 'none', borderRadius: 'calc(var(--r-md) * var(--sq))', background: 'color-mix(in srgb,var(--teal) 16%,var(--surface))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="22" height="22" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'var(--teal)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d="M12 21v-7M12 14c0-3 2-5 5-5 0 3-2 5-5 5zM12 14c0-2.5-1.7-4.2-4.2-4.2 0 2.5 1.7 4.2 4.2 4.2z" />
          </svg>
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{todays ? t('Today’s reflection') : t('Write today’s')}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {todays ? todays.summary || todays.body : t('Best in the evening, while the day is fresh.')}
          </div>
        </div>
        <IconChevron />
      </Pressable>

      <MonthStep year={ym.year} month={ym.month} min={min} max={max} onChange={(year, month) => setYm({ year, month })} />

      <div style={{ ...card, display: 'flex', padding: '16px 8px', marginBottom: message ? 8 : 24 }}>
        {[
          [String(count.written), t('Written')],
          [String(count.skipped), t('Skipped')],
        ].map(([v, l], i) => (
          <React.Fragment key={l}>
            {i > 0 && <div style={{ width: 1, background: 'var(--border)' }} />}
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, color: i ? 'var(--text2)' : 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{v}</div>
              <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 4 }}>{l}</div>
            </div>
          </React.Fragment>
        ))}
      </div>
      {message && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 4px 24px', lineHeight: 1.45 }}>{message}</div>}

      {days.length > 0 && (
        <div style={card}>
          {days.map((k, i) => {
            const r = reflectionOn(s, k);
            const at = new Date(`${k}T12:00:00`);
            return (
              <Pressable block key={k} onClick={() => open('reflect', { day: k })} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', cursor: 'pointer', borderBottom: i < days.length - 1 ? '1px solid var(--hairline)' : 'none' }}>
                <div style={{ width: 44, flex: 'none', textAlign: 'center' }}>
                  <div style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text3)' }}>{date(at, { weekday: 'short' })}</div>
                  <div style={{ fontSize: 'var(--t-title3)', fontWeight: 700, color: r ? 'var(--text)' : 'var(--text3)', fontVariantNumeric: 'tabular-nums' }}>{date(at, { day: 'numeric' })}</div>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {r ? (
                    <>
                      <div style={{ fontSize: 'var(--t-body)', color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.summary || r.body}</div>
                      {r.summary && r.body && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.body}</div>}
                    </>
                  ) : (
                    <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text3)' }}>{k === today ? t('Not written yet') : t('Skipped')}</div>
                  )}
                </div>
                <IconChevron />
              </Pressable>
            );
          })}
        </div>
      )}
    </div>
  );
}
