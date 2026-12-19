import { useEffect, useState } from 'react';
import { track } from '../lib/usage';
import { useStore } from '../store';
import { buildReport } from '../lib/report';
import { Glyph } from '../lib/appIcons';
import { BigValue, DrawRing, RisingWords } from '../Motion';
import { Orbiting, StoryShell } from '../StoryShell';
import { t } from '../i18n';
import { Pressable } from '../ui';

/**
 * A full-screen story of a week, month or year, played by StoryShell. Each
 * slide's number rolls into place and its words rise in.
 */
export function StoryReport({ kind, offset = 0, onClose }: { kind: 'week' | 'month' | 'year'; offset?: number; onClose: () => void }) {
  const { state, haptic } = useStore();
  const [slides] = useState(() => buildReport(state!, kind, offset));
  useEffect(() => {
    track('report_view');
  }, []);

  // Share the report as a short text card: the native sheet on the app, the
  // Web Share API (or clipboard) on the web.
  const share = async () => {
    const title = kind === 'week' ? t('My week on Orpit') : kind === 'year' ? t('My year on Orpit') : t('My month on Orpit');
    const lines = slides.filter((s) => s.value).map((s) => `${s.headline}: ${s.value}`);
    const text = `${title}\n\n${lines.join('\n')}`;
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title, text, dialogTitle: title });
    } catch {
      try {
        if (navigator.share) await navigator.share({ title, text });
        else await navigator.clipboard.writeText(text);
      } catch {
        /* user dismissed the sheet */
      }
    }
  };

  return (
    <StoryShell
      count={slides.length}
      label={(i) => slides[i].headline}
      onClose={onClose}
      haptic={haptic}
      corner={() => (
        <Pressable data-no-drag onClick={share} className="press92 hit" aria-label={t('Share this report')} style={{ width: 40, height: 40, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', pointerEvents: 'auto' }}>
              <svg width="20" height="20" style={{ fill: 'none', stroke: '#fff', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                <path d="M10 13V3M6.5 6.5L10 3l3.5 3.5M4 12v4.5h12V12" />
              </svg>
            </Pressable>
      )}
      // One dark, quiet backdrop for every slide; only a soft glow takes the
      // slide's colour, so a year in review doesn't look like a slot machine.
      // The colour eases from slide to slide rather than jumping.
      backdrop={(i) => (
        <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', color: `var(--${slides[i].color})`, transition: 'color .9s ease' }}>
          <div style={{ position: 'absolute', width: '120vw', height: '120vw', maxWidth: 620, maxHeight: 620, left: '50%', top: '38%', marginLeft: 'min(-60vw, -310px)', marginTop: 'min(-60vw, -310px)', borderRadius: '50%', background: 'radial-gradient(circle, currentColor 0%, transparent 62%)', opacity: 0.26, animation: 'storyGlowA 11s ease-in-out infinite' }} />
          <div style={{ position: 'absolute', width: '90vw', height: '90vw', maxWidth: 460, maxHeight: 460, left: '50%', top: '62%', marginLeft: 'min(-45vw, -230px)', marginTop: 'min(-45vw, -230px)', borderRadius: '50%', background: 'radial-gradient(circle, currentColor 0%, transparent 60%)', opacity: 0.14, animation: 'storyGlowB 14s ease-in-out infinite' }} />
        </div>
      )}
    >
      {(i) => {
        const slide = slides[i];
        const color = `var(--${slide.color})`;
        const isEnd = slide.key === 'intro' || slide.key === 'outro';
        return (
          <>
          {isEnd ? <Orbiting color={color} icon={slide.icon} burst={slide.key === 'outro'} /> : (
            <span style={{ animation: 'storyPop .7s cubic-bezier(.3,1.5,.5,1) .05s both' }}>
              <DrawRing size={66} color={color} delay={0.1}>
                <Glyph name={slide.icon} size={26} color="#f0f0f3" sw={1.7} />
              </DrawRing>
            </span>
          )}
          <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'rgba(240,240,243,.72)', marginTop: 18, animation: 'storyRise .55s cubic-bezier(.2,.8,.2,1) .18s both' }}>
            {isEnd ? (
              <span className="display" style={{ display: 'block', fontSize: 'var(--t-large)', lineHeight: 1.08, color: '#f0f0f3', fontWeight: 400 }}>
                <RisingWords text={slide.headline} delay={0.2} step={0.09} />
              </span>
            ) : (
              slide.headline
            )}
          </div>
          {slide.value && (
            <>
              <div className="display" style={{ fontSize: slide.value.length > 9 ? 'var(--t-hero)' : 'var(--t-hero2)', lineHeight: 1, margin: '14px 0 4px', overflowWrap: 'anywhere', textShadow: '0 0 40px rgba(255,255,255,.12)' }}>
                <BigValue text={slide.value} delay={0.3} />
              </div>
              <div aria-hidden style={{ width: 54, height: 3, borderRadius: 9, background: color, margin: '14px auto 14px', transformOrigin: 'center', animation: 'storyUnderline .7s cubic-bezier(.2,.8,.2,1) .7s both' }} />
            </>
          )}
          <div style={{ fontSize: 'var(--t-callout)', color: 'rgba(240,240,243,.82)', lineHeight: 1.5, marginTop: slide.value ? 0 : 14, maxWidth: 300, animation: `storyRise .6s cubic-bezier(.2,.8,.2,1) ${slide.value ? 0.85 : 0.5}s both` }}>{slide.caption}</div>
          </>
        );
      }}
    </StoryShell>
  );
}
