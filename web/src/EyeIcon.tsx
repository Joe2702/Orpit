/** An open eye for "show the password", a crossed one for "hide it". */
export function EyeIcon({ off, size = 22 }: { off: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
      {off ? (
        <path d="M3 3l16 16M9.5 5.2A6.8 6.8 0 0 1 11 5c5 0 8 6 8 6a13 13 0 0 1-2.2 2.8M6.2 6.2A13 13 0 0 0 3 11s3 6 8 6a6.8 6.8 0 0 0 3.3-.8M9.5 9.5a2.2 2.2 0 0 0 3 3" />
      ) : (
        <>
          <path d="M3 11s3-6 8-6 8 6 8 6-3 6-8 6-8-6-8-6Z" />
          <circle cx="11" cy="11" r="2.4" />
        </>
      )}
    </svg>
  );
}
