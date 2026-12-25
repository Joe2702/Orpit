import React, { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { Pressable } from './Pressable';
import { useStore } from './store';
import type { Range } from './types';
import { t, tk } from './i18n';
import { STAT_STEPS, fitStep, rampVar, sharedStep } from './lib/typeRamp';
import { rovingNext } from './lib/a11y';

export const S = (s: CSSProperties) => s; // identity helper for readability

export { Pressable };

/** The selected segment's look, shared by every segmented control. */
export const segThumb = (on: boolean): CSSProperties =>
  on ? { background: 'var(--seg-thumb)', color: 'var(--text)', boxShadow: 'var(--seg-thumb-shadow)' } : { color: 'var(--text2)' };

/**
 * A segmented control: one of a few options, as a radio group. Arrow keys
 * move the choice (mirrored right to left), and only the chosen segment is in
 * the tab order, as with native radio buttons. Segments are 36px on a 4px
 * track, 46px in all, and each one's touch area is at least 44px tall.
 */
export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
  style,
  optionStyle,
  keepDigits,
}: {
  options: { value: T; label: React.ReactNode; aria?: string }[];
  value: T | null;
  onChange: (v: T) => void;
  /** What the choice is, for screen readers: "Text size". */
  label: string;
  style?: CSSProperties;
  optionStyle?: CSSProperties;
  /** Don't turn the labels' digits Arabic-Indic (i18n). */
  keepDigits?: boolean;
}) {
  const at = options.findIndex((o) => o.value === value);
  const focusable = at < 0 ? 0 : at;
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const next = rovingNext(e.key, focusable, options.length, getComputedStyle(e.currentTarget).direction === 'rtl');
    if (next == null) return;
    e.preventDefault();
    onChange(options[next].value);
    (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      data-digits={keepDigits ? 'keep' : undefined}
      // Segments share the width equally but never shrink below their label
      // (min-width: auto); at the largest text sizes a row that no longer
      // fits wraps onto a second line instead of clipping or spilling.
      style={{ display: 'flex', flexWrap: 'wrap', gap: 2, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: 4, ...style }}
    >
      {options.map((o, i) => {
        const on = i === at;
        return (
          <Pressable
            key={String(o.value)}
            role="radio"
            aria-checked={on}
            aria-label={o.aria}
            tabIndex={i === focusable ? 0 : -1}
            onClick={() => !on && onChange(o.value)}
            className="hit"
            style={{
              flex: 1,
              minHeight: 36,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              // One line box for every script (audit TRU-12). At the inherited
              // "normal" height, Noto Sans Arabic's tall ascent and deep
              // descent made a box of its own, so "العربية" sat off the line
              // "English" was on; at 1 both share the segment's centre.
              lineHeight: 1,
              // ...which only works on one line: a label that wrapped would
              // overlap itself, so a long one widens its segment and the row
              // wraps instead (above).
              whiteSpace: 'nowrap',
              borderRadius: 'calc(var(--r-sm) * var(--sq))',
              fontSize: 'var(--t-foot)',
              fontWeight: 600,
              transition: 'background .2s, color .2s',
              ...segThumb(on),
              ...optionStyle,
            }}
          >
            {o.label}
          </Pressable>
        );
      })}
    </div>
  );
}

export function chip(active: boolean, col: string): CSSProperties {
  return {
    // 44px tall, the smallest target a thumb hits reliably; the label sits
    // in the middle however the row stretches it.
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    padding: '8px 16px',
    borderRadius: 'calc(var(--r-sm) * var(--sq))',
    fontSize: 'var(--t-sub)',
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all .15s',
    // One line, until the label is wider than the screen: then a second
    // line, never a button that runs off the edge.
    maxWidth: '100%',
    overflowWrap: 'break-word',
    textAlign: 'center',
    border: `1.5px solid ${active ? col : 'var(--border)'}`,
    background: active ? `color-mix(in srgb,${col} 12%,transparent)` : 'var(--surface)',
    color: active ? col : 'var(--text2)',
  };
}

export function toggleTrack(on: boolean): CSSProperties {
  return {
    width: 48,
    height: 28,
    borderRadius: 'var(--r-pill)',
    flex: 'none',
    cursor: 'pointer',
    transition: 'all .2s',
    position: 'relative',
    background: on ? 'var(--indigo)' : 'var(--border)',
  };
}
export function toggleKnob(on: boolean): CSSProperties {
  return {
    position: 'absolute',
    top: 3,
    width: 22,
    height: 22,
    borderRadius: '50%',
    background: '#fff',
    transition: 'all .25s cubic-bezier(.34,1.56,.64,1)',
    boxShadow: '0 1px 3px rgba(0,0,0,.3)',
    insetInlineStart: on ? 23 : 3,
  };
}

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <Pressable aria-label={t('Back')}
      onClick={onClick}
      className="hit"
      style={{
        width: 38,
        height: 38,
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        flex: 'none',
        background: 'var(--surface)',
        border: '1px solid var(--border)',
      }}
    >
      <svg
        width="20"
        height="20"
        style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}
      >
        <path className="flip-rtl" d="M12 5l-5 5 5 5" />
      </svg>
    </Pressable>
  );
}

/**
 * The Edit / Done capsule in a tab's header (Today, Trends): 44 points tall,
 * the accent fill while editing. One style so the two tabs match.
 */
export function editBtn(editing: boolean): CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    height: 44,
    padding: '0 16px',
    borderRadius: 'var(--r-pill)',
    border: '1px solid var(--border)',
    fontSize: 'var(--t-sub)',
    fontWeight: 600,
    cursor: 'pointer',
    flex: 'none',
    ...(editing ? { background: 'var(--indigo)', borderColor: 'var(--indigo)', color: 'var(--on-accent)' } : { background: 'var(--surface)', color: 'var(--indigo)' }),
  };
}

export function SectionLabel({
  children,
  style,
  action,
}: {
  children: React.ReactNode;
  style?: CSSProperties;
  /** Optional trailing link, e.g. "See all". */
  action?: { label: string; onClick: () => void };
}) {
  // Sentence case, in the text colour. Small spaced-out capitals over every
  // group is the most recognisable mark of a component-library screen.
  return (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, margin: '8px 2px 8px', ...style }}>
      <div style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 600, letterSpacing: '-.01em', color: 'var(--text)' }}>{children}</div>
      {action && (
        <Pressable inline onClick={action.onClick} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer', flex: 'none' }}>
          {action.label}
        </Pressable>
      )}
    </div>
  );
}

export function DetailHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const { go, back } = useStore();
  return (
    <div style={{ marginBottom: 16 }}>
      <BackButton onClick={back} />
      <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)', marginTop: 16 }}>
        {title}
      </div>
      {subtitle && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 4 }}>{subtitle}</div>}
    </div>
  );
}

const Chevron = ({ dir }: { dir: 'l' | 'r' }) => (
  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
    <path className="flip-rtl" d={dir === 'l' ? 'M12 5l-5 5 5 5' : 'M8 5l5 5-5 5'} />
  </svg>
);

/**
 * Week / Month / Year / All, and which one: "‹ Oct 18 – 24 ›".
 *
 * The dates are spelled out under the control because the control alone left
 * people guessing — "Year" used to mean the last twelve months, and nothing on
 * screen said so. Now every chart sits under the exact dates it covers, and the
 * arrows step back through earlier weeks, months and years.
 */
const RANGE_LABEL: Record<Range, string> = { Week: tk('Week'), Month: tk('Month'), Year: tk('Year'), All: tk('All') };

export function RangeSeg({ period }: { period?: { title: string; caption: string; hasPrev: boolean; isCurrent: boolean } }) {
  const { range, setRange, rangeOffset, setRangeOffset, back } = useStore();
  const items: Range[] = ['Week', 'Month', 'Year', 'All'];
  const navBtn = (dir: 'l' | 'r', enabled: boolean, onClick: () => void, label: string) => (
    <Pressable
      onClick={enabled ? onClick : undefined}
      aria-label={label}
      aria-disabled={!enabled}
      className={enabled ? 'press92 hit' : 'hit'}
      style={{
        width: 40,
        height: 36,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 'calc(var(--r-sm) * var(--sq))',
        color: enabled ? 'var(--text)' : 'var(--text3)',
        opacity: enabled ? 1 : 0.35,
        cursor: enabled ? 'pointer' : 'default',
        flex: 'none',
      }}
    >
      <Chevron dir={dir} />
    </Pressable>
  );
  return (
    <div data-tip="range" style={{ marginBottom: 16 }}>
      <Segmented
        label={t('Range')}
        options={items.map((r) => ({ value: r, label: t(RANGE_LABEL[r]) }))}
        value={range}
        onChange={setRange}
        style={{ background: 'color-mix(in srgb, var(--text) 5%, transparent)', border: 'none', borderRadius: 'calc(var(--r-md) * var(--sq))' }}
        // 40px on screen: this is the control people reach for on every
        // stats screen.
        optionStyle={{ minHeight: 40, borderRadius: 'calc(var(--r-sm) * var(--sq))' }}
      />
      {period && (
        <div style={{ display: 'flex', alignItems: 'center', marginTop: 8 }}>
          {range !== 'All' && navBtn('l', period.hasPrev, () => setRangeOffset(rangeOffset + 1), t('Previous period'))}
          <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }} aria-live="polite">
            <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', letterSpacing: '-.01em' }}>{period.title}</div>
            <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 1 }}>{period.caption}</div>
          </div>
          {range !== 'All' && navBtn('r', !period.isCurrent, () => setRangeOffset(rangeOffset - 1), t('Next period'))}
        </div>
      )}
    </div>
  );
}

/**
 * The one way a tracker screen offers its main action: tinted with the
 * tracker's colour rather than filled with it. Four screens each opening with
 * a full-width slab of saturated colour was loud in a way nothing else on the
 * screen could compete with.
 */
export function TrackerAction({ label, onClick, color = 'indigo' }: { color?: string; label: string; onClick: () => void }) {
  return (
    <Pressable block
      data-tip="log"
      onClick={onClick}
      className="press99"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        height: 50,
        borderRadius: 'calc(var(--r-md) * var(--sq))',
        marginBottom: 16,
        cursor: 'pointer',
        fontSize: 'var(--t-sub)',
        fontWeight: 600,
        // An area's colour is a graphic's: as text it's taken toward the text colour.
        color: color === 'indigo' ? 'var(--indigo)' : `color-mix(in srgb, var(--${color}) 80%, var(--text))`,
        background: `color-mix(in srgb, var(--${color}) 11%, var(--surface))`,
        border: `1px solid color-mix(in srgb, var(--${color}) 18%, transparent)`,
      }}
    >
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2.3, strokeLinecap: 'round' }}>
        <path d="M10 4v12M4 10h12" />
      </svg>
      {label}
    </Pressable>
  );
}

/** A figure with its label underneath, for rows of headline numbers. */
export function Stat({
  value,
  label,
  color = 'var(--text)',
  size = 'md',
  align = 'left',
}: {
  value: React.ReactNode;
  label: string;
  color?: string;
  size?: 'lg' | 'md' | 'sm';
  align?: 'left' | 'center';
}) {
  // Long figures step down the ramp to fit their column instead of ending in
  // "…": measured at the largest step, then set to the largest that fits
  // (lib/typeRamp). Set on the element rather than through React, so a
  // re-render doesn't undo it; re-measured when the column or the text size
  // changes. Past the smallest step the figure shrinks to its column: a bold
  // digit is about 0.6em wide, so `chars` fit at 100cqi / (0.6 × chars).
  const steps = STAT_STEPS[size];
  const box = useRef<HTMLDivElement>(null);
  const fig = useRef<HTMLSpanElement>(null);
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const chars = text.length;
  useLayoutEffect(() => {
    const b = box.current;
    const f = fig.current;
    if (!b || !f) return;
    const fit = () => {
      b.style.fontSize = rampVar(steps[0]);
      const i = fitStep(steps, 0, f.offsetWidth, b.clientWidth);
      b.dataset.step = String(i);
      b.dataset.chars = String(chars);
      // Figures in one StatRow share the smallest step any of them needs, so
      // a row never mixes 20 and 17 side by side. Past the last step they
      // shrink together, sized for the longest figure (the columns are equal).
      const row = b.closest('[data-stat-cell]')?.parentElement;
      const peers = row ? [...row.querySelectorAll<HTMLElement>(`[data-step][data-size="${size}"]`)] : [b];
      const k = sharedStep(peers.map((p) => Number(p.dataset.step)));
      const last = rampVar(steps[steps.length - 1]);
      const longest = Math.max(...peers.filter((p) => Number(p.dataset.step) >= steps.length).map((p) => Number(p.dataset.chars)), 0);
      const shared = k < steps.length ? rampVar(steps[k]) : longest > 4 ? `min(${last}, ${(100 / (0.6 * longest)).toFixed(1)}cqi)` : last;
      for (const p of peers) {
        p.style.fontSize = shared;
        // Past the smallest step the figure is clipped by its box, and an
        // ellipsis only applies to an inline run, not an inline-block.
        (p.firstElementChild as HTMLElement | null)?.style.setProperty('display', k < steps.length ? 'inline-block' : 'inline');
      }
    };
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    // Its own window's: it may be in the phone's sheet (lib/nativeSheet).
    const ro = new ((b.ownerDocument.defaultView as typeof globalThis | null)?.ResizeObserver ?? ResizeObserver)(fit);
    ro.observe(b);
    ro.observe(f);
    return () => ro.disconnect();
  }, [steps, chars, text, size]);
  return (
    <div style={{ flex: 1, minWidth: 0, textAlign: align, containerType: 'inline-size' }}>
      <div
        ref={box}
        data-size={size}
        style={{
          fontWeight: 700,
          letterSpacing: '-.03em',
          color,
          lineHeight: 1.1,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        <span ref={fig} style={{ display: 'inline-block' }}>
          {value}
        </span>
      </div>
      {/* Labels wrap rather than truncate: at the largest text size a
          three-column row has about 60px per label. */}
      <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.25, overflowWrap: 'break-word' }}>{label}</div>
    </div>
  );
}

/** Headline figures side by side on one card, separated by hairlines. */
export function StatRow({ children, style, tip }: { children: React.ReactNode; style?: CSSProperties; tip?: string }) {
  const kids = React.Children.toArray(children).filter(Boolean);
  return (
    <Card tip={tip} style={{ display: 'flex', padding: '16px 4px', marginBottom: 12, ...style }}>
      {kids.map((k, i) => (
        <React.Fragment key={i}>
          {i > 0 && <div style={{ width: 1, alignSelf: 'stretch', background: 'var(--hairline)', margin: '2px 0' }} />}
          <div data-stat-cell style={{ flex: 1, minWidth: 0, padding: '0 12px' }}>{k}</div>
        </React.Fragment>
      ))}
    </Card>
  );
}

/**
 * A grey block standing in for content that's on its way, in the shape of
 * what will replace it (like SwiftUI's .redacted placeholder), so the screen
 * doesn't jump when it arrives. It breathes slowly (.skeleton, theme.css) and
 * holds still under Reduce Motion. Hidden from screen readers: the group it
 * sits in says "Loading…" once.
 */
export function Skeleton({ w = '100%', h = 12, r = 'var(--r-pill)', style }: { w?: number | string; h?: number; r?: string; style?: CSSProperties }) {
  return <div aria-hidden className="skeleton" style={{ width: w, height: h, borderRadius: r, flex: 'none', ...style }} />;
}

/** `tip` is what the page's own tips call it (lib/pageTips). */
export function Card({ children, style, tip }: { children: React.ReactNode; style?: CSSProperties; tip?: string }) {
  return (
    <div
      data-tip={tip}
      style={{
        background: 'var(--surface)',
        // A hairline in the light, none in the dark (--card-line, theme.css).
        border: 'var(--card-line) solid var(--border)',
        borderRadius: 'calc(var(--r-lg) * var(--sq))',
        boxShadow: 'var(--shadow)',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** A card holding one chart: what it shows, the headline figure, then the chart. */
export function ChartCard({
  title,
  value,
  note,
  action,
  children,
  style,
}: {
  title: string;
  value?: React.ReactNode;
  /** Small text beside the value, e.g. "avg 52 min a session". */
  note?: React.ReactNode;
  action?: { label: string; onClick: () => void };
  children: React.ReactNode;
  style?: CSSProperties;
}) {
  return (
    <Card style={{ padding: '16px 16px 16px', marginBottom: 12, ...style }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{title}</div>
        {action && (
          <Pressable inline onClick={action.onClick} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
            {action.label}
          </Pressable>
        )}
      </div>
      {(value != null || note) && (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {value != null && <div style={{ fontSize: 'var(--t-title1)', fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)' }}>{value}</div>}
          {note && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{note}</div>}
        </div>
      )}
      <div style={{ marginTop: 16 }}>{children}</div>
    </Card>
  );
}

export function avatarInitial(name: string): string {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

/** Round profile avatar — shows the uploaded photo if there is one, else the initial. */
export function Avatar({
  name,
  src,
  size = 46,
  onClick,
}: {
  name: string;
  src?: string | null;
  size?: number;
  onClick?: () => void;
}) {
  const style: CSSProperties = {
    width: size,
    height: size,
    borderRadius: '50%',
    background: 'var(--surface2)',
    border: '1px solid var(--border)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text)',
    fontWeight: 600,
    fontSize: size * 0.38,
    flex: 'none',
  };
  const face = src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} /> : avatarInitial(name);
  // Only a button when it does something: it used to announce itself as one
  // everywhere, tappable or not.
  return onClick ? (
    <Pressable onClick={onClick} className="press96 hit" style={style}>
      {face}
    </Pressable>
  ) : (
    <div style={style}>{face}</div>
  );
}

/**
 * A green check and "Connected": the plain sign that a link to another app
 * (Fitbit) worked, so it reads at a glance without the words. The circle is
 * the palette's emerald; the words lean toward the text colour so they stay
 * readable on the tint in light and dark.
 */
export function ConnectedBadge({ label, style }: { label?: string; style?: CSSProperties }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        flex: 'none',
        height: 26,
        padding: '0 12px 0 4px',
        borderRadius: 'var(--r-pill)',
        background: 'color-mix(in srgb, var(--emerald) 14%, transparent)',
        color: 'color-mix(in srgb, var(--emerald) 78%, var(--text))',
        fontSize: 'var(--t-foot)',
        fontWeight: 700,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none' }}>
        <circle cx="9" cy="9" r="9" fill="var(--emerald)" />
        <path d="M5.3 9.3l2.4 2.4 5-5.2" fill="none" stroke="var(--surface)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label ?? t('Connected')}
    </span>
  );
}
