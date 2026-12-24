import React, { type CSSProperties } from 'react';
import { useStore } from '../../store';
import { BackButton, Pressable } from '../../ui';
import { SwipeRow } from '../../SwipeRow';
import { Hold } from '../../HoldMenu';
import { useItemMenus } from '../../lib/itemMenus';
import { UnsyncedDot } from '../../UnsyncedDot';
import { useEntryActions } from '../../lib/entryActions';
import { minutes, relLabel } from '../../lib/format';
import { distText, volume, volumeText, workoutMetres, workSets, blocksOf } from '../../lib/gym';
import type { Fit } from '../../lib/gymStore';
import type { Workout } from '../../types';
import { t, tData, tn } from '../../i18n';

// The pieces the Workouts pages share, in the app's own card, list and button
// styles, so a page here looks like a page in Money.

export const CARD: CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' };
export const INPUT: CSSProperties = { width: '100%', minWidth: 0, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--surface)', padding: '0 16px', fontSize: 'var(--t-body)', color: 'var(--text)', outline: 'none', fontFamily: 'inherit' };
export const LINE: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };

export const Page = ({ children, style }: { children: React.ReactNode; style?: CSSProperties }) => <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease', ...style }}>{children}</div>;

/** Back, the title, and what this page adds. `onBack` for a form that may have to ask first. */
export function Head({ title, sub, action, onBack }: { title: string; sub?: string; action?: React.ReactNode; onBack?: () => void }) {
  const { back } = useStore();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
      <BackButton onClick={onBack ?? back} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)', overflowWrap: 'anywhere' }}>{title}</div>
        {sub && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4 }}>{sub}</div>}
      </div>
      {action}
    </div>
  );
}

export function RoundButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Pressable onClick={onClick} className="press92 hit" aria-label={label} style={{ width: 38, height: 38, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flex: 'none', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', color: 'var(--text)' }}>
      {children}
    </Pressable>
  );
}
export const Plus = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', flex: 'none' }}><path d="M10 4v12M4 10h12" /></svg>
);
export const Dots = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ fill: 'currentColor', flex: 'none' }}><circle cx="4.5" cy="10" r="1.7" /><circle cx="10" cy="10" r="1.7" /><circle cx="15.5" cy="10" r="1.7" /></svg>
);
export const Chevron = () => (
  <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text3)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path className="flip-rtl" d="M7 4l5 5-5 5" /></svg>
);
export const Check = ({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: color, strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}><path d="M4 9.5l3.3 3.3L14 6" /></svg>
);
export const Trophy = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'var(--warning)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}><path d="M6 3h8v5a4 4 0 0 1-8 0V3ZM6 5H3.5c0 2.6 1 4 2.8 4.2M14 5h2.5c0 2.6-1 4-2.8 4.2M10 12v3M7 17h6" /></svg>
);

/** The page's main action filled, any other outlined. */
export function Button({ label, onClick, kind = 'solid', icon, style, disabled }: { label: string; onClick: () => void; kind?: 'solid' | 'plain' | 'danger'; icon?: React.ReactNode; style?: CSSProperties; disabled?: boolean }) {
  const look: CSSProperties =
    kind === 'solid'
      ? { background: disabled ? 'color-mix(in srgb, var(--indigo) 40%, var(--surface))' : 'var(--indigo)', color: 'var(--on-accent)' }
      : { background: 'var(--surface)', border: '1px solid var(--border)', color: kind === 'danger' ? 'var(--danger)' : 'var(--text)' };
  return (
    <Pressable block onClick={disabled ? undefined : onClick} aria-disabled={disabled} className="press99" style={{ minHeight: 48, padding: '8px 16px', borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, textAlign: 'center', cursor: disabled ? 'default' : 'pointer', ...look, ...style }}>
      {icon}
      {label}
    </Pressable>
  );
}

/** A row that opens something: an icon, what it is, and a figure at the end. */
export function Row({ icon, label, sub, value, onClick, last, trailing, chevron = true }: { icon?: React.ReactNode; label: React.ReactNode; sub?: React.ReactNode; value?: React.ReactNode; onClick?: () => void; last?: boolean; trailing?: React.ReactNode; chevron?: boolean }) {
  const inner = (
    <>
      {icon}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span dir="auto" className="own-line" style={{ display: 'block', fontSize: 'var(--t-body)', color: 'var(--text)' }}>{label}</span>
        {sub && <span style={{ display: 'block', fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, ...LINE }}>{sub}</span>}
      </span>
      {value != null && <span style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', maxWidth: '50%', ...LINE }}>{value}</span>}
      {trailing}
      {onClick && chevron && <Chevron />}
    </>
  );
  const style: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, minHeight: 48, padding: '12px 16px', borderBottom: last ? 'none' : '1px solid var(--hairline)', background: 'var(--surface)' };
  return onClick ? <Pressable block onClick={onClick} className="pressRow" style={{ ...style, cursor: 'pointer' }}>{inner}</Pressable> : <div style={style}>{inner}</div>;
}
export const LineIcon = ({ d, color = 'var(--text2)' }: { d: string; color?: string }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ flex: 'none', fill: 'none', stroke: color, strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d={d} /></svg>
);

export const FieldLabel = ({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) => (
  <label htmlFor={htmlFor} style={{ display: 'block', fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{children}</label>
);

/** Nothing here yet: what this page is for and the one thing to do about it. */
export function Nothing({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div style={{ ...CARD, padding: '32px 20px', textAlign: 'center' }}>
      <div style={{ fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)' }}>{title}</div>
      {body && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 8, lineHeight: 1.5 }}>{body}</div>}
      {children && <div style={{ marginTop: 20 }}>{children}</div>}
    </div>
  );
}

// ---- Exercises ------------------------------------------------------------------

const EQUIP: Record<string, React.ReactNode> = {
  barbell: <path d="M2 10h16M5 5.5v9M15 5.5v9M7.6 7.4v5.2M12.4 7.4v5.2" />,
  dumbbell: <path d="M3.6 8v4M6.2 5.8v8.4M6.2 10h7.6M13.8 5.8v8.4M16.4 8v4" />,
  machine: <path d="M4 3v14M16 3v14M4 5h12M10 5v4M7 9h6v5H7zM7 11.5h6" />,
  cable: <path d="M4 17V3h9v6M10.5 9h5l-1 3h-3zM4 17h5" />,
  bodyweight: <path d="M10 6.2a1.7 1.7 0 1 0 0-3.4 1.7 1.7 0 0 0 0 3.4ZM5 9.2l5-.9 5 .9M10 8.3v4.4M10 12.7l-2.6 4.5M10 12.7l2.6 4.5" />,
  kettlebell: <path d="M7.4 8.4 7 5.6a3 3 0 0 1 6 0l-.4 2.8M10 17a4.6 4.6 0 1 0 0-9.2 4.6 4.6 0 0 0 0 9.2Z" />,
  band: <path d="M3.5 14.5C4 5 16 5 16.5 14.5M2.5 14.5h2.6M14.9 14.5h2.6" />,
  cardio: <path d="M2.5 10.5h3l2-5 3.4 9.5 2.2-4.5h4.4" />,
};
/** An exercise's mark: what it's done with, or a pulse for cardio. */
export function ExerciseMark({ equip, kind, on, size = 38 }: { equip?: string; kind?: string; on?: boolean; size?: number }) {
  return (
    <span aria-hidden style={{ width: size, height: size, flex: 'none', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: on ? 'var(--indigo)' : 'color-mix(in srgb, var(--area-workouts) 12%, var(--surface))', color: on ? 'var(--on-accent)' : 'var(--area-workouts)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {on ? <Check size={20} /> : <svg width="20" height="20" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' }}>{EQUIP[kind === 'cardio' ? 'cardio' : equip || ''] ?? EQUIP.dumbbell}</svg>}
    </span>
  );
}

// ---- A workout in a list ------------------------------------------------------------

/** What a workout amounted to, in a line: "5 exercises · 18 sets · 6,240 kg", or its distance, or its effort. */
export function workoutLine(w: Workout, f: Pick<Fit, 'unit' | 'dist'>, custom?: Parameters<typeof blocksOf>[1]): string {
  const parts: string[] = [];
  if (w.sets?.length) {
    parts.push(tn(blocksOf(w.sets, custom).length, '{n} exercise', '{n} exercises'), tn(workSets(w.sets), '{n} set', '{n} sets'));
    const v = volume(w.sets);
    if (v > 0) parts.push(volumeText(v, f.unit));
  } else if (w.intensity) parts.push(t('{level} intensity', { level: tData(w.intensity) }));
  const m = workoutMetres(w);
  if (m) parts.unshift(distText(m, f.dist));
  if (w.kcal) parts.push(t('{n} kcal', { n: w.kcal }));
  return parts.slice(0, 3).join(' · ');
}

export function WorkoutRow({ w, f, last, custom }: { w: Workout; f: Pick<Fit, 'unit' | 'dist'>; last?: boolean; custom?: Parameters<typeof blocksOf>[1] }) {
  const { state, go } = useStore();
  const { remove } = useEntryActions();
  const c = state!.wCats.find((x) => x.id === w.catId);
  const menus = useItemMenus();
  const line = workoutLine(w, f, custom);
  return (
    <SwipeRow onEdit={() => go('wlog', { edit: w.id })} onDelete={() => remove('workout', w)} style={{ borderRadius: 0 }}>
      <Hold items={() => menus.workout(w)}>
      <Pressable block onClick={() => go('wsession', { id: w.id, ts: w.ts })} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: last ? 'none' : '1px solid var(--hairline)', background: 'var(--surface)', cursor: 'pointer' }}>
        <span style={{ width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', flex: 'none', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ width: 13, height: 13, borderRadius: 4, background: `var(--${c?.color || 'coral'})` }} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', color: 'var(--text)' }}>{tData(w.name)}</span>
            {w.source && <span style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)', border: '1px solid var(--border)', borderRadius: 'var(--r-pill)', padding: '1px 8px', flex: 'none' }}>{w.source}</span>}
            <UnsyncedDot id={w.id} />
          </div>
          {line && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 2, ...LINE }}>{line}</div>}
        </div>
        <div style={{ textAlign: 'end', flex: 'none' }}>
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{w.dur ? minutes(w.dur) : '—'}</div>
          <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 2 }}>{relLabel(w.ts)}</div>
        </div>
      </Pressable>
      </Hold>
    </SwipeRow>
  );
}

export { useNow } from './clock';
