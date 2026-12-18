import React from 'react';
import { cssVar, fmtClock, hm } from './format';
import type { Bucket } from './period';
import { date, isRTL, t } from '../i18n';
import { useStore } from '../store';
import { selectionEnd } from './haptics';
import { bucketAt, seriesMean, seriesSummary } from './chartMath';
import { addDays, daysBetween, monthShort, startOfDay, startOfWeek } from './period';

let sparkId = 0;

export function smooth(pts: number[][]): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]} ${pts[0][1]}` : '';
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i],
      p1 = pts[i],
      p2 = pts[i + 1],
      p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6,
      c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6,
      c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(
      1
    )} ${p2[1].toFixed(1)}`;
  }
  return d;
}

export function Spark({
  values,
  colorKey,
  w = 132,
  h = 42,
  area = true,
  sw = 2.4,
  dot = true,
  label,
}: {
  values: number[];
  colorKey: string;
  w?: number;
  h?: number;
  area?: boolean;
  sw?: number;
  dot?: boolean;
  /** What the line shows, in a sentence, for a screen reader. */
  label: string;
}) {
  const col = cssVar(colorKey);
  const max = Math.max.apply(null, values),
    min = Math.min.apply(null, values),
    rng = max - min || 1,
    n = values.length;
  const pts = values.map((v, i) => [(i / Math.max(1, n - 1)) * (w - 6) + 3, h - 5 - ((v - min) / rng) * (h - 12)]);
  const d = smooth(pts);
  const id = 'sp' + sparkId++;
  return (
    <svg
      role="img"
      aria-label={label}
      className="mirror-rtl"
      width="100%"
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      {area && (
        <>
          <defs>
            <linearGradient id={id} x1={0} y1={0} x2={0} y2={1}>
              <stop offset="0%" stopColor={col} stopOpacity={0.26} />
              <stop offset="100%" stopColor={col} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path
            d={d + ` L ${pts[n - 1][0].toFixed(1)} ${h} L ${pts[0][0].toFixed(1)} ${h} Z`}
            fill={`url(#${id})`}
            stroke="none"
          />
        </>
      )}
      <path
        d={d}
        fill="none"
        stroke={col}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {dot && <circle cx={pts[n - 1][0]} cy={pts[n - 1][1]} r={3} fill={col} />}
    </svg>
  );
}

export interface Seg {
  value: number;
  color: string;
}

/** `label` says what the ring shows, for a screen reader: "Push 5, Pull 3". */
export function Donut({ segs, size = 148, stroke = 20, label }: { segs: Seg[]; size?: number; stroke?: number; label: string }) {
  const total = segs.reduce((a, s) => a + s.value, 0) || 1;
  const r = (size - stroke) / 2,
    c = size / 2,
    circ = 2 * Math.PI * r;
  let off = 0;
  const gap = circ * 0.014;
  return (
    <svg role="img" aria-label={label} width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block' }}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} opacity={0.55} />
      {segs.map((s, i) => {
        const frac = s.value / total,
          len = Math.max(0.001, frac * circ - gap);
        const el = (
          <circle
            key={i}
            cx={c}
            cy={c}
            r={r}
            fill="none"
            stroke={s.color}
            strokeWidth={stroke}
            strokeDasharray={`${len} ${circ - len}`}
            strokeDashoffset={-off}
            strokeLinecap="round"
            transform={`rotate(-90 ${c} ${c})`}
          />
        );
        off += frac * circ;
        return el;
      })}
    </svg>
  );
}

export function Ring({
  pct,
  colorKey,
  size = 56,
  stroke = 7,
  label,
}: {
  pct: number;
  colorKey: string;
  size?: number;
  stroke?: number;
  /** Read out instead of the bare percentage, when there is more to say. */
  label?: string;
}) {
  const r = (size - stroke) / 2,
    c = size / 2,
    circ = 2 * Math.PI * r,
    len = (circ * pct) / 100;
  return (
    <svg role="img" aria-label={label ?? `${Math.round(pct)}%`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ display: 'block' }}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} opacity={0.6} />
      <circle
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke={cssVar(colorKey)}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${len} ${circ - len}`}
        transform={`rotate(-90 ${c} ${c})`}
      />
    </svg>
  );
}

// Short, healthy and long sleep need three colours that read as three things.
// Long was coral beside short's red — the legend showed two near-identical
// reds for opposite problems.
export function sleepColor(h: number): string {
  // In the healthy range the bar takes Sleep's colour; outside it, quiet grey.
  // Three hues for short, healthy and long sleep was one more rainbow on a
  // screen that only needs to answer "was this a good night?".
  return h >= 7 && h <= 9 ? 'var(--area-sleep)' : 'var(--text3)';
}

// Heatmap rendered from REAL per-day check-in levels (0-4). grid[col][row]:
// a column per week, the last one this week, a row per weekday from Sunday.
// Laid out in HTML, not a fixed-size SVG, so the squares share out the card's
// whole width and the labels are real text: Mon, Wed and Fri down the side and
// each month's name over the week it starts in (audit DAT-12).
/** How strongly each heatmap level (1–4) is drawn; Habits' legend uses the
 *  same steps. The first is 40% so a light day still stands off an empty one. */
export const HEAT_OPS = [0, 0.4, 0.6, 0.8, 1];

export function Heat({
  grid,
  colorKey,
  since,
  now = Date.now(),
  picked,
  onPick,
}: {
  grid: number[][];
  colorKey: string;
  since?: number | null;
  now?: number;
  /** The day tapped, as its start; outlined. */
  picked?: number | null;
  /** Tapping a day (not one still to come) hands over its start. */
  onPick?: (day: number) => void;
}) {
  const cols = grid.length;
  const ops = HEAT_OPS;
  const lastWeek = startOfWeek(startOfDay(now));
  const weekStart = (c: number) => addDays(lastWeek, -7 * (cols - 1 - c));
  // A month's name over the first week holding its 1st; the oldest week gets
  // its month too, so the first column is never unnamed, unless the next
  // month's name follows within two columns, where the two would collide.
  const firstOf = (c: number): number | null => {
    const s = weekStart(c);
    for (let d = 0; d < 7; d++) {
      const day = new Date(addDays(s, d));
      if (day.getDate() === 1) return day.getMonth();
    }
    return null;
  };
  const monthLabel = (c: number): string => {
    const m = firstOf(c);
    if (m != null) return monthShort(m);
    if (c !== 0 || firstOf(1) != null || firstOf(2) != null) return '';
    return monthShort(new Date(weekStart(0)).getMonth());
  };
  /** The day in week `c` that sits on row `r` (its weekday). */
  const dayAt = (c: number, r: number): number => {
    const s = weekStart(c);
    for (let d = 0; d < 7; d++) if (new Date(addDays(s, d)).getDay() === r) return addDays(s, d);
    return s;
  };
  const dayRows: Record<number, string> = {
    1: date(new Date(2026, 0, 5), { weekday: 'short' }),
    3: date(new Date(2026, 0, 7), { weekday: 'short' }),
    5: date(new Date(2026, 0, 9), { weekday: 'short' }),
  };

  // In words: how many days had a check-in, and the busiest and quietest week.
  // Counted from the first check-in (`since`), and weeks are only ranked once
  // they're over: this week, two days in, would always be the quietest.
  const firstCol = since == null ? 0 : Math.max(0, cols - 1 - Math.round(daysBetween(startOfWeek(since), lastWeek) / 7));
  const from = Math.max(weekStart(firstCol), since == null ? 0 : startOfDay(since));
  const weekSums = grid.map((col) => col.reduce((a, v) => a + v, 0));
  const daysWith = grid.reduce((a, col) => a + col.filter((v) => v > 0).length, 0);
  const totalDays = Math.max(1, daysBetween(from, now) + 1);
  const ranked = weekSums.map((v, c) => ({ v, c })).slice(firstCol, cols - 1);
  const weekName = (c: number) => date(weekStart(c), { day: 'numeric', month: 'short' });
  let said = daysWith ? t('Check-ins on {n} of {total} days in the last 12 weeks.', { n: daysWith, total: totalDays }) : t('No data yet');
  if (daysWith && ranked.length > 1) {
    const best = ranked.reduce((a, x) => (x.v > a.v ? x : a)).c;
    const worst = ranked.reduce((a, x) => (x.v < a.v ? x : a)).c;
    said += ' ' + t('Busiest: the week of {best}. Quietest: the week of {worst}.', { best: weekName(best), worst: weekName(worst) });
  }

  const label: React.CSSProperties = { fontSize: 'var(--t-cap2)', lineHeight: 'var(--lh-cap2)', color: 'var(--text3)', whiteSpace: 'nowrap' };
  return (
    <div role="img" aria-label={said} style={{ display: 'grid', gridTemplateColumns: `auto repeat(${cols}, minmax(0, 1fr))`, columnGap: 4, rowGap: 4, alignItems: 'center' }}>
      <span />
      {grid.map((_, c) => (
        <span key={'m' + c} aria-hidden style={{ ...label, overflow: 'visible', minWidth: 0 }}>
          {monthLabel(c)}
        </span>
      ))}
      {Array.from({ length: 7 }, (_, r) => (
        <React.Fragment key={r}>
          <span aria-hidden style={{ ...label, paddingInlineEnd: 4 }}>
            {dayRows[r] ?? ''}
          </span>
          {grid.map((col, c) => {
            const iv = col[r] || 0;
            // Days still to come this week are left empty.
            const ahead = c === cols - 1 && r > new Date(now).getDay();
            const day = dayAt(c, r);
            const tappable = !!onPick && !ahead;
            return (
              <span
                key={c}
                role={tappable ? 'button' : undefined}
                aria-label={tappable ? date(day, { weekday: 'long', day: 'numeric', month: 'long' }) : undefined}
                onClick={tappable ? () => onPick!(day) : undefined}
                style={{
                  cursor: tappable ? 'pointer' : undefined,
                  outline: picked != null && picked === day ? '2px solid var(--text)' : undefined,
                  outlineOffset: 1,
                  aspectRatio: '1',
                  borderRadius: 'calc(3px * var(--sq))',
                  background: ahead
                    ? 'transparent'
                    : iv === 0
                      ? 'color-mix(in srgb, var(--text2) 12%, transparent)'
                      : `color-mix(in srgb, ${cssVar(colorKey)} ${Math.round(ops[iv] * 100)}%, transparent)`,
                }}
              />
            );
          })}
        </React.Fragment>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Time charts
//
// One chart for every "how much, when" question in the app. It is laid out in
// HTML rather than a stretched SVG, so labels are real text at a real size and
// each bar is a real tap target. It lays out the whole period: days or months
// still to come are left as empty space, a past bucket with nothing in it is a
// short muted mark, and the bucket holding today is the one at full strength.
// Tapping a bar shows its date and value in a bubble above; pressing and
// dragging scrubs the bubble along the bars.
// ---------------------------------------------------------------------------

/** A round number at or above `v`, so the axis reads 60 / 120, not 47 / 94. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

function useSelection(n: number) {
  const [sel, setSel] = React.useState<number | null>(null);
  React.useEffect(() => {
    setSel(null);
  }, [n]);
  return [sel, setSel] as const;
}

/**
 * Scrubbing: press and drag sideways across a chart and the selection follows
 * the bucket under the finger, with a selection tick at each new one. The
 * direction is decided in the first few pixels: sideways is ours, and up or
 * down is left to the page (the layer has touch-action: pan-y), so a chart
 * never traps a scroll. A still press held a moment starts a scrub too, as in
 * Apple Health. `ok` says which buckets can be picked; the finger lands on the
 * nearest one that can (chartMath bucketAt). Spread `handlers` on the layer
 * that `plot` points at, and ignore the click while `scrubbed()` is true: it
 * is the end of a scrub, not a tap.
 */
function useScrub(n: number, ok: (i: number) => boolean, sel: number | null, setSel: (i: number | null) => void) {
  const { haptic } = useStore();
  const plot = React.useRef<HTMLDivElement>(null);
  const press = React.useRef<{ id: number; x: number; y: number; on: boolean; timer: number; rect?: DOMRect } | null>(null);
  // When the last scrub ended. WKWebView can deliver the click that follows a
  // held press well after pointerup, so a timer of 0 isn't enough to swallow it.
  const scrubEnd = React.useRef(-Infinity);
  const scrubbed = () => performance.now() - scrubEnd.current < 400;
  const selRef = React.useRef(sel);
  selRef.current = sel;
  const okRef = React.useRef(ok);
  okRef.current = ok;
  React.useEffect(() => () => window.clearTimeout(press.current?.timer), []);
  const at = (clientX: number): number => {
    // Measured once when the scrub begins, not on every move.
    const r = press.current?.rect ?? plot.current?.getBoundingClientRect();
    if (!r || !r.width) return -1;
    return bucketAt((clientX - r.left) / r.width, n, okRef.current, isRTL());
  };
  const scrubTo = (i: number) => {
    if (i < 0 || i === selRef.current) return;
    selRef.current = i;
    setSel(i);
    haptic('selection');
  };
  const begin = (clientX: number) => {
    const p = press.current;
    if (!p || p.on) return;
    p.on = true;
    p.rect = plot.current?.getBoundingClientRect();
    window.clearTimeout(p.timer);
    try {
      plot.current?.setPointerCapture(p.id);
    } catch {
      /* the pointer may already be gone */
    }
    scrubTo(at(clientX));
  };
  const end = () => {
    const p = press.current;
    if (!p) return;
    window.clearTimeout(p.timer);
    // The click that follows a scrub is not a tap on a bar.
    if (p.on) {
      scrubEnd.current = performance.now();
      selectionEnd();
    }
    press.current = null;
  };
  const handlers: React.HTMLAttributes<HTMLDivElement> = {
    onPointerDown: (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const x = e.clientX;
      // A new press is a tap of its own, however soon after a scrub.
      scrubEnd.current = -Infinity;
      window.clearTimeout(press.current?.timer);
      press.current = { id: e.pointerId, x, y: e.clientY, on: false, timer: window.setTimeout(() => begin(x), 300) };
    },
    onPointerMove: (e) => {
      const p = press.current;
      if (!p || p.id !== e.pointerId) return;
      if (p.on) return scrubTo(at(e.clientX));
      const dx = Math.abs(e.clientX - p.x);
      const dy = Math.abs(e.clientY - p.y);
      if (dx > 8 && dx > dy) begin(e.clientX);
      else if (dy > 8) end();
    },
    onPointerUp: end,
    onPointerCancel: end,
  };
  return { plot, handlers, scrubbed };
}

function Bubble({ idx, n, title, value, top, onOpen }: { idx: number; n: number; title: string; value: string; top: number; onOpen?: () => void }) {
  const x = ((idx + 0.5) / n) * 100;
  // Anchor to the nearer edge near the ends, so the bubble never leaves the card.
  // Start and end, not left and right: in Arabic the bars run the other way.
  const anchor = x < 22 ? 'start' : x > 78 ? 'end' : 'center';
  const pos: React.CSSProperties =
    anchor === 'start'
      ? { insetInlineStart: `max(0px, calc(${x}% - 14px))` }
      : anchor === 'end'
      ? { insetInlineEnd: `max(0px, calc(${100 - x}% - 14px))` }
      : { insetInlineStart: `${x}%`, transform: `translateX(${isRTL() ? 50 : -50}%)` };
  return (
    <div
      role={onOpen ? 'button' : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      style={{
        position: 'absolute',
        top,
        ...pos,
        zIndex: 2,
        pointerEvents: onOpen ? 'auto' : 'none',
        cursor: onOpen ? 'pointer' : undefined,
        background: 'var(--text)',
        color: 'var(--bg)',
        borderRadius: 'calc(var(--r-sm) * var(--sq))',
        padding: '8px 8px',
        whiteSpace: 'nowrap',
        boxShadow: 'var(--shadow-lg)',
        animation: 'fadeIn .12s ease',
      }}
    >
      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 700, letterSpacing: '-.01em' }}>{value}</div>
      <div style={{ fontSize: 'var(--t-cap2)', opacity: 0.7, marginTop: 1 }}>{title}</div>
      {onOpen && <div style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, marginTop: 4 }}>{t('See payments ›')}</div>}
    </div>
  );
}

function XAxis({ buckets }: { buckets: Bucket[] }) {
  const n = buckets.length;
  return (
    <div style={{ position: 'relative', height: 16, marginTop: 8 }}>
      {buckets.map((b, i) =>
        b.label ? (
          <span
            key={i}
            style={{
              position: 'absolute',
              insetInlineStart: `${((i + 0.5) / n) * 100}%`,
              transform: `translateX(${isRTL() ? 50 : -50}%)`,
              fontSize: 'var(--t-cap2)',
              fontWeight: b.current ? 600 : 500,
              color: b.current ? 'var(--text)' : 'var(--text3)',
              whiteSpace: 'nowrap',
            }}
          >
            {b.label}
          </span>
        ) : null
      )}
    </div>
  );
}

/**
 * How strongly a past bar is drawn, mixed with the card; the bar holding today
 * (or the one picked) is the full colour. 88% keeps every area colour at 3:1
 * on the card in every theme (areaColors.test.ts), which 62% did not.
 */
export const PAST_MIX = 88;

export function BarChart({
  buckets,
  values,
  color,
  height = 132,
  format,
  max: maxProp,
  min: floor = 0,
  band,
  bandLabel,
  dots = false,
  interactive = true,
  axis = true,
  grid = true,
  avg = false,
  ghost,
  ghostLabel,
  summary = 'total',
  summaryValue,
  onOpen,
}: {
  buckets: Bucket[];
  values: (number | null)[];
  color: string;
  height?: number;
  /** Formats a value for the bubble and the axis. */
  format: (v: number) => string;
  max?: number;
  /** Where the scale starts. Only worth raising with `dots`: a bar from 4 h would lie. */
  min?: number;
  /** A shaded target range, e.g. 7–9 hours of sleep. */
  band?: [number, number];
  /** Names the band, at its end: "7–9 h goal". */
  bandLabel?: string;
  /** A dot per value on the min..max scale, not a bar from zero, so twelve
   *  monthly averages that all sit near 7 h still show which way they moved. */
  dots?: boolean;
  interactive?: boolean;
  axis?: boolean;
  grid?: boolean;
  /** A dashed line at the period's average, labelled "avg". */
  avg?: boolean;
  /** The period before, bucket for bucket, drawn faintly behind the bars, so
   *  the first days of a month sit against last month's shape rather than an
   *  empty chart (audit DAT-06). */
  ghost?: (number | null)[];
  /** Names the faint bars under the chart: "Last month". */
  ghostLabel?: string;
  /** Whether a screen reader hears the period's total or its average. */
  summary?: 'total' | 'average';
  /** The figure the screen reader's sentence starts with, where the screen
   *  shows its own: a year's sleep average is over nights, not over months. */
  summaryValue?: number | null;
  /** Opens what a bar is made of. Offered in its bubble, and on a second tap. */
  onOpen?: (i: number) => void;
}) {
  const n = buckets.length;
  const [sel, setSel] = useSelection(n);
  const canOpen = (i: number) => !!onOpen && (values[i] ?? 0) > 0;
  const ghosts = !dots && ghost ? ghost : null;
  const peak = Math.max(0, ...values.map((v) => v ?? 0), ...(ghosts ?? []).map((v) => v ?? 0));
  const max = maxProp ?? niceMax(peak);
  const gap = n <= 7 ? 10 : n <= 12 ? 7 : n <= 16 ? 5 : 2.5;
  const col = cssVar(color);
  const pct = (v: number) => Math.max(0, Math.min(100, ((v - floor) / (max - floor)) * 100));
  const hasData = peak > 0;
  const mean = avg && !dots ? seriesMean(buckets, values) : null;
  // The bars in words, for a screen reader: the total or average, the span,
  // and the highest and lowest. The drawing is one image with that label; the
  // bars stay tappable through the layer laid over it.
  const said = seriesSummary(buckets, values, format, summary, summaryValue);

  // Press and drag sideways across the bars: the bubble follows the bar under
  // the finger (useScrub).
  // An average has nothing to say about a day without data, so the finger
  // skips those; a total's empty day is a real zero.
  const pickable = (i: number) => !buckets[i].future && (summary === 'total' || values[i] != null);
  const { plot, handlers: scrubHandlers, scrubbed } = useScrub(n, pickable, sel, setSel);

  return (
    <div style={{ position: 'relative', userSelect: 'none' }} onClick={interactive ? (e) => e.stopPropagation() : undefined}>
      <div style={{ position: 'relative', height }}>
        <div role="img" aria-label={said} style={{ position: 'absolute', inset: 0 }}>
          {grid &&
            [1, 0.5].map((f) => (
              <div key={f} style={{ position: 'absolute', left: 0, right: 0, bottom: `${f * 100}%`, borderTop: '1px dashed var(--hairline)' }}>
                {hasData && (
                  <span aria-hidden style={{ position: 'absolute', insetInlineEnd: 0, top: -15, fontSize: 'var(--t-cap2)', color: 'var(--text3)', background: 'var(--surface)', paddingInlineStart: 4 }}>
                    {format(floor + (max - floor) * f)}
                  </span>
                )}
              </div>
            ))}
          {band && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: `${pct(band[0])}%`,
                height: `${pct(band[1]) - pct(band[0])}%`,
                // The same strength as its legend swatch (Sleep).
                background: `color-mix(in srgb, ${col} 12%, transparent)`,
                borderRadius: 4,
              }}
            />
          )}
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'flex-end', gap }}>
            {buckets.map((b, i) => {
              const v = values[i];
              const g = ghosts?.[i];
              const dim = sel != null && sel !== i;
              const h = b.future || v == null ? 0 : pct(v);
              return (
                // Dimmed as a whole column, last period's faint bar with it, so
                // it doesn't show through a dimmed bar and read as a stack.
                <div key={i} style={{ position: 'relative', flex: 1, minWidth: 0, height: '100%', display: 'flex', alignItems: 'flex-end', opacity: dim ? 0.35 : 1, transition: 'opacity .15s' }}>
                  {g != null && g > 0 && (
                    <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: `${pct(g)}%`, borderRadius: n > 16 ? 3 : 4, background: `color-mix(in srgb, ${col} 22%, var(--surface))` }} />
                  )}
                  {dots ? (
                    !b.future && v != null && v > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          left: '50%',
                          bottom: `calc(${h}% - 4px)`,
                          width: 8,
                          height: 8,
                          marginLeft: -4,
                          borderRadius: '50%',
                          background: b.current || sel === i ? col : `color-mix(in srgb, ${col} ${PAST_MIX}%, var(--surface))`,
                          transition: 'bottom .35s cubic-bezier(.2,.8,.2,1)',
                        }}
                      />
                    )
                  ) : b.future ? null /* Days still to come are empty space, not stubs (audit DAT-06). */ : v == null || v <= 0 ? (
                    <div style={{ position: 'relative', width: '100%', height: 3, borderRadius: 2, background: `color-mix(in srgb, ${col} 22%, transparent)` }} />
                  ) : (
                    <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        height: `max(4px, ${h}%)`,
                        borderRadius: n > 16 ? 3 : 4,
                        // Mixed with the card, not see-through: a faint bar
                        // behind would show through and read as a stack.
                        background: b.current || sel === i ? col : `color-mix(in srgb, ${col} ${PAST_MIX}%, var(--surface))`,
                        transition: 'height .35s cubic-bezier(.2,.8,.2,1)',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {mean != null && (
            <div aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: `${pct(mean)}%`, borderTop: '1px dashed var(--text2)', pointerEvents: 'none' }}>
              {/* A halo of the card's colour rather than a box, so the label
                  doesn't hide the top of the first bars. */}
              <span style={{ position: 'absolute', insetInlineStart: 0, bottom: 2, fontSize: 'var(--t-cap2)', fontWeight: 600, lineHeight: 'var(--lh-cap2)', color: 'var(--text2)', textShadow: '0 0 2px var(--surface), 0 0 2px var(--surface), 0 0 2px var(--surface)', padding: '0 4px' }}>
                {t('avg')}
              </span>
            </div>
          )}
        </div>
        {interactive && (
          // The tap and scrub layer: one target per bar, over the drawing.
          <div
            ref={plot}
            {...scrubHandlers}
            style={{ position: 'absolute', inset: 0, display: 'flex', gap, touchAction: 'pan-y' }}
          >
            {buckets.map((b, i) => {
              const v = values[i];
              const tappable = !b.future;
              return (
                <div
                  role={tappable ? 'button' : undefined}
                  tabIndex={tappable ? 0 : undefined}
                  key={i}
                  onClick={
                    tappable
                      ? () => {
                          if (scrubbed()) return;
                          if (sel === i && canOpen(i)) onOpen!(i);
                          else setSel(sel === i ? null : i);
                        }
                      : undefined
                  }
                  // A week's seven bars sit 44px apart, so each can take a full
                  // 44px to tap. Denser charts can't without the areas overlapping.
                  className={tappable && n <= 8 ? 'hit' : undefined}
                  style={{ position: 'relative', flex: 1, minWidth: 0, cursor: tappable ? 'pointer' : 'default' }}
                  aria-label={tappable ? `${b.name}: ${v == null ? t('No data yet') : format(v)}` : undefined}
                  aria-hidden={tappable ? undefined : true}
                />
              );
            })}
          </div>
        )}
        {band && bandLabel && sel == null && (
          // Over the bars, on the card's colour, like the grid's figures; it
          // steps aside while a bubble is open so the two never collide.
          <span
            aria-hidden
            style={{
              position: 'absolute',
              insetInlineEnd: 0,
              bottom: `calc(${pct(band[1])}% - 15px)`,
              zIndex: 1,
              pointerEvents: 'none',
              fontSize: 'var(--t-cap2)',
              fontWeight: 500,
              lineHeight: 'var(--lh-cap2)',
              color: 'var(--text3)',
              background: 'var(--surface)',
              borderRadius: 4,
              padding: '0 4px',
              whiteSpace: 'nowrap',
            }}
          >
            {bandLabel}
          </span>
        )}
        {sel != null && !buckets[sel].future && (
          <Bubble
            idx={sel}
            n={n}
            title={buckets[sel].name}
            value={values[sel] != null ? format(values[sel]!) : '—'}
            top={Math.max(-8, (1 - pct(values[sel] ?? 0) / 100) * height - (canOpen(sel) ? 70 : 52))}
            onOpen={canOpen(sel) ? () => onOpen!(sel) : undefined}
          />
        )}
      </div>
      {axis && <XAxis buckets={buckets} />}
      {ghosts && ghostLabel && ghosts.some((g) => g != null && g > 0) && (
        <div aria-hidden style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, fontSize: 'var(--t-cap2)', color: 'var(--text2)' }}>
          <span style={{ width: 8, height: 8, borderRadius: 2, background: `color-mix(in srgb, ${col} 22%, var(--surface))` }} />
          {ghostLabel}
        </div>
      )}
    </div>
  );
}

/**
 * Bedtime to wake-up, one bar per day of the period, on a clock axis fitted to
 * the nights shown. The old version spread a full 24 hours from 6 PM to 6 PM,
 * leaving the actual nights in a narrow strip, and placed bars by index, so
 * three nights logged in a month looked like three nights in a row.
 */
export function SleepClock({
  buckets,
  slots,
  height = 150,
}: {
  buckets: Bucket[];
  slots: ({ hours: number; bedH: number | null; wakeH: number | null } | null)[];
  height?: number;
}) {
  const n = buckets.length;
  const [sel, setSel] = useSelection(n);
  // Hours since 18:00, so a night is one continuous span.
  const sh = (hod: number) => (((hod - 18) % 24) + 24) % 24;
  const nights = slots
    .map((s, i) => (s && s.bedH != null && s.wakeH != null ? { i, a: sh(s.bedH), b: sh(s.wakeH) < sh(s.bedH) ? sh(s.wakeH) + 24 : sh(s.wakeH), hours: s.hours } : null))
    .filter(Boolean) as { i: number; a: number; b: number; hours: number }[];
  let lo = nights.length ? Math.min(...nights.map((x) => x.a)) : 4; // 10 PM
  let hi = nights.length ? Math.max(...nights.map((x) => x.b)) : 14; // 8 AM
  lo = Math.max(0, Math.floor((lo - 0.5) / 2) * 2);
  hi = Math.min(30, Math.ceil((hi + 0.5) / 2) * 2);
  if (hi - lo < 8) hi = lo + 8;
  const y = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const step = hi - lo > 12 ? 4 : 2;
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += step) ticks.push(t);
  const label = (t: number) => {
    const hod = (t + 18) % 24;
    const h12 = hod % 12 === 0 ? 12 : hod % 12;
    return `${h12} ${hod < 12 ? 'AM' : 'PM'}`;
  };
  const gap = n <= 7 ? 12 : 2.5;
  const selNight = sel != null ? nights.find((x) => x.i === sel) : null;

  // One image for a screen reader: the average night, then the longest and
  // shortest. Each night stays a button of its own in the layer over the
  // drawing, as in BarChart, which is also where a finger scrubs from night
  // to night.
  const said = seriesSummary(buckets, slots.map((s) => s?.hours ?? null), hm, 'average');
  const hasNight = (i: number) => nights.some((x) => x.i === i);
  const { plot, handlers, scrubbed } = useScrub(n, hasNight, sel, setSel);

  return (
    <div style={{ display: 'flex', gap: 8, userSelect: 'none' }} onClick={(e) => e.stopPropagation()}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ position: 'relative', height }}>
          <div role="img" aria-label={said} style={{ position: 'absolute', inset: 0 }}>
            {ticks.map((t) => (
              <div key={t} style={{ position: 'absolute', left: 0, right: 0, top: `${y(t)}%`, borderTop: '1px dashed var(--hairline)' }} />
            ))}
            <div style={{ position: 'absolute', inset: 0, display: 'flex', gap }}>
              {buckets.map((b, i) => {
                const nt = nights.find((x) => x.i === i);
                const c = nt ? sleepColor(nt.hours) : 'transparent';
                return (
                  <div key={i} style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                    {nt ? (
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          top: `${y(nt.a)}%`,
                          height: `${y(nt.b) - y(nt.a)}%`,
                          borderRadius: n > 16 ? 3 : 4,
                          background: c,
                          opacity: sel != null && sel !== i ? 0.35 : b.current || sel === i ? 1 : 0.85,
                          transition: 'opacity .15s',
                        }}
                      />
                    ) : (
                      !b.future && <div style={{ position: 'absolute', insetInlineStart: '50%', bottom: 0, width: 3, height: 3, marginInlineStart: -1.5, borderRadius: 2, background: 'var(--hairline)' }} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          {/* The tap and scrub layer: a button per logged night. */}
          <div ref={plot} {...handlers} style={{ position: 'absolute', inset: 0, display: 'flex', gap, touchAction: 'pan-y' }}>
            {buckets.map((b, i) => {
              const s = slots[i];
              const nt = hasNight(i) && s;
              return (
                <div
                  key={i}
                  role={nt ? 'button' : undefined}
                  tabIndex={nt ? 0 : undefined}
                  aria-label={nt ? `${b.name}: ${fmtClock(s.bedH)} → ${fmtClock(s.wakeH)}, ${hm(s.hours)}` : undefined}
                  aria-hidden={nt ? undefined : true}
                  onClick={nt ? () => !scrubbed() && setSel(sel === i ? null : i) : undefined}
                  className={nt && n <= 8 ? 'hit' : undefined}
                  style={{ flex: 1, minWidth: 0, position: 'relative', cursor: nt ? 'pointer' : 'default' }}
                />
              );
            })}
          </div>
          {selNight && slots[selNight.i] && (
            <Bubble
              idx={selNight.i}
              n={n}
              value={`${fmtClock(slots[selNight.i]!.bedH)} → ${fmtClock(slots[selNight.i]!.wakeH)}`}
              title={`${buckets[selNight.i].name} · ${hm(selNight.hours)}`}
              top={Math.max(-8, (y(selNight.a) / 100) * height - 54)}
            />
          )}
        </div>
        <XAxis buckets={buckets} />
      </div>
      <div aria-hidden style={{ position: 'relative', width: 40, height, flex: 'none' }}>
        {ticks.map((t) => (
          <span key={t} style={{ position: 'absolute', insetInlineEnd: 0, top: `calc(${y(t)}% - 7px)`, fontSize: 'var(--t-cap2)', color: 'var(--text3)', whiteSpace: 'nowrap' }}>
            {label(t)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Legend dots under a chart. */
export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 16px', marginTop: 16 }}>
      {items.map((it) => (
        <span key={it.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>
          <span style={{ width: 8, height: 8, borderRadius: 3, background: it.color }} />
          {it.label}
        </span>
      ))}
    </div>
  );
}
