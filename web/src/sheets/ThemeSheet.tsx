import { useEffect } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { SKINS, loadSkinFonts, type Skin } from '../lib/skins';
import { HabitCheck, useSkin } from '../HabitCheck';
import { t } from '../i18n';

/**
 * Pick the app's theme. Each card is drawn in its own theme (the .skin-tile
 * rules in skins.css), so the choice is made by looking, not by reading. The
 * app changes as soon as a card is tapped, on the website too.
 */
export function ThemeSheet() {
  const { state, mutateOpt, haptic } = useStore();
  const current = useSkin();

  // Every card shows its own type, so fetch all the themes' fonts.
  useEffect(() => {
    SKINS.forEach((s) => loadSkinFonts(s.id));
  }, []);

  const pick = (s: Skin) => {
    if (s.id === current.id) return;
    haptic(10);
    mutateOpt((st) => ({ ...st, profile: { ...st.profile, skin: s.id } }), () => api.updateMe({ skin: s.id })).catch(() => {});
  };

  return (
    <div style={{ padding: '8px 20px 32px' }}>
      <div className="display" style={{ fontSize: 'var(--t-title1)', lineHeight: 1.1, color: 'var(--text)', margin: '8px 2px 8px' }}>{t('Theme')}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5, margin: '0 2px 16px' }}>
        {t('Changes the whole look: the page, the type, the corners and how habits are ticked. It shows on orpitapp.com too.')}
      </div>
      <div role="radiogroup" aria-label={t('Theme')} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        {SKINS.map((s) => {
          const on = s.id === current.id;
          return (
            <div
              key={s.id}
              role="radio"
              aria-checked={on}
              tabIndex={0}
              onClick={() => pick(s)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(s))}
              className="press96 skin-tile"
              data-skin={s.id}
              style={{
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                padding: 12,
                cursor: 'pointer',
                background: 'var(--app-bg)',
                color: 'var(--text)',
                fontFamily: 'var(--font-ui)',
                borderRadius: 'calc(var(--r-lg) * var(--sq))',
                boxShadow: on ? '0 0 0 2.5px var(--indigo)' : 'inset 0 0 0 1px var(--border)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-sm) * var(--sq))', boxShadow: 'var(--shadow)' }}>
                <span style={{ flex: 1, fontFamily: 'var(--font-display)', fontSize: 'var(--t-title1)', lineHeight: 1, color: 'var(--text)' }}>Aa</span>
                <HabitCheck done skin={s} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', flex: 'none', background: 'var(--indigo)' }} />
                <span style={{ fontSize: 'var(--t-sub)', fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t(s.name)}</span>
                {on && (
                  <svg width="16" height="16" viewBox="0 0 12 12" aria-hidden style={{ flex: 'none', marginInlineStart: 'auto', fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                    <path d="M2.5 6.2l2.3 2.3 4.7-5" />
                  </svg>
                )}
              </div>
              <div style={{ fontSize: 'var(--t-foot)', lineHeight: 1.35, color: 'var(--text2)' }}>{t(s.blurb)}</div>
              <div style={{ fontSize: 'var(--t-cap2)', color: 'var(--text3)', marginTop: 'auto' }}>
                {s.mode === 'dark' ? t('Always dark') : s.mode === 'light' ? t('Always light') : t('Light or dark')}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
