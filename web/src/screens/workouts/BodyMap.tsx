import React from 'react';

// A body from the front and the back, its muscles filled by how much they were
// trained. Drawn for Orpit: half a figure, mirrored, in the page's own colours.

const FRONT: [string, string][] = [
  ['traps', 'M53.5 28 L64 33.5 L53 35 Z'],
  ['shoulders', 'M64.5 34 C72 33.5 77.5 39 77.5 47 C77.5 51 75.5 54 73.5 55 C71 49.5 67 45 62 40.5 C62.5 37.5 63.3 35.5 64.5 34 Z'],
  ['chest', 'M51 37 L60.5 36.8 C62 41.5 68 46 70.5 52 C66.5 58.5 57 59.5 51 56.5 Z'],
  ['biceps', 'M73.7 56.2 C77.5 55 79.6 59 80.4 64.5 C81 70 80.4 75 78.5 78.4 C75.4 77 72.2 71 71.6 64.5 C71.3 60.5 72 57.6 73.7 56.2 Z'],
  ['forearms', 'M78.2 80 C82 78.6 84.6 84 86.2 92 C87.2 98 87.2 102.5 86.4 106 L82.4 106.4 C80 99 76.4 91 76.4 84.4 Z'],
  ['abs', 'M51 59.6 L60.4 61 C61 69 60 80 58 89.6 L51 94 Z'],
  ['abs', 'M62 60.8 C66 59.6 68.6 58 69.8 56 C70.4 64 67.6 72 66.4 80 L67.4 90 C64.4 90.4 61.6 92 59.8 90.6 C62 81 62.8 70 62 60.8 Z'],
  ['quads', 'M54 107.6 C59 104 66 101 70.4 101 C73.4 112 73.2 128 69.4 143 C66.4 147.4 61.4 147.4 59 144 C56.6 134 54.6 121 54 107.6 Z'],
  ['adductors', 'M51 109 L52.8 108.4 C53.2 121 55 133 57.4 142 C53.8 139.6 51.4 127 51 118 Z'],
  ['calves', 'M59 156.4 C64 154 69 156 70.2 160.4 C71.4 170 69.4 182 66.2 191 L61.6 191 C59 180 57.6 166 59 156.4 Z'],
];
const BACK: [string, string][] = [
  ['traps', 'M51 26 L55 28.6 L64 33 C61 38 59.4 41 58 43.6 C55.4 50 52.6 56 51 61 Z'],
  ['shoulders', 'M65.4 34 C72 33.5 77.5 39 77.5 47 C77.5 51 75.5 54 73.5 55 C70.6 50 65.6 46 60.6 42 C62.4 38.6 63.6 36 65.4 34 Z'],
  ['upperback', 'M59.4 43.6 C64 47.4 69.4 51 71.4 56 C66.4 60.4 58.4 60.8 52.8 61 C54.6 55 57.4 49.4 59.4 43.6 Z'],
  ['lats', 'M52.6 62.6 C60 62.6 67 61.6 71.4 58.4 C71.4 66 68.4 75 63.4 82.4 C59 80 54.4 74.4 52.2 68.4 Z'],
  ['lowerback', 'M51 70.4 C54 77 58 81.4 62.4 84.4 L62.6 91.4 C58 91.8 54 93.8 51 96 Z'],
  ['triceps', 'M73.7 56.2 C77.5 55 80 59 80.6 66 C81 72 80.2 76 78.5 79 C74.6 77 71.6 71 71.4 64.5 C71.3 60.5 72 57.6 73.7 56.2 Z'],
  ['forearms', 'M78.4 80.6 C82 79 84.6 84 86.2 92 C87.2 98 87.2 102.5 86.4 106 L82.4 106.4 C80 99 76.4 91 76.4 84.4 Z'],
  ['glutes', 'M51 98 C56 93 65 92 69.4 95 C73.4 101 72.4 110 68.4 114 C62.4 117.4 54.4 116.4 51 112 Z'],
  ['hamstrings', 'M52 117 C58 119.6 66 118.6 71.4 114.4 C72.4 124 71.4 136 68.4 145 C64.4 148 60.4 148 58 145 C54.4 136 52.2 126 52 117 Z'],
  ['calves', 'M58.2 153.6 C63 150.4 69 152.4 71.2 157.4 C73 166 70.2 175 66.4 182 C64.2 184 62.4 184 61 182 C57.4 174 56.4 162 58.2 153.6 Z'],
];
// What isn't a muscle here: hands, hips, knees, feet.
const BARE_FRONT = ['M51 96 L58 91.4 L67.6 92 L69.8 99.4 C64 100 57 103 51 107.6 Z', 'M83 108 L86.6 107.6 C89 112 88 118 85.4 120 C83 118 82 112 83 108 Z', 'M59.6 148 C63 150 66.4 150 69 147.4 L69.6 153.4 C66 152 62 152.6 59.2 154.4 Z', 'M61.4 193 L66.8 193 L71.4 199 C68 201 63 201 60.4 199.6 Z'];
const BARE_BACK = ['M83 108 L86.6 107.6 C89 112 88 118 85.4 120 C83 118 82 112 83 108 Z', 'M59 148 C62 150 66 150 68.8 147.6 L69.6 151.6 C66 149.6 61.4 149.6 58.6 151.8 Z', 'M61.4 185.4 L66 185.4 L66.4 193 L61.4 193 Z', 'M61 194.4 L67 194.4 L69.4 199.4 C67 201 63 201 60.6 199.6 Z'];

function Figure({ parts, bare, level }: { parts: [string, string][]; bare: string[]; level: Record<string, number> }) {
  const half = (
    <>
      {bare.map((d) => (
        <path key={d} d={d} fill="var(--border)" />
      ))}
      {parts.map(([m, d]) => {
        const v = Math.max(0, Math.min(1, level[m] || 0));
        return <path key={d} d={d} fill={v > 0 ? `color-mix(in srgb, var(--area-workouts) ${Math.round(22 + v * 78)}%, var(--surface))` : 'color-mix(in srgb, var(--text) 13%, var(--surface))'} />;
      })}
    </>
  );
  return (
    <svg viewBox="8 0 84 204" aria-hidden style={{ flex: 1, minWidth: 0, height: '100%', display: 'block' }}>
      <ellipse cx="50" cy="13.5" rx="8.4" ry="10.4" fill="var(--border)" />
      <path d="M45.4 22 H54.6 V27.4 C52 29 48 29 45.4 27.4 Z" fill="var(--border)" />
      <g>{half}</g>
      <g transform="translate(100 0) scale(-1 1)">{half}</g>
    </svg>
  );
}

/** `level`: how filled each muscle is, 0 to 1. `label` says it in words. */
export function BodyMap({ level, height = 200, label }: { level: Record<string, number>; height?: number; label: string }) {
  return (
    <div role="img" aria-label={label} dir="ltr" style={{ display: 'flex', justifyContent: 'center', gap: 16, height, maxWidth: height * 1.1, margin: '0 auto' }}>
      <Figure parts={FRONT} bare={BARE_FRONT} level={level} />
      <Figure parts={BACK} bare={BARE_BACK} level={level} />
    </div>
  );
}
