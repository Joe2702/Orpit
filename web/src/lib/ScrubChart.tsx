import { useRef, useState, type CSSProperties } from 'react';
import { cssVar } from './format';
import { smooth } from './charts';

export interface ScrubPoint {
  ts: number;
  value: number;
  /** The date as the line's tick marks name it. */
  label: string;
  /** The date in full, for the figure above the chart while you scrub. */
  title: string;
}

/**
 * A line you can run a finger along, like a stock chart: press and slide
 * sideways and it follows, with a line and a dot on the point under the
 * finger, and `onScrub` gets that point (null when the finger lifts). A
 * vertical drag still scrolls the page. A plain tap calls `onTap`.
 */
export function ScrubChart({
  points,
  colorKey,
  height,
  label,
  onScrub,
  onTap,
}: {
  points: ScrubPoint[];
  colorKey: string;
  height: number;
  /** What the line shows, in a sentence, for a screen reader. */
  label: string;
  onScrub?: (p: ScrubPoint | null) => void;
  onTap?: () => void;
}) {
  const w = 300;
  const h = height;
  const col = cssVar(colorKey);
  const values = points.map((p) => p.value);
  const n = values.length;
  const max = n ? Math.max(...values) : 1;
  const min = n ? Math.min(...values) : 0;
  const rng = max - min || 1;
  const pts = values.map((v, i) => [(i / Math.max(1, n - 1)) * (w - 6) + 3, h - 5 - ((v - min) / rng) * (h - 12)]);
  const d = n > 1 ? smooth(pts) : '';
  const id = useRef('sc' + Math.random().toString(36).slice(2, 8)).current;
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<number | null>(null);
  const gesture = useRef<{ x: number; y: number; scrubbing: boolean; moved: boolean; pid: number } | null>(null);

  const indexAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect();
    let f = (clientX - r.left) / Math.max(1, r.width);
    if (getComputedStyle(box.current!).direction === 'rtl') f = 1 - f; // the line reads right to left in Arabic
    return Math.max(0, Math.min(n - 1, Math.round(f * (n - 1))));
  };
  const show = (i: number | null) => {
    setAt(i);
    onScrub?.(i == null ? null : points[i]);
  };

  return (
    <div
      ref={box}
      role="img"
      aria-label={label}
      style={{ position: 'relative', height: h, touchAction: 'pan-y', cursor: onTap ? 'pointer' : undefined, userSelect: 'none', WebkitUserSelect: 'none' }}
      onPointerDown={(e) => {
        if (n < 2) return;
        gesture.current = { x: e.clientX, y: e.clientY, scrubbing: e.pointerType === 'mouse', moved: false, pid: e.pointerId };
        if (e.pointerType === 'mouse') show(indexAt(e.clientX));
      }}
      onPointerMove={(e) => {
        const g = gesture.current;
        if (!g || g.pid !== e.pointerId) return;
        const dx = Math.abs(e.clientX - g.x);
        const dy = Math.abs(e.clientY - g.y);
        if (dx > 6 || dy > 6) g.moved = true;
        if (!g.scrubbing && dx > 6 && dx > dy) {
          g.scrubbing = true;
          try {
            box.current?.setPointerCapture(e.pointerId);
          } catch {
            /* the pointer already left */
          }
        }
        if (g.scrubbing) show(indexAt(e.clientX));
      }}
      onPointerUp={(e) => {
        const g = gesture.current;
        gesture.current = null;
        if (!g || g.pid !== e.pointerId) return;
        if (!g.moved && onTap) {
          show(null);
          onTap();
          return;
        }
        show(null);
      }}
      onPointerCancel={() => {
        gesture.current = null;
        show(null);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === 'mouse') {
          gesture.current = null;
          show(null);
        }
      }}
    >
      <svg aria-hidden width="100%" height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="mirror-rtl" style={{ display: 'block', overflow: 'visible' }}>
        {n > 1 && (
          <>
            <defs>
              <linearGradient id={id} x1={0} y1={0} x2={0} y2={1}>
                <stop offset="0%" stopColor={col} stopOpacity={0.26} />
                <stop offset="100%" stopColor={col} stopOpacity={0} />
              </linearGradient>
            </defs>
            <path d={d + ` L ${pts[n - 1][0].toFixed(1)} ${h} L ${pts[0][0].toFixed(1)} ${h} Z`} fill={`url(#${id})`} stroke="none" />
            <path d={d} fill="none" stroke={col} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" opacity={at == null ? 1 : 0.55} />
          </>
        )}
      </svg>
      {n > 1 && at == null && (
        <span aria-hidden style={dot(pts[n - 1], w, col, 6)} />
      )}
      {at != null && (
        <>
          <span aria-hidden style={{ position: 'absolute', top: -6, bottom: 0, width: 1.5, marginLeft: -0.75, left: across(pts[at][0], w), background: 'var(--text2)', opacity: 0.6 }} />
          <span aria-hidden style={dot(pts[at], w, col, 10)} />
        </>
      )}
    </div>
  );
}

// Where a point sits across the box: the line is drawn mirrored in Arabic.
const across = (x: number, w: number) => {
  const pct = (x / w) * 100;
  return `${typeof document !== 'undefined' && document.documentElement.dir === 'rtl' ? 100 - pct : pct}%`;
};

const dot = (p: number[], w: number, col: string, size: number): CSSProperties => ({
  position: 'absolute',
  left: across(p[0], w),
  top: p[1],
  width: size,
  height: size,
  marginLeft: -size / 2,
  marginTop: -size / 2,
  borderRadius: '50%',
  background: col,
  boxShadow: size > 6 ? '0 0 0 3px var(--surface)' : undefined,
  pointerEvents: 'none',
});
