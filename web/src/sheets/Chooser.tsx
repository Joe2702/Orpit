import React from 'react';
import { useStore } from '../store';
import { IconWorkout, IconSleep, IconExpense, IconHabit } from '../icons';
import { enabled } from '../lib/modules';
import { Glyph } from '../lib/appIcons';
import { dayKey } from '../lib/format';
import { chooserOrder } from '../lib/plus';
import { t } from '../i18n';
import { Pressable } from '../ui';

export function Chooser() {
  const { open, go, state, sheetData } = useStore();
  // Money opens the transaction composer as a sheet: the same one the full
  // Add transaction screen shows (TxnComposer), so it looks the same from
  // here, and saving drops you back where you were.
  const allItems = [
    { mod: 'workouts', label: t('Workout'), desc: t('A run, a lift, a match'), icon: <IconWorkout c="var(--area-workouts)" size={22} />, sheet: null },
    { mod: 'sleep', label: t('Sleep'), desc: t('Bedtime and wake-up'), icon: <IconSleep c="var(--area-sleep)" size={22} />, sheet: 'sleep' as const },
    { mod: 'finances', label: t('Money'), desc: t('Spent or earned'), icon: <IconExpense c="var(--area-money)" size={22} />, sheet: 'expense' as const },
    {
      mod: 'todos',
      label: t('To-do'),
      desc: t('A task in one of your lists'),
      sheet: 'todo' as const,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'var(--area-todo)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
          <rect x="4" y="4" width="16" height="16" rx="4.5" />
          <path d="M8.5 12.2l2.4 2.4 4.6-5" />
        </svg>
      ),
    },
    { mod: 'habits', label: t('Habit'), desc: t('Something to do regularly'), icon: <IconHabit c="var(--area-habits)" size={22} />, sheet: 'habit' as const },
    {
      mod: 'counters',
      label: t('Counter'),
      desc: t('Reps, pages, glasses of water'),
      sheet: 'countpick' as const,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" style={{ fill: 'none', stroke: 'var(--area-counters)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
          <path d="M8 4l-1.2 16M15.2 4L14 20M5 9h14M4 15h14" />
        </svg>
      ),
    },
    // The journal belongs to no module: it's always there.
    { mod: 'journal', label: t('Journal'), desc: t('How the day went, in a few lines'), icon: <Glyph name="sprout" size={22} color="var(--indigo)" />, sheet: null },
  ];
  // Only offer what the user chose to track. Keyed by module, not by label:
  // the labels are translated, and matching English ones hid everything in Arabic.
  // On Today, habits and to-dos come first (lib/plus).
  const items = chooserOrder(allItems.filter((it) => it.mod === 'journal' || enabled(state!, it.mod)), sheetData?.first);
  return (
    <div style={{ padding: '8px 20px 32px' }}>
      <div className="display" style={{ fontSize: 'var(--t-title1)', lineHeight: 1.1, color: 'var(--text)', margin: '8px 2px 16px' }}>{t('Log something')}</div>
      {/* A list rather than a grid of tinted tiles: five rows are quicker to
          scan, and the choice is the label, not the colour. Each glyph wears
          its area's colour, the one its charts use. No chevrons: a row logs
          here, it doesn't go somewhere (audit IA-06). */}
      <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', overflow: 'hidden' }}>
        {items.map((it, i) => (
          <Pressable block
            key={it.label}
            onClick={() => (it.sheet ? open(it.sheet) : it.mod === 'journal' ? go('reflect', { day: dayKey() }) : go('wlog'))}
            className="pressRow"
            style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 16px', borderBottom: i === items.length - 1 ? 'none' : '1px solid var(--hairline)', cursor: 'pointer' }}
          >
            <span style={{ width: 26, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{it.icon}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{it.label}</div>
              <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{it.desc}</div>
            </div>
          </Pressable>
        ))}
      </div>
    </div>
  );
}
