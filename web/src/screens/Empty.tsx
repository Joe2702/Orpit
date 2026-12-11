import React from 'react';
import { OrbitMark } from '../OrbitMark';
import { useStore } from '../store';
import { avatarInitial, BackButton, Pressable } from '../ui';
import { IconWorkout, IconSleep, IconExpense, IconHabit, IconPlus } from '../icons';
import { moneySymbol, todayStr } from '../lib/format';
import { smsEnabled, smsSupported } from '../lib/smsSync';
import { useStartBankTracking } from '../lib/bankTracking';
import { t } from '../i18n';

export function HomeEmpty() {
  const { state, open, back } = useStore();
  const quick = [
    { label: t('Workout'), key: 'area-workouts', icon: <IconWorkout />, sheet: 'workout' as const },
    { label: t('Sleep'), key: 'area-sleep', icon: <IconSleep />, sheet: 'sleep' as const },
    { label: t('Expense'), key: 'area-money', icon: <IconExpense />, sheet: 'expense' as const },
    { label: t('Habit'), key: 'area-habits', icon: <IconHabit />, sheet: 'habit' as const },
  ];
  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .4s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{todayStr()}</div>
          <div style={{ fontSize: 'var(--t-title1)', fontWeight: 700, letterSpacing: '-.025em', marginTop: 4, color: 'var(--text)' }}>{t('Welcome to Orpit')}</div>
        </div>
        <div style={{ width: 46, height: 46, borderRadius: '50%', background: 'var(--indigo)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-accent)', fontWeight: 700, fontSize: 'var(--t-body)' }}>
          {avatarInitial(state!.profile.name)}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '32px 8px 32px', gap: 16 }}>
        <div style={{ width: 104, height: 104, borderRadius: '50%', border: '2px dashed color-mix(in srgb,var(--indigo) 38%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'color-mix(in srgb,var(--indigo) 7%,transparent)' }}>
          <OrbitMark size={50} tone="accent" />
        </div>
        <div>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)' }}>{t('Your day starts here')}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.55, maxWidth: 264 }}>
            {t('Log something or add a habit, and this page fills in as you go.')}
          </div>
        </div>
      </div>
      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 12 }}>{t('Start tracking')}</div>
      <div style={{ display: 'flex', gap: 8 }}>
        {quick.map((it) => (
          <Pressable
            key={it.label}
            onClick={() => open(it.sheet)}
            className="press96"
            style={{ flex: 1, background: `color-mix(in srgb,var(--${it.key}) 11%,var(--surface))`, border: `1px solid color-mix(in srgb,var(--${it.key}) 16%,var(--border))`, borderRadius: 'calc(var(--r-lg) * var(--sq))', padding: '16px 8px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, cursor: 'pointer' }}
          >
            {it.icon}
            <span style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text)' }}>{it.label}</span>
          </Pressable>
        ))}
      </div>
    </div>
  );
}

// The ring and glyph wear the area's colour; the button is a control, so it
// keeps the accent.
function DetailEmpty({
  title,
  colorKey,
  area,
  heading,
  body,
  cta,
  sheet,
  icon,
  root,
  secondary,
}: {
  title: string;
  colorKey: string;
  /** The area's colour token, e.g. area-sleep. */
  area: string;
  heading: string;
  body: string;
  cta: string;
  sheet: 'workout' | 'sleep' | 'expense' | 'habit';
  icon: React.ReactNode;
  /** A tab (Money): a large title and no back arrow. */
  root?: boolean;
  /** A second, quieter way in, under the main button. */
  secondary?: { label: string; onClick: () => void };
}) {
  const { go, open, back } = useStore();
  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
        {!root && <BackButton onClick={back} />}
        <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-large)', lineHeight: root ? 1.05 : 1.1, color: 'var(--text)' }}>{title}</div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', padding: '56px 16px', gap: 16 }}>
        <div style={{ width: 104, height: 104, borderRadius: '50%', border: `2px dashed color-mix(in srgb,var(--${area}) 38%,var(--border))`, display: 'flex', alignItems: 'center', justifyContent: 'center', background: `color-mix(in srgb,var(--${area}) 7%,transparent)` }}>
          {icon}
        </div>
        <div>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 700, color: 'var(--text)' }}>{heading}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.55, maxWidth: 262 }}>{body}</div>
        </div>
        <Pressable
          onClick={() => open(sheet)}
          className="press"
          style={{ background: `var(--${colorKey})`, color: 'var(--on-accent)', height: 52, padding: '0 24px', borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', boxShadow: '0 12px 20px -10px rgba(40,36,28,.22)' }}
        >
          <IconPlus />
          {cta}
        </Pressable>
        {secondary && (
          <Pressable onClick={secondary.onClick} className="press99 hit" style={{ minHeight: 44, padding: '0 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
            {secondary.label}
          </Pressable>
        )}
      </div>
    </div>
  );
}

export const WorkoutsEmpty = () => (
  <DetailEmpty
    title={t('Workouts')}
    colorKey="indigo"
    area="area-workouts"
    heading={t('No workouts yet')}
    body={t('Log your first session and your trends and breakdown will appear here.')}
    cta={t('Log a workout')}
    sheet="workout"
    icon={
      <svg width="42" height="42" style={{ fill: 'none', stroke: 'var(--area-workouts)', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
        <path d="M9 14v14M15 11v20M27 11v20M33 14v14M15 21h12" />
      </svg>
    }
  />
);

export const HabitsEmpty = () => (
  <DetailEmpty
    title={t('Habits')}
    colorKey="indigo"
    area="area-habits"
    heading={t('Build your first habit')}
    body={t('Pick something small and repeatable. Watch your streaks and heatmap grow.')}
    cta={t('Add a habit')}
    sheet="habit"
    icon={
      <svg width="42" height="42" style={{ fill: 'none', stroke: 'var(--area-habits)', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
        <circle cx="21" cy="21" r="16" />
        <path d="M14 21l5 5 9-10" />
      </svg>
    }
  />
);

export const SleepEmpty = () => (
  <DetailEmpty
    title={t('Sleep')}
    colorKey="indigo"
    area="area-sleep"
    heading={t('Track your first night')}
    body={t('Log how you slept to see duration, quality, and consistency over time.')}
    cta={t('Log sleep')}
    sheet="sleep"
    icon={
      <svg width="42" height="42" style={{ fill: 'none', stroke: 'var(--area-sleep)', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
        <path d="M34 22.5A14 14 0 1 1 17.5 6a11 11 0 0 0 16.5 16.5Z" />
      </svg>
    }
  />
);

/**
 * The home currency's own symbol in the ring (E£, ج.م, €), not a dollar sign:
 * most people here count in pounds. On Android, the fastest way to fill Money
 * is offered under the button: reading the bank's payment messages, after the
 * same disclosure as everywhere else (lib/bankTracking).
 */
export function FinancesEmpty() {
  const startTracking = useStartBankTracking();
  const sym = moneySymbol().trim();
  return (
    <DetailEmpty
      title={t('Money')}
      root
      colorKey="indigo"
      area="area-money"
      heading={t('No transactions yet')}
      body={t('Add income or an expense to see your balance, categories, and trends.')}
      cta={t('Add transaction')}
      sheet="expense"
      secondary={smsSupported() && !smsEnabled() ? { label: t('Import from bank messages'), onClick: () => void startTracking() } : undefined}
      icon={
        // Text, so in the text colour (area colours are for graphics); three-
        // letter codes and ج.م a step smaller to sit inside the ring.
        <span aria-hidden dir="auto" style={{ fontSize: sym.length <= 2 ? 'var(--t-title1)' : 'var(--t-title2)', fontWeight: 600, lineHeight: 1, color: 'var(--text)', letterSpacing: '-.02em', whiteSpace: 'nowrap' }}>
          {sym}
        </span>
      }
    />
  );
}
