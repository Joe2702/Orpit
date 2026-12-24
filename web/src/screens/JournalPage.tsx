import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { BackButton, Pressable, editBtn } from '../ui';
import { MoodPicker } from '../MoodFace';
import { StepsIcon } from '../StepsHabitRow';
import { Glyph, type GlyphName } from '../lib/appIcons';
import { account } from '../lib/offline';
import { track } from '../lib/usage';
import { dayKey } from '../lib/format';
import { canWrite, dayFacts, draftOf, entryOf, entrySaver, hasEntry, lastNightsWords, moodOf, sameEntry, withEntry, type DayFact, type Entry, type SaveStatus } from '../lib/journal';
import { REFLECTION_MAX, SUMMARY_MAX, dayPlus, reflectionOn } from '../lib/reflection';
import type { AppState } from '../types';
import { date, num, t, yearStr } from '../i18n';

// "Get better tomorrow", a day's page: how it felt, the day in one line, what
// went well, and what would make tomorrow better. What was promised the night
// before is at the top, and what Orpit knows of the day is there to jog the
// memory.
//
// There is no Save to forget. Every keystroke is kept (lib/journal.ts), so
// leaving any way at all, by Back, a swipe, a call or a flat battery, leaves
// the words where they were.

const FACT_ICON: Record<Exclude<DayFact['key'], 'steps'>, GlyphName> = { habits: 'check', workout: 'dumbbell', sleep: 'moon', spent: 'cash', todos: 'target' };

const label: React.CSSProperties = { display: 'block', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 };
const line: React.CSSProperties = { height: 1, background: 'var(--hairline)', margin: '24px 0' };

/**
 * Text written straight on the page: no box, and it grows with what's in it.
 *
 * The text area isn't controlled: React writing a value back mid-word loses
 * keystrokes on an iPhone. Its height comes from a hidden copy of the text in
 * the same grid cell, so the page never jumps while someone types.
 */
function Writing({ id, start, placeholder, max, oneLine, rows = 1, className, style, onText, onEnter }: {
  id: string;
  start: string;
  placeholder: string;
  max: number;
  /** Return moves on instead of starting a new line. */
  oneLine?: boolean;
  rows?: number;
  className?: string;
  style?: React.CSSProperties;
  onText: (v: string) => void;
  onEnter?: () => void;
}) {
  const [text, setText] = useState(start);
  const shared: React.CSSProperties = {
    gridArea: '1 / 1', width: '100%', minWidth: 0, margin: 0, padding: 0, border: 'none', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
    fontSize: 'var(--t-body)', lineHeight: 1.55, ...style,
  };
  return (
    <>
      <div style={{ display: 'grid' }}>
        <div aria-hidden className={className} style={{ ...shared, visibility: 'hidden', pointerEvents: 'none', minHeight: `${rows * (Number(style?.lineHeight) || 1.55)}em` }}>
          {text || placeholder}
          {'\u200b'}
        </div>
        <textarea
          id={id}
          defaultValue={start}
          rows={1}
          // Empty, "auto" would be left to right, even in Arabic.
          dir={text ? 'auto' : undefined}
          placeholder={placeholder}
          maxLength={max}
          enterKeyHint={oneLine ? 'next' : undefined}
          onChange={(e) => {
            setText(e.target.value);
            onText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (!oneLine || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
            e.preventDefault();
            onEnter?.();
          }}
          className={className}
          style={{ ...shared, height: '100%', background: 'transparent', color: 'var(--text)', outline: 'none', resize: 'none', overflow: 'hidden', borderRadius: 0, caretColor: 'var(--indigo)' }}
        />
      </div>
      {text.length > max * 0.8 && (
        <div aria-live="polite" style={{ fontSize: 'var(--t-cap)', color: text.length >= max ? 'var(--danger)' : 'var(--text3)', marginTop: 8, fontVariantNumeric: 'tabular-nums' }}>
          {t('{n} left', { n: num(max - text.length) })}
        </div>
      )}
    </>
  );
}

export function JournalPage() {
  const { screenData } = useStore();
  const day: string = typeof screenData?.day === 'string' ? screenData.day : dayKey();
  // A page of its own for each day: turning to another one closes and saves this one.
  return <DayPage key={day} day={day} />;
}

function DayPage({ day }: { day: string }) {
  const { state, go, back, applyState, mutateOpt, haptic, showToast, confirm } = useStore();
  const s = state!;
  const live = useRef<AppState>(s);
  live.current = s;
  const had = reflectionOn(s, day);
  // Words the app went away under come back first: they're the newest there are.
  const [left] = useState(() => draftOf(day));
  const [entry, setEntry] = useState<Entry>(() => left ?? entryOf(had));
  const newest = useRef(entry);
  const edited = useRef(!!left);
  const [loadKey, setLoadKey] = useState(0);
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [saver] = useState(() => entrySaver(day, (e) => api.saveReflection(day, e), setStatus));

  const show = (e: Entry) => {
    newest.current = e;
    setEntry(e);
  };
  const counted = useRef(false);
  const change = (part: Partial<Entry>) => {
    const e = { ...newest.current, ...part };
    show(e);
    edited.current = true;
    saver.change(e);
    if (!counted.current && hasEntry(e)) {
      counted.current = true;
      track('reflect_add');
    }
  };
  // Written on another device since, and nothing typed here yet: show that.
  useEffect(() => {
    const e = entryOf(had);
    if (edited.current || sameEntry(e, newest.current)) return;
    show(e);
    setLoadKey((k) => k + 1);
  }, [had]);

  // Leaving the page, or the app, sends what's waiting, and the rest of the
  // app hears of it. Not on every save: putting the whole account through the
  // store while someone types keeps the phone busy enough to drop keystrokes.
  useEffect(() => {
    if (left) saver.change(left);
    const who = account();
    const typed = () => (account() === who ? saver.latest() : null);
    const settle = () => {
      const e = typed();
      if (!e) return;
      saver.flush();
      applyState(withEntry(live.current, day, e), false);
      saver.kept();
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') settle();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', settle);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', settle);
      // Through the store like any other entry, so an account still being
      // fetched from before these words can't take them off the screen.
      const e = typed();
      if (e) mutateOpt((cur) => withEntry(cur, day, e), () => saver.leave()).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const today = dayKey();
  const isToday = day === today;
  const at = new Date(`${day}T12:00:00`);
  const facts = useMemo(() => dayFacts(s, day), [s, day]);
  const promise = lastNightsWords(s, day);
  const written = hasEntry(entry);
  const mood = moodOf(entry.mood);
  const tint = mood ? `var(--${mood.color})` : 'var(--indigo)';
  const wash = `color-mix(in srgb,${tint} ${mood ? 14 : 6}%,var(--bg))`;

  const done = () => {
    haptic();
    back();
    showToast(isToday ? t('Saved. Here’s to tomorrow.') : t('Saved'));
  };
  const remove = async () => {
    if (!(await confirm({ title: t('Delete this day’s journal?'), message: t('What you wrote goes for good.'), confirmLabel: t('Delete'), danger: true }))) return;
    haptic();
    change(entryOf(null));
    back();
    showToast(t('Journal deleted'));
  };
  const turn = (n: number) => {
    const to = dayPlus(day, n);
    if (!canWrite(s, to)) return;
    haptic(6);
    go('reflect', { day: to });
  };
  const said = status === 'saving' ? t('Saving…') : status === 'saved' ? t('Saved') : status === 'queued' ? t('On this phone · syncs when online') : status === 'error' ? t('Kept on this phone. Trying again.') : '';
  const arrow = (n: 1 | -1, name: string) => {
    const off = !canWrite(s, dayPlus(day, n));
    return (
      <Pressable onClick={() => turn(n)} aria-label={name} aria-disabled={off || undefined} className="press92 hit" style={{ width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: off ? 0.25 : 1, cursor: off ? 'default' : 'pointer' }}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
          <path className="flip-rtl" d={n < 0 ? 'M11 4L6 9l5 5' : 'M7 4l5 5-5 5'} />
        </svg>
      </Pressable>
    );
  };
  const focus = (id: string) => document.getElementById(id)?.focus();

  return (
    <div style={{ minHeight: '100%', position: 'relative', animation: 'fadeIn .3s ease' }}>
      {/* The light of the day: the face's own colour, fading down the page. It
          stays put while the page scrolls, so the header is never a stripe. */}
      <div aria-hidden style={{ position: 'sticky', top: 0, height: 0 }}>
        <div style={{ position: 'absolute', insetInline: 0, top: 0, height: 420, background: `linear-gradient(to bottom, ${wash} 76px, var(--bg))`, pointerEvents: 'none' }} />
      </div>

      <div style={{ position: 'sticky', top: 0, zIndex: 6, display: 'flex', alignItems: 'center', gap: 12, padding: '8px 20px', minHeight: 60, background: wash }}>
        {/* Over the status bar too, or the page scrolling by shows through above the header. */}
        <div aria-hidden style={{ position: 'absolute', insetInline: 0, bottom: '100%', height: 'env(safe-area-inset-top)', background: wash }} />
        {/* And a soft edge below it, for the words that slide under. */}
        <div aria-hidden style={{ position: 'absolute', insetInline: 0, top: '100%', height: 16, background: `linear-gradient(to bottom, ${wash}, transparent)`, pointerEvents: 'none' }} />
        <BackButton onClick={back} />
        <div aria-live="polite" style={{ flex: 1, minWidth: 0, textAlign: 'center', fontSize: 'var(--t-foot)', color: status === 'error' ? 'var(--danger)' : 'var(--text2)' }}>{said}</div>
        {written ? (
          <Pressable onClick={done} className="press96" style={{ ...editBtn(true), height: 40 }}>
            {t('Done')}
          </Pressable>
        ) : (
          <span style={{ width: 38, flex: 'none' }} />
        )}
      </div>

      <div key={loadKey} style={{ position: 'relative', padding: '8px 24px 48px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 24 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)' }}>{date(at, { weekday: 'long' })}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4 }}>
              {[isToday ? t('Today') : day === dayPlus(today, -1) ? t('Yesterday') : null, date(at, { month: 'long', day: 'numeric' }), day.slice(0, 4) !== today.slice(0, 4) ? yearStr(at.getFullYear()) : null].filter(Boolean).join(' · ')}
            </div>
          </div>
          <div style={{ display: 'flex', flex: 'none', marginInlineEnd: -8 }}>
            {arrow(-1, t('Previous day'))}
            {arrow(1, t('Next day'))}
          </div>
        </div>

        {promise && (
          <div style={{ borderInlineStart: `3px solid ${tint}`, paddingInlineStart: 16, marginBottom: 24, transition: 'border-color .4s' }}>
            <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 4 }}>{isToday ? t('To make today better, you wrote last night') : t('To make this day better, you wrote the night before')}</div>
            <div dir="auto" className="own-text" style={{ fontSize: 'var(--t-body)', lineHeight: 1.45, color: 'var(--text)', whiteSpace: 'pre-line', display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{promise}</div>
          </div>
        )}

        <div style={{ ...label, marginBottom: 4 }}>{isToday ? t('How was today?') : t('How was the day?')}</div>
        <div style={{ margin: '0 -8px' }}>
          <MoodPicker
            value={entry.mood}
            label={isToday ? t('How was today?') : t('How was the day?')}
            onPick={(m) => {
              haptic();
              change({ mood: m });
            }}
          />
        </div>

        <div style={line} />
        <label htmlFor="journal-line" style={label}>{t('The day in one line')}</label>
        <Writing id="journal-line" start={entry.summary} placeholder={t('Slow start, strong finish')} max={SUMMARY_MAX} oneLine className="display" style={{ fontSize: 'var(--t-title1)', lineHeight: 1.2 }} onText={(v) => change({ summary: v })} onEnter={() => focus('journal-good')} />

        {facts.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', marginTop: 24 }}>
            {facts.map((f) => (
              <span key={f.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0, fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>
                {f.key === 'steps' ? <StepsIcon size={16} color="var(--text3)" /> : <Glyph name={FACT_ICON[f.key]} size={16} color="var(--text3)" />}
                <span className="own-line">{f.text}</span>
              </span>
            ))}
          </div>
        )}

        <div style={line} />
        <label htmlFor="journal-good" style={label}>{t('What went well?')}</label>
        <Writing id="journal-good" start={entry.good} placeholder={t('Something small counts.')} max={REFLECTION_MAX} rows={3} onText={(v) => change({ good: v })} />

        <div style={line} />
        <label htmlFor="journal-body" style={label}>{isToday ? t('What would make tomorrow better?') : t('What would make the next day better?')}</label>
        <Writing id="journal-body" start={entry.body} placeholder={isToday ? t('One thing to change. You’ll see it on Today in the morning.') : t('One thing to change.')} max={REFLECTION_MAX} rows={4} onText={(v) => change({ body: v })} />

        <div style={{ ...line, marginTop: 32, marginBottom: 16 }} />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-foot)', color: 'var(--text3)', lineHeight: 1.45 }}>
          <Glyph name="lock" size={16} color="var(--text3)" />
          <span>{t('Only you see this. Every word is saved as you type.')}</span>
        </div>
        {written && (
          <Pressable onClick={() => void remove()} className="press96 hit" style={{ minHeight: 44, marginTop: 8, display: 'inline-flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer' }}>
            {t('Delete this day’s journal')}
          </Pressable>
        )}
      </div>
    </div>
  );
}
