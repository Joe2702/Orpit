import React, { useId } from 'react';
import { Pressable } from './ui';
import type { Question } from './lib/nativeSheet';

/** A box's button: a capsule, grey unless it's the answer to press. What can't
    be undone is written in red on the same grey, as the phone's own box does. */
export function boxButton(kind: 'plain' | 'main' | 'danger'): React.CSSProperties {
  return {
    // Side by side while both labels fit on a line, one above the other when not.
    flex: '1 1 0',
    minWidth: 'fit-content',
    minHeight: 48,
    padding: '8px 16px',
    borderRadius: 'var(--r-pill)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    fontSize: 'var(--t-body)',
    fontWeight: 600,
    cursor: 'pointer',
    background: kind === 'main' ? 'var(--indigo)' : 'color-mix(in srgb, var(--text) 9%, transparent)',
    // The red leans on the ink, or it falls short of 4.5:1 on the grey.
    color: kind === 'main' ? 'var(--on-accent)' : kind === 'danger' ? 'color-mix(in srgb, var(--danger) 76%, var(--text))' : 'var(--text)',
  };
}

/** The dimmed page and the glass box on it, laid out like the phone's own. */
export function GlassBox({ z, label, onOutside, children }: { z: number; label: { 'aria-label': string } | { 'aria-labelledby': string }; onOutside: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: z, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 28 }}>
      <div onClick={onOutside} style={{ position: 'absolute', inset: 0, background: 'var(--panel-dim)', animation: 'fadeIn .2s ease' }} />
      <div role="dialog" aria-modal="true" {...label} className="glass-strong glass-panel" data-lens="dialog" style={{ position: 'relative', borderRadius: 'calc(var(--r-sheet) * var(--sq))', padding: '24px 16px 16px', width: '100%', maxWidth: 320, animation: 'fadeUp .25s ease' }}>
        {children}
      </div>
    </div>
  );
}

/**
 * A yes or no, where the phone doesn't ask it itself (lib/nativeSheet): on
 * Android, on the web and on iPhones before iOS 26.
 */
export function QuestionBox({ title, message, yes, no, danger, answer, z = 99 }: Question & { answer: (yes: boolean) => void; z?: number }) {
  const id = useId();
  return (
    <GlassBox z={z} label={{ 'aria-labelledby': id }} onOutside={() => answer(false)}>
      <div style={{ padding: '0 8px' }}>
        <div id={id} style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)', letterSpacing: '-.01em', lineHeight: 1.35 }}>{title}</div>
        {message && (
          <div dir="auto" style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.5, whiteSpace: 'pre-line', overflowWrap: 'anywhere', maxHeight: '50vh', overflowY: 'auto', overflowX: 'hidden' }}>{message}</div>
        )}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap-reverse', gap: 8, marginTop: 24 }}>
        <Pressable onClick={() => answer(false)} className="press" style={boxButton('plain')}>
          {no}
        </Pressable>
        <Pressable onClick={() => answer(true)} className="press" style={boxButton(danger ? 'danger' : 'main')}>
          {yes}
        </Pressable>
      </div>
    </GlassBox>
  );
}
