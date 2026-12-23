import React from 'react';
import { useStore } from '../store';
import { Pressable } from '../ui';

export interface MenuItem {
  label: string;
  sub?: string;
  /** Ticked: the one in force. */
  on?: boolean;
  danger?: boolean;
  onPick: () => void;
  /** Keep the menu open, for one that's changed in steps. */
  stay?: boolean;
}

/** A short list of things to do with what was tapped: open('wmenu', { title, items }). */
export function GymMenu() {
  const { sheetData, closeSheet, haptic } = useStore();
  const { title, sub, items, body } = (sheetData || {}) as { title?: string; sub?: string; items?: MenuItem[]; body?: React.ReactNode };
  return (
    <div style={{ padding: '4px 20px 28px' }}>
      {title && <div dir="auto" style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 4px', overflowWrap: 'anywhere' }}>{title}</div>}
      {sub && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5 }}>{sub}</div>}
      {body}
      {!!items?.length && (
        <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', overflow: 'hidden', marginTop: 16 }}>
          {items.map((it, i) => (
            <Pressable
              block
              key={it.label}
              aria-pressed={it.on}
              onClick={() => {
                haptic(8);
                if (!it.stay) closeSheet();
                it.onPick();
              }}
              className="pressRow"
              style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, padding: '12px 16px', borderBottom: i === items.length - 1 ? 'none' : '1px solid var(--hairline)', cursor: 'pointer' }}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--t-body)', color: it.danger ? 'var(--danger)' : 'var(--text)' }}>{it.label}</span>
                {it.sub && <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.4 }}>{it.sub}</span>}
              </span>
              {it.on && <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}><path d="M4 9.5l3.3 3.3L14 6" /></svg>}
            </Pressable>
          ))}
        </div>
      )}
    </div>
  );
}
