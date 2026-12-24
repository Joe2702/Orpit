import React from 'react';
import { Pressable } from './Pressable';
import { MOODS, moodOf } from './lib/journal';
import { t } from './i18n';

// How a day felt, as a face: drawn, so it wears the app's own colours in every
// theme. The mouth says it as much as the colour does.

const EYES: Record<number, React.ReactNode> = {
  1: (
    <>
      <path d="M11 15.5l4.5-2.5M29 15.5L24.5 13" />
      <path d="M14.5 19h.01M25.5 19h.01" style={{ strokeWidth: 3.4 }} />
    </>
  ),
  5: <path d="M12 17.5c.8-2 3.6-2 4.4 0M23.6 17.5c.8-2 3.6-2 4.4 0" />,
};
const MOUTH: Record<number, string> = {
  1: 'M13.5 29c2-4.2 11-4.2 13 0',
  2: 'M14.5 27.5c2-2.2 9-2.2 11 0',
  3: 'M14.5 26h11',
  4: 'M13.5 24.5c2.2 3.6 10.8 3.6 13 0',
  5: 'M12.5 23.5h15c-.6 4.6-3.8 7-7.5 7s-6.9-2.4-7.5-7z',
};

/** The website paints the same names its own way. */
type Paint = (color: string) => string;
const own: Paint = (c) => `var(--${c})`;

/** A day's face. `on` fills it with its colour; off, it's a quiet outline of one. No mood is a plain ring. */
export function MoodFace({ mood, size = 40, on = true, paint = own }: { mood: number | null | undefined; size?: number; on?: boolean; paint?: Paint }) {
  const m = moodOf(mood);
  const col = m ? paint(m.color) : 'var(--text3, var(--text-3))';
  const line = on ? 'var(--on-accent, #1b1b22)' : col;
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden style={{ display: 'block', flex: 'none', fill: 'none', stroke: line, strokeWidth: 2.3, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
      <circle cx="20" cy="20" r="18" style={{ stroke: 'none', fill: !m ? 'color-mix(in srgb,var(--text) 8%,var(--surface, var(--panel)))' : on ? col : `color-mix(in srgb,${col} 18%,var(--surface, var(--panel)))`, transition: 'fill .25s' }} />
      {m ? (
        <>
          {EYES[m.mood] ?? <path d="M14.5 17.5h.01M25.5 17.5h.01" style={{ strokeWidth: 3.4 }} />}
          <path d={MOUTH[m.mood]} style={m.mood === 5 ? { fill: line } : undefined} />
        </>
      ) : (
        <path d="M14 20h12" style={{ stroke: 'var(--text3, var(--text-3))' }} />
      )}
    </svg>
  );
}

/** The five faces, one to pick. Tapping the one picked takes it back. */
export function MoodPicker({ value, onPick, label }: { value: number | null; onPick: (mood: number | null) => void; label: string }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 4 }}>
      {MOODS.map((m) => {
        const on = value === m.mood;
        return (
          <Pressable
            key={m.mood}
            aria-pressed={on}
            aria-label={t(m.name)}
            onClick={() => onPick(on ? null : m.mood)}
            className="press92"
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '8px 0', cursor: 'pointer' }}
          >
            <span style={{ transform: on ? 'scale(1.16)' : 'none', opacity: value != null && !on ? 0.55 : 1, transition: 'transform .35s cubic-bezier(.34,1.56,.64,1), opacity .25s' }}>
              <MoodFace mood={m.mood} size={44} on={on} />
            </span>
            <span style={{ fontSize: 'var(--t-cap)', fontWeight: on ? 600 : 500, color: on ? 'var(--text)' : 'var(--text2)', whiteSpace: 'nowrap' }}>{t(m.name)}</span>
          </Pressable>
        );
      })}
    </div>
  );
}
