import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { BackButton, Pressable, SectionLabel } from '../ui';
import { IconChevron } from '../icons';
import { Hold } from '../HoldMenu';
import { MoodFace, MoodPicker } from '../MoodFace';
import { useItemMenus } from '../lib/itemMenus';
import { dayKey } from '../lib/format';
import { dayLetter } from '../lib/period';
import { draftOf, entryOf, keepDraft, moodOf } from '../lib/journal';
import { daysInARow, hasWords, reflectionOn, skippedDays, skipMessage } from '../lib/reflection';
import type { Reflection } from '../types';
import { date, num, t } from '../i18n';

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

const clamp = (lines: number): React.CSSProperties => ({ display: '-webkit-box', WebkitLineClamp: lines, WebkitBoxOrient: 'vertical', overflow: 'hidden' });

/** What was written, as it's read back: the line in the display face, then the rest in a few lines. */
function Words({ r, big }: { r: Reflection; big?: boolean }) {
  const lead = r.summary || r.good || r.body;
  const rest = [r.good, r.body].filter((x) => x && x !== lead);
  if (!lead) return <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>{t(moodOf(r.mood)?.name ?? '')}</div>;
  return (
    <>
      <div dir="auto" className={`own-text${r.summary ? ' display' : ''}`} style={{ fontSize: !r.summary ? 'var(--t-body)' : big ? 'var(--t-title1)' : 'var(--t-title3)', lineHeight: r.summary ? 1.2 : 1.45, color: 'var(--text)', ...clamp(big ? 4 : 3) }}>{lead}</div>
      {rest.map((x, i) => (
        <div key={i} dir="auto" className="own-text" style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.45, marginTop: 4, ...clamp(big ? 2 : 1) }}>{x}</div>
      ))}
    </>
  );
}

/**
 * "Get better tomorrow", the journal: today's page to open or carry on with, a
 * month of faces to find any day by, and that month's days to read back.
 */
export function Reflections() {
  const { state, back, go, haptic } = useStore();
  const menus = useItemMenus();
  const s = state!;
  const [now] = useState(() => Date.now());
  const today = dayKey(now);
  const began = dayKey(s.profile.createdAt || now);
  const [ym, setYm] = useState(() => ({ year: new Date(now).getFullYear(), month: new Date(now).getMonth() }));
  const min = Number(began.slice(0, 4)) * 12 + Number(began.slice(5, 7)) - 1;
  const max = new Date(now).getFullYear() * 12 + new Date(now).getMonth();
  const count = useMemo(() => skippedDays(s, ym.year, ym.month, now), [s, ym, now]);
  const row = useMemo(() => daysInARow(s, now), [s, now]);
  const message = skipMessage(count);
  const todays = reflectionOn(s, today);
  const write = (day: string) => go('reflect', { day });

  const prefix = `${ym.year}-${pad(ym.month + 1)}-`;
  const entries = (s.reflections || []).filter((r) => r.day.startsWith(prefix) && r.day !== today);
  const days = new Date(ym.year, ym.month + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(new Date(ym.year, ym.month, 1).getDay()).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];

  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, fontSize: 'clamp(var(--t-title1), 9vw, var(--t-large))', lineHeight: 1.1, color: 'var(--text)' }}>{t('Get better tomorrow')}</div>
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 2px 24px' }}>{t('A page at the end of each day, and what would make tomorrow better.')}</div>

      {/* Today: how it felt is one tap from here, and opens the page to say more. */}
      {hasWords(todays) ? (
        <Pressable block data-tip="wrote" onClick={() => write(today)} className="press99" style={{ ...card, padding: 20, cursor: 'pointer', background: `linear-gradient(160deg, color-mix(in srgb,var(--${moodOf(todays!.mood)?.color ?? 'indigo'}) 16%,var(--surface)), var(--surface) 70%)` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            {moodOf(todays!.mood) && <MoodFace mood={todays!.mood} size={36} />}
            <div style={{ flex: 1, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Today')}</div>
            <IconChevron />
          </div>
          <Words r={todays!} big />
        </Pressable>
      ) : (
        <div data-tip="mood" style={card}>
          <div style={{ padding: '20px 12px 12px' }}>
            <div className="display" style={{ fontSize: 'var(--t-title1)', lineHeight: 1.15, color: 'var(--text)', textAlign: 'center', marginBottom: 12 }}>{t('How was today?')}</div>
            <MoodPicker
              value={todays?.mood ?? null}
              label={t('How was today?')}
              onPick={(mood) => {
                haptic();
                // The page finds it as what was being written, and saves it.
                keepDraft(today, { ...(draftOf(today) ?? entryOf(todays)), mood });
                write(today);
              }}
            />
          </div>
          <Pressable block onClick={() => write(today)} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px', cursor: 'pointer', borderTop: '1px solid var(--hairline)' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{t('Write about today')}</div>
              <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2 }}>{t('Best in the evening, while the day is fresh.')}</div>
            </div>
            <IconChevron />
          </Pressable>
        </div>
      )}

      <MonthStep year={ym.year} month={ym.month} min={min} max={max} onChange={(year, month) => setYm({ year, month })} />

      <div data-tip="days" style={{ ...card, padding: '16px 12px 0', marginBottom: message ? 8 : 24 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', rowGap: 4 }}>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <div key={d} aria-hidden style={{ textAlign: 'center', fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text3)', paddingBottom: 4 }}>{dayLetter(d)}</div>
          ))}
          {cells.map((d, i) => {
            if (d == null) return <div key={`b${i}`} />;
            const k = `${prefix}${pad(d)}`;
            const r = reflectionOn(s, k);
            const off = k > today || k < began;
            const name = date(new Date(`${k}T12:00:00`), { weekday: 'long', month: 'long', day: 'numeric' });
            const said = r ? (moodOf(r.mood) ? t(moodOf(r.mood)!.name) : t('Written')) : off ? '' : k === today ? t('Not written yet') : t('Skipped');
            return (
              <Pressable
                key={k}
                onClick={() => !off && write(k)}
                aria-label={said ? `${name}, ${said}` : name}
                aria-disabled={off || undefined}
                tabIndex={off ? -1 : 0}
                className={off ? undefined : 'press92'}
                style={{ height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: off ? 'default' : 'pointer' }}
              >
                {r && moodOf(r.mood) ? (
                  <MoodFace mood={r.mood} size={36} />
                ) : (
                  <span style={{ width: 36, height: 36, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontVariantNumeric: 'tabular-nums', fontWeight: r || k === today ? 600 : 400, color: r ? 'var(--on-accent)' : off ? 'var(--text3)' : 'var(--text2)', opacity: off ? 0.4 : 1, background: r ? 'var(--indigo)' : 'transparent', boxShadow: k === today && !r ? 'inset 0 0 0 1.5px var(--indigo)' : undefined }}>{num(d)}</span>
                )}
              </Pressable>
            );
          })}
        </div>
        <div style={{ display: 'flex', padding: '16px 0', marginTop: 12, borderTop: '1px solid var(--hairline)' }}>
          {[
            [count.written, t('Written')],
            [count.skipped, t('Skipped')],
            [row, t('In a row')],
          ].map(([v, l], i) => (
            <React.Fragment key={String(l)}>
              {i > 0 && <div style={{ width: 1, background: 'var(--border)' }} />}
              <div style={{ flex: 1, textAlign: 'center' }}>
                <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, color: i === 1 ? 'var(--text2)' : 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{num(v as number)}</div>
                <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 4 }}>{l}</div>
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
      {message && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', margin: '0 4px 24px', lineHeight: 1.45 }}>{message}</div>}

      {entries.length > 0 && (
        <>
          <SectionLabel>{t('Looking back')}</SectionLabel>
          <div style={card}>
            {entries.map((r, i) => (
              <Hold key={r.day} items={() => menus.reflection(r)}>
                <Pressable block onClick={() => write(r.day)} className="pressRow" style={{ display: 'flex', alignItems: 'flex-start', gap: 16, padding: 16, cursor: 'pointer', borderBottom: i < entries.length - 1 ? '1px solid var(--hairline)' : 'none' }}>
                  <MoodFace mood={r.mood} size={36} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 4 }}>{date(new Date(`${r.day}T12:00:00`), { weekday: 'long', month: 'short', day: 'numeric' })}</div>
                    <Words r={r} />
                  </div>
                </Pressable>
              </Hold>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
