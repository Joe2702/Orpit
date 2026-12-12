import React, { useId } from 'react';
import { reducedMotion } from './Motion';

// Orpit's mark, the same drawing as the app icon (brand/icon.svg): a solid
// ring lit from the top, and a planet in the accent riding on it, cut free of
// the ring by a thin gap.
//
// `tone="light"` is for the always-dark brand screens (loading, welcome,
// lock, error): there the planet is the icon's own periwinkle, whatever the
// theme or skin, so they match the icon and the launch image (a light
// theme's accent is too dark on that sky, and a skin's would bring other
// colours back). `tone="accent"` draws ring and planet in var(--indigo) for
// themed surfaces.
// `spin` sends the planet round the ring while something loads.

/** The icon's geometry, in brand/icon.svg's 1024 units (__tests__/brand.test.ts). */
export const MARK = { c: 512, ring: 292, width: 144, planet: 100, gap: 126, angle: 45 } as const;
const REACH = MARK.ring + MARK.planet;
const VIEW = `${MARK.c - REACH} ${MARK.c - REACH} ${2 * REACH} ${2 * REACH}`;
const rad = (MARK.angle * Math.PI) / 180;
const PX = MARK.c + MARK.ring * Math.sin(rad);
const PY = MARK.c - MARK.ring * Math.cos(rad);

const mix = (c: string, p: number, with_: string) => `color-mix(in srgb, ${c} ${p}%, ${with_})`;
/** The icon's planet (brand/icon.svg), the dark theme's accent. */
export const BRAND_PLANET = '#7d97fb';
const ACCENT = `var(--indigo, ${BRAND_PLANET})`;
// Top to bottom down the ring. Light: the icon's white to cool grey.
const RING_LIGHT = ['#ffffff', '#eceffa', '#b3bbdf', '#868fbd'];
const RING_ACCENT = [mix(ACCENT, 45, '#fff'), mix(ACCENT, 80, '#fff'), ACCENT, mix(ACCENT, 78, '#000')];
const planetStops = (c: string) => [mix(c, 22, '#fff'), mix(c, 62, '#fff'), c, mix(c, 72, '#000')];

export function OrbitMark({ size = 52, spin = false, tone = 'light', style }: { size?: number; spin?: boolean; tone?: 'light' | 'accent'; style?: React.CSSProperties }) {
  const id = useId().replace(/:/g, '');
  const ring = tone === 'light' ? RING_LIGHT : RING_ACCENT;
  const planet = tone === 'light' ? BRAND_PLANET : ACCENT;
  const lit = planetStops(planet);
  // The gap and the planet go round the ring's centre together. SMIL, not a
  // CSS animation: WebKit doesn't reliably repaint a mask whose contents are
  // CSS-animated, which would leave the gap still while the planet moves.
  // SMIL ignores the reduce-motion rule in theme.css, so it is checked here.
  const orbit = spin && !reducedMotion() ? <animateTransform attributeName="transform" type="rotate" from={`0 ${MARK.c} ${MARK.c}`} to={`360 ${MARK.c} ${MARK.c}`} dur="2.4s" repeatCount="indefinite" /> : null;
  return (
    <svg aria-hidden viewBox={VIEW} width={size} height={size} style={{ display: 'block', flex: 'none', overflow: 'visible', ...style }}>
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1={MARK.c - REACH} x2="0" y2={MARK.c + REACH} gradientUnits="userSpaceOnUse">
          {[0, 0.4, 0.78, 1].map((o, i) => (
            <stop key={o} offset={o} style={{ stopColor: ring[i] }} />
          ))}
        </linearGradient>
        <radialGradient id={`${id}p`} cx={PX - 28} cy={PY - 36} r={MARK.planet * 1.4} fx={PX - 38} fy={PY - 44} gradientUnits="userSpaceOnUse">
          {[0, 0.32, 0.72, 1].map((o, i) => (
            <stop key={o} offset={o} style={{ stopColor: lit[i] }} />
          ))}
        </radialGradient>
        <filter id={`${id}g`} x="-1" y="-1" width="3" height="3">
          <feGaussianBlur stdDeviation="34" />
        </filter>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x={MARK.c - REACH * 2} y={MARK.c - REACH * 2} width={REACH * 4} height={REACH * 4}>
          <rect x={MARK.c - REACH * 2} y={MARK.c - REACH * 2} width={REACH * 4} height={REACH * 4} fill="#fff" />
          <circle cx={PX} cy={PY} r={MARK.gap} fill="#000">
            {orbit}
          </circle>
        </mask>
      </defs>
      <circle cx={MARK.c} cy={MARK.c} r={MARK.ring} fill="none" stroke={`url(#${id}r)`} strokeWidth={MARK.width} mask={`url(#${id}m)`} />
      <g>
        {orbit}
        {tone === 'light' && <circle cx={PX} cy={PY} r={MARK.planet * 1.04} filter={`url(#${id}g)`} style={{ fill: planet, opacity: 0.55 }} />}
        <circle cx={PX} cy={PY} r={MARK.planet} fill={`url(#${id}p)`} />
      </g>
    </svg>
  );
}
