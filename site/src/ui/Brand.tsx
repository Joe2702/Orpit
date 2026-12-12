import React from 'react';
import { OrbitMark } from '@core/OrbitMark';
import { Wordmark } from '@core/Wordmark';

// The phone app's mark and wordmark (web/src, drawn from brand/), so the
// website sets the name the way the icon, the app and the stores do (audit
// VOI-07). On the site's own surfaces they take its accent, --accent; the
// shared mark reads --indigo, so it is pointed there.
const ACCENT = { ['--indigo' as string]: 'var(--accent)' } as React.CSSProperties;

export function Mark({ size = 22, style }: { size?: number; style?: React.CSSProperties }) {
  return <OrbitMark size={size} tone="accent" style={{ ...ACCENT, ...style }} />;
}

/** The mark and the wordmark side by side; `dark` for the always-dark sign-in panel. */
export function Brand({ dark = false }: { dark?: boolean }) {
  return dark ? (
    <>
      <OrbitMark size={26} />
      <Wordmark height={28} />
    </>
  ) : (
    <>
      <Mark />
      <Wordmark height={24} planet="var(--accent)" />
    </>
  );
}
