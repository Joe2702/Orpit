import React from 'react';
import { useStore } from '../store';
import { Ring } from '../lib/charts';
import { BackButton } from '../ui';
import { computeBadges, type Badge } from '../lib/badges';
import { Glyph } from '../lib/appIcons';
import { t } from '../i18n';

/** Two badges a row; one, when large text leaves no room for two. */
const BADGES = 'repeat(auto-fit, minmax(max(8rem, 34%), 1fr))';

/**
 * Achievements: earned badges in their area's colour, the rest quiet, each
 * with how to earn it. A badge reveals itself the moment it's earned
 * (BadgeWatcher), so there's nothing here to unwrap.
 */
export function Achievements() {
  const { state, back } = useStore();

  const badges = computeBadges(state!);
  const unlocked = badges.filter((b) => b.unlocked);
  const total = badges.length;
  const pct = Math.round((unlocked.length / total) * 100);

  // Earned first, in their usual order, then the rest, closest to earned
  // first, so colour and grey don't alternate down the page.
  const notYet = badges.filter((b) => !b.unlocked).sort((a, b) => b.pct - a.pct);

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <BackButton onClick={back} />
      <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)', margin: '4px 0 16px' }}>
        {t('Achievements')}
      </div>

      {/* Summary */}
      <div style={{ background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: 20, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 20 }}>
        <div style={{ position: 'relative', width: 104, height: 104, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Ring pct={pct} colorKey="indigo" size={104} stroke={12} />
          <div style={{ position: 'absolute', textAlign: 'center' }}>
            <div style={{ fontSize: 'var(--t-title1)', fontWeight: 700, color: 'var(--text)', letterSpacing: '-.02em' }}>
              {unlocked.length}<span style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)' }}>/{total}</span>
            </div>
            <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text2)', marginTop: -1 }}>{t('badges')}</div>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          {/* The count, not a cheer (audit VOI-10): Apple Fitness states what
              was done and leaves the encouragement to the person. */}
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)' }}>
            {unlocked.length === 0 ? t('Start earning badges') : t('{earned} of {total} earned', { earned: unlocked.length, total })}
          </div>
          {/* With none, the first one to earn; part way, the closest one. */}
          {unlocked.length < total && (
            <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginTop: 4, lineHeight: 1.5 }}>
              {unlocked.length === 0 ? t('Log your very first entry') : t('Closest: {name}', { name: notYet[0].name })}
            </div>
          )}
        </div>
      </div>

      {unlocked.length > 0 && (
        <>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', margin: '2px 0 12px' }}>{t('Earned')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: BADGES, gap: 12, marginBottom: 24 }}>
            {unlocked.map((b) => (
              <BadgeTile key={b.id} b={b} />
            ))}
          </div>
        </>
      )}
      {notYet.length > 0 && (
        <>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', margin: '2px 0 12px' }}>{t('Not yet')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: BADGES, gap: 12 }}>
            {notYet.map((b) => (
              <BadgeTile key={b.id} b={b} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function BadgeTile({ b }: { b: Badge }) {
  const tileS: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', padding: '16px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 8, minHeight: 138, justifyContent: 'center' };
  // Earned: in full colour, named for what was done.
  if (b.unlocked) {
    return (
      <div style={tileS}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', background: `color-mix(in srgb, var(--${b.color}) 16%, var(--surface))`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Glyph name={b.icon} size={26} color={`var(--${b.color})`} />
        </div>
        <div style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', lineHeight: 1.2 }}>{b.name}</div>
      </div>
    );
  }
  // Not yet: the same badge, dimmed, with how to earn it and how far along it is.
  return (
    <div style={tileS} aria-label={`${b.desc}, ${b.value} / ${b.goal}`}>
      <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'color-mix(in srgb,var(--text2) 10%,transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: 0.5 }}>
        <Glyph name={b.icon} size={26} color="var(--text3)" />
      </div>
      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', lineHeight: 1.3 }}>{b.desc}</div>
      <div style={{ width: '100%' }}>
        <div style={{ height: 4, borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb,var(--text2) 16%,transparent)', overflow: 'hidden' }}>
          <div style={{ width: `${b.pct}%`, height: '100%', borderRadius: 'var(--r-pill)', background: 'var(--text3)' }} />
        </div>
        <div style={{ fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text3)', marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
          {b.value} / {b.goal}
        </div>
      </div>
    </div>
  );
}
