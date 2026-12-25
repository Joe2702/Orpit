import React from 'react';
import { Pressable } from './Pressable';
import { MoodFace } from './MoodFace';
import { FEELS, feelName, type Feel } from './lib/nights';
import { t } from './i18n';

/** The journal's faces, for a night: which of the five each one is. */
export const FEEL_MOOD: Record<Feel, number> = { bad: 2, ok: 3, good: 5 };

/** How a night felt, in one tap or not at all. Tapping the one picked takes it back. */
export function FeelPicker({ value, onPick, size = 40, label }: { value: Feel | null; onPick: (feel: Feel | null) => void; size?: number; label?: string }) {
  return (
    <div role="group" aria-label={label ?? t('How did it feel?')} style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
      {FEELS.map((f) => {
        const on = value === f;
        return (
          <Pressable
            key={f}
            aria-pressed={on}
            aria-label={feelName(f)}
            onClick={() => onPick(on ? null : f)}
            className="press92"
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: '4px 0', minHeight: 44, cursor: 'pointer' }}
          >
            <span style={{ transform: on ? 'scale(1.12)' : 'none', opacity: value && !on ? 0.55 : 1, transition: 'transform .35s cubic-bezier(.34,1.56,.64,1), opacity .25s' }}>
              <MoodFace mood={FEEL_MOOD[f]} size={size} on={on} />
            </span>
            <span style={{ fontSize: 'var(--t-cap)', fontWeight: on ? 600 : 500, color: on ? 'var(--text)' : 'var(--text2)' }}>{feelName(f)}</span>
          </Pressable>
        );
      })}
    </div>
  );
}
