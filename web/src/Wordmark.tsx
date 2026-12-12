import React from 'react';
import { t } from './i18n';
import { BRAND_PLANET } from './OrbitMark';
import source from '../../brand/wordmark.svg?raw';

// Orpit's one wordmark (brand/wordmark.svg, drawn once from the display serif
// by tools/brand/wordmark.mjs). It is a drawing, not text, so it looks the
// same in English and Arabic, in every skin and before any font has loaded;
// the launch images and store pictures are made from the same file. The
// letters take the text colour; the dot of the i is the icon's planet, fixed
// like OrbitMark's on the always-dark brand screens. Pass `planet` (say
// var(--indigo)) where it sits on a themed surface.

const attr = (tag: string, name: string) => {
  const m = source.match(new RegExp(`<${tag}[^>]*\\s${name}="([^"]+)"`));
  if (!m) throw new Error(`brand/wordmark.svg: no ${tag} ${name}`);
  return m[1];
};
const VIEW = attr('svg', 'viewBox');
const [, , VW, VH] = VIEW.split(' ').map(Number);
const LETTERS = attr('path', 'd');
const DOT = { cx: attr('circle', 'cx'), cy: attr('circle', 'cy'), r: attr('circle', 'r') };

/** `height` in px; the width follows. */
export function Wordmark({ height = 40, planet = BRAND_PLANET, style }: { height?: number; planet?: string; style?: React.CSSProperties }) {
  return (
    <svg role="img" aria-label={t('Orpit')} viewBox={VIEW} height={height} width={(height * VW) / VH} style={{ display: 'block', flex: 'none', ...style }}>
      <path d={LETTERS} fill="currentColor" />
      <circle cx={DOT.cx} cy={DOT.cy} r={DOT.r} style={{ fill: planet }} />
    </svg>
  );
}
