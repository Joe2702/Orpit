import React, { useId } from 'react';
import { reducedMotion } from './Motion';
import source from '../../brand/icon.svg?raw';

// Orpit's mark, the same drawing as the app icon: its two pen strokes are read
// from brand/icon.svg. An O written in one go, whose tail passes over the line
// it has just drawn, with a gap cut where they cross.
//
// `tone="light"` is for the always-dark brand screens (loading, welcome, lock,
// error): there the ink is the icon's, light enough for that sky, whatever the
// theme or skin, so they match the icon and the launch image. `tone="accent"`
// writes it in var(--indigo) for themed surfaces.
// `spin` lifts it off and writes it again, over and over, while something loads.

const stroke = (id: string) => {
  const m = source.match(new RegExp(`<path id="${id}"[^>]*\\sd="([^"]+)"`));
  if (!m) throw new Error(`brand/icon.svg: no ${id}`);
  return m[1];
};
const LOOP = stroke('loop');
const TAIL = stroke('tail');
/** The pen, and the clear space the tail keeps as it crosses, in the icon's 1024 units. */
export const MARK = { pen: 100, gap: 152, half: 396 } as const;
const VIEW = `${512 - MARK.half} ${512 - MARK.half} ${2 * MARK.half} ${2 * MARK.half}`;

/** The icon's ink, and the same ink for dark screens. */
export const BRAND_INK = '#4a3bd1';
export const BRAND_LIGHT = '#a59bff';

export function OrbitMark({ size = 52, spin = false, tone = 'light', style }: { size?: number; spin?: boolean; tone?: 'light' | 'accent'; style?: React.CSSProperties }) {
  const id = useId().replace(/:/g, '');
  const ink = tone === 'light' ? BRAND_LIGHT : `var(--indigo, ${BRAND_LIGHT})`;
  const moving = spin && !reducedMotion();
  // Each stroke is one dash as long as itself. Whole to begin with, so the
  // native launch image hands over without a blink, the dash slides off past
  // its end, then on again from its start: the loop first, then the tail. The
  // gap is the tail's, so it moves with it. SMIL, not a CSS animation: WebKit
  // doesn't reliably repaint a mask whose contents are CSS-animated. SMIL
  // ignores the reduce-motion rule in theme.css, so it is checked here.
  const write = (times: string, values: string) =>
    moving ? <animate attributeName="stroke-dashoffset" dur="2.8s" repeatCount="indefinite" calcMode="spline" keyTimes={times} values={values} keySplines={Array(6).fill('.4 0 .6 1').join(';')} /> : null;
  const loop = write('0;.14;.42;.421;.5;.84;1', '0;0;-1.04;1.04;1.04;0;0');
  const tail = write('0;.39;.5;.501;.81;.93;1', '0;0;-1.2;1.2;1.2;0;0');
  const dash = moving ? { pathLength: 1, strokeDasharray: '1 3' } : {};
  return (
    <svg aria-hidden viewBox={VIEW} width={size} height={size} style={{ display: 'block', flex: 'none', overflow: 'visible', ...style }}>
      <defs>
        <mask id={`${id}g`} maskUnits="userSpaceOnUse" x={0} y={0} width={1024} height={1024}>
          <rect width={1024} height={1024} fill="#fff" />
          <path d={TAIL} fill="none" stroke="#000" strokeWidth={MARK.gap} {...dash}>
            {tail}
          </path>
        </mask>
      </defs>
      <g fill="none" strokeWidth={MARK.pen} strokeLinecap="round" style={{ stroke: ink }}>
        <path d={LOOP} mask={`url(#${id}g)`} {...dash}>
          {loop}
        </path>
        <path d={TAIL} {...dash}>
          {tail}
        </path>
      </g>
    </svg>
  );
}
