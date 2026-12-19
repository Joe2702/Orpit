import React, { useEffect, useMemo, useState } from 'react';
import { Pressable } from '../Pressable';
import { Glyph } from '../lib/appIcons';
import { BigValue, RisingWords } from '../Motion';
import { Orbiting, StoryShell } from '../StoryShell';
import { buildRecap, type Recap } from '../lib/recap';
import { CARD_H, CARD_W, drawRecapCard } from '../lib/recapCard';
import { drawSlide, slideGround, slideTitle, type SlideKey } from '../lib/recapSlide';
import { canShareFiles, shareRecap, type ShareTarget } from '../lib/recapShare';
import { skipMessage } from '../lib/reflection';
import { dotHex, fontCss, inkHex, loadPageFonts, paperHex } from '../lib/pages';
import { money0 } from '../lib/format';
import { date, num, t, tData, tn } from '../i18n';
import type { AppState, PageMeta } from '../types';

// The monthly recap, played as a story: one thing about the month a slide,
// each on a colour of its own, and at the end the picture with all of it on,
// to share. The numbers are lib/recap.ts's, the picture is lib/recapCard.ts's.

const SOFT = 'rgba(255,255,255,.84)';

/** What there is to show: a part of the month with nothing behind it has no slide. */
export function recapSlides(r: Recap): SlideKey[] {
  const on: [SlideKey, unknown][] = [
    ['intro', true],
    ['steps', r.steps],
    ['crowd', r.steps],
    ['money', r.money],
    ['top', r.money?.topCat],
    ['habits', r.habits.length],
    ['note', r.note],
    ['reflect', r.reflections.days],
    ['card', true],
  ];
  return on.filter(([, has]) => has).map(([k]) => k);
}

const rise = (delay: number): React.CSSProperties => ({ animation: `storyRise .6s cubic-bezier(.2,.8,.2,1) ${delay}s both` });

const Kicker = ({ children }: { children: React.ReactNode }) => (
  <div style={{ fontSize: 'var(--t-title2)', fontWeight: 600, color: '#fff', ...rise(0.15) }}>{children}</div>
);
const Line = ({ children, delay = 0.9 }: { children: React.ReactNode; delay?: number }) => (
  <div style={{ fontSize: 'var(--t-title3)', fontWeight: 500, lineHeight: 1.4, color: SOFT, maxWidth: 320, ...rise(delay) }}>{children}</div>
);
const Big = ({ text }: { text: string }) => {
  const long = text.length > 8;
  return (
    <div className="display" style={{ fontSize: long ? 'min(var(--t-hero), 16vw)' : 'min(var(--t-hero2), 22vw)', lineHeight: 1.05, color: '#fff', margin: '16px 0', overflowWrap: 'anywhere' }}>
      <BigValue text={text} delay={0.35} />
    </div>
  );
};

/** A ring filled as far as `frac`, drawing itself. */
function Arc({ frac, children }: { frac: number; children: React.ReactNode }) {
  const R = 92;
  const all = 2 * Math.PI * R;
  const on = all * Math.max(0.01, Math.min(1, frac));
  return (
    <div style={{ position: 'relative', width: 208, height: 208, margin: '24px 0', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width="208" height="208" viewBox="0 0 208 208" aria-hidden style={{ position: 'absolute', inset: 0, transform: 'rotate(-90deg)' }}>
        <circle cx="104" cy="104" r={R} fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="16" />
        <circle cx="104" cy="104" r={R} fill="none" stroke="#fff" strokeWidth="16" strokeLinecap="round" strokeDasharray={`${on} ${all}`} style={{ ['--ring' as string]: on, animation: 'ringDraw 1.4s cubic-bezier(.65,0,.35,1) .4s both' } as React.CSSProperties} />
      </svg>
      {children}
    </div>
  );
}

/** A hundred people, the ones you walked more than lit up, and you among them. */
function Crowd({ percentile }: { percentile: number }) {
  return (
    <div aria-hidden style={{ display: 'grid', gridTemplateColumns: 'repeat(10, 16px)', gap: 8, margin: '32px 0' }}>
      {Array.from({ length: 100 }, (_, k) => {
        // Filled from the bottom row up.
        const n = 99 - k;
        const you = n === percentile;
        return (
          <span
            key={k}
            style={{
              width: 16, height: 16, borderRadius: '50%', background: you ? '#ffd27a' : n < percentile ? '#fff' : 'rgba(255,255,255,.24)',
              boxShadow: you ? '0 0 0 4px rgba(255,210,122,.4)' : undefined, animation: `storyPop .5s ease ${0.3 + n * 0.012}s both`,
            }}
          />
        );
      })}
    </div>
  );
}

// Where the big orbit and the light behind it sit, slide by slide: they travel
// from one to the next while the colour changes under them.
const PLACES = [[-18, -22], [26, 14], [-30, 24], [22, -28], [-24, 4], [30, 30], [0, -34]];

function Sky({ k, i }: { k: SlideKey; i: number }) {
  const [x, y] = PLACES[i % PLACES.length];
  const ring = (size: number, spin: string, dot: number, colour: string) => (
    <div style={{ position: 'absolute', left: '50%', top: '50%', width: size, height: size, margin: -size / 2, borderRadius: '50%', border: '2px solid rgba(255,255,255,.16)', animation: `storyOrbit ${spin} linear infinite` }}>
      <span style={{ position: 'absolute', top: -dot / 2, left: '50%', marginLeft: -dot / 2, width: dot, height: dot, borderRadius: '50%', background: colour }} />
    </div>
  );
  return (
    <div aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', background: slideGround(k), transition: 'background-color .7s ease' }}>
      <div style={{ position: 'absolute', inset: 0, transform: `translate(${x}%, ${y}%)`, transition: 'transform 1.1s cubic-bezier(.3,.9,.3,1)' }}>
        <div style={{ position: 'absolute', left: '50%', top: '50%', width: 560, height: 560, margin: -280, borderRadius: '50%', background: 'radial-gradient(circle, rgba(255,255,255,.2), transparent 66%)' }} />
        {ring(420, '26s', 22, 'rgba(255,210,122,.4)')}
        {ring(680, '44s', 14, 'rgba(255,255,255,.3)')}
      </div>
    </div>
  );
}

/**
 * `desktop`: on the website there's no phone to open a story on, so the
 * picture is saved, or shared where the computer can. `count` is told of what
 * the usage numbers want to know.
 */
export function RecapStory({ state, year, month, desktop = false, haptic, count, onClose }: {
  state: AppState; year: number; month: number; desktop?: boolean; haptic?: (ms?: number) => void; count?: (what: 'report_view' | 'recap_share') => void; onClose: () => void;
}) {
  // As it stood on opening: a sync halfway through doesn't reshuffle the slides.
  const [r] = useState(() => buildRecap(state, year, month));
  const slides = useMemo(() => recapSlides(r), [r]);
  const page = r.note ? (state.pages || []).find((p) => p.day === r.note!.day) : undefined;
  const when = date(new Date(year, month, 15), { month: 'long', year: 'numeric' });

  const [png, setPng] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  useEffect(() => {
    count?.('report_view');
    if (page) loadPageFonts(page.typeface);
    let alive = true;
    // Ready long before the last slide, but not while the first is opening.
    const id = setTimeout(() => {
      drawRecapCard(r)
        .then((url) => alive && setPng(url))
        .catch(() => alive && setSaid(t('Couldn’t draw the card. Try again.')));
    }, 600);
    return () => {
      alive = false;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** The whole month's picture, or one slide's own. */
  const send = async (target: ShareTarget, k: SlideKey = 'card') => {
    if (busy || (k === 'card' && !png)) return;
    haptic?.();
    setBusy(true);
    setSaid('');
    try {
      const picture = k === 'card' ? png! : await drawSlide(r, k, page);
      const done = await shareRecap(target, picture, `Orpit ${k === 'card' ? 'recap' : k} ${year}-${String(month + 1).padStart(2, '0')}.png`);
      if (done !== 'cancelled') count?.('recap_share');
      if (done === 'saved') setSaid(t('Saved the card'));
    } catch {
      setSaid(t('Couldn’t open the share sheet. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const btn: React.CSSProperties = { minHeight: 52, padding: '0 20px', borderRadius: 'var(--r-pill)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-headline)', fontWeight: 600, cursor: png ? 'pointer' : 'default', opacity: png && !busy ? 1 : 0.5 };

  return (
    <StoryShell
      count={slides.length}
      label={(i) => slideTitle(slides[i])}
      onClose={onClose}
      haptic={haptic}
      ending="stay"
      hint={!desktop}
      hold={busy}
      pad={(i) => (slides[i] === 'card' ? '8px 24px 16px' : undefined)}
      backdrop={(i) => <Sky k={slides[i]} i={i} />}
      showClose
      overlay={(i) =>
        slides[i] === 'intro' ? null : slides[i] !== 'card' ? (
          <div style={{ position: 'relative', zIndex: 3, padding: '0 24px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <Pressable data-no-drag onClick={() => void send(desktop ? 'save' : 'more', slides[i])} aria-disabled={busy || undefined} className="press96" style={{ ...btn, minHeight: 48, background: 'rgba(255,255,255,.16)', color: '#fff', cursor: 'pointer', opacity: busy ? 0.5 : 1 }}>
              {!desktop && <Glyph name="share" size={20} color="#fff" />}
              {desktop ? t('Save picture') : t('Share')}
            </Pressable>
            <div role="status" style={{ minHeight: 20, marginTop: 8, textAlign: 'center', fontSize: 'var(--t-foot)', color: SOFT }}>{said}</div>
          </div>
        ) : (
          <div style={{ position: 'relative', zIndex: 3, padding: '0 24px 16px', ...rise(0.3) }}>
            <div data-no-drag style={{ display: 'flex', gap: 8, maxWidth: 420, marginInline: 'auto' }}>
              <Pressable onClick={() => void send(desktop ? 'save' : 'story')} aria-disabled={!png || busy || undefined} className="press96" style={{ ...btn, flex: 1, background: '#fff', color: '#1f2024' }}>
                {desktop ? t('Save picture') : t('Share to my story')}
              </Pressable>
              {(!desktop || canShareFiles()) && <Pressable onClick={() => void send('more')} aria-disabled={!png || busy || undefined} className="press96" style={{ ...btn, background: 'rgba(255,255,255,.16)', color: '#fff' }}>
                <Glyph name="share" size={20} color="#fff" />
                {desktop ? t('Share') : t('More')}
              </Pressable>}
            </div>
            <div role="status" style={{ minHeight: 20, marginTop: 8, textAlign: 'center', fontSize: 'var(--t-foot)', color: SOFT }}>{said}</div>
          </div>
        )
      }
    >
      {(i) => <Slide k={slides[i]} r={r} when={when} page={page} png={png} title={slideTitle(slides[i])} />}
    </StoryShell>
  );
}

function Slide({ k, r, when, page, png, title }: { k: SlideKey; r: Recap; when: string; page?: PageMeta; png: string | null; title: string }) {
  if (k === 'intro')
    return (
      <>
        <Orbiting color="#ffd27a" icon="planet" burst />
        <div style={{ height: 24 }} />
        <Kicker>{title}</Kicker>
        <div className="display" style={{ fontSize: 'min(var(--t-hero), 16vw)', lineHeight: 1.08, color: '#fff', margin: '8px 0 16px' }}>
          <RisingWords text={when} delay={0.35} step={0.14} />
        </div>
        <Line>{t('Let’s look back.')}</Line>
      </>
    );
  if (k === 'steps')
    return (
      <>
        <Kicker>{title}</Kicker>
        <Big text={num(r.steps!.total)} />
        <Line>{tn(r.steps!.avg, 'one a day on average', '{n} a day on average')}</Line>
      </>
    );
  if (k === 'crowd')
    return (
      <>
        <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.15, color: '#fff', maxWidth: 320 }}>
          <RisingWords text={t('You walked more than about {pct}% of people', { pct: r.steps!.percentile })} delay={0.15} />
        </div>
        <Crowd percentile={r.steps!.percentile} />
        <div style={{ fontSize: 'var(--t-cap)', lineHeight: 1.5, color: SOFT, maxWidth: 300, ...rise(1.4) }}>{t('Estimate: your average day against 717,000 people’s phones (Althoff et al., Nature, 2017).')}</div>
      </>
    );
  if (k === 'money')
    return (
      <>
        <Kicker>{title}</Kicker>
        <Big text={money0(r.money!.spent)} />
        <Line>{when}</Line>
      </>
    );
  if (k === 'top') {
    const frac = r.money!.topAmount / r.money!.spent;
    return (
      <>
        <Kicker>{title}</Kicker>
        <div className="display" style={{ fontSize: 'min(var(--t-hero), 16vw)', lineHeight: 1.1, color: '#fff', marginTop: 8, overflowWrap: 'anywhere' }}>
          <RisingWords text={tData(r.money!.topCat!)} delay={0.3} />
        </div>
        <Arc frac={frac}>
          <span className="display" style={{ fontSize: 'var(--t-large)', color: '#fff' }}>
            <BigValue text={t('{n}%', { n: Math.round(frac * 100) })} delay={0.5} />
          </span>
        </Arc>
        <Line>{money0(r.money!.topAmount)}</Line>
      </>
    );
  }
  if (k === 'habits') {
    const rows = r.habits.slice(0, 5);
    const more = r.habits.length - rows.length;
    return (
      <div style={{ width: '100%', maxWidth: 360 }}>
        <div className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.15, color: '#fff', marginBottom: 32 }}>
          <RisingWords text={title} delay={0.15} />
        </div>
        {rows.map((h, n) => (
          <div key={h.id} style={{ marginBottom: 20, textAlign: 'start', ...rise(0.35 + n * 0.14) }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, fontSize: 'var(--t-title3)', fontWeight: 600, color: '#fff', marginBottom: 8 }}>
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tData(h.name)}</span>
              <span>{t('{n}%', { n: h.pct })}</span>
            </div>
            <div style={{ height: 12, borderRadius: 'var(--r-pill)', background: 'rgba(255,255,255,.2)', overflow: 'hidden' }}>
              <div style={{ width: `${h.pct}%`, height: '100%', borderRadius: 'var(--r-pill)', background: '#fff', transformOrigin: document.dir === 'rtl' ? 'right' : 'left', animation: `storyBar 1s cubic-bezier(.2,.8,.2,1) ${0.5 + n * 0.14}s both` }} />
            </div>
          </div>
        ))}
        {more > 0 && <Line delay={1.2}>{tn(more, 'and one more habit', 'and {n} more habits')}</Line>}
      </div>
    );
  }
  if (k === 'note') {
    const look = page ?? { typeface: 'serif', ink: 'ink', paper: 'white' };
    return (
      <>
        <Kicker>{title}</Kicker>
        <div style={{ width: '100%', maxWidth: 320, margin: '32px 0', animation: 'storyPop .8s cubic-bezier(.3,1.3,.5,1) .3s both' }}>
          <div
            dir="auto"
            style={{
              transform: 'rotate(-3deg)', padding: '32px 24px', borderRadius: 'var(--r-lg)', textAlign: 'start', boxShadow: '0 24px 48px -16px rgba(0,0,0,.5)',
              backgroundColor: paperHex(look.paper), backgroundImage: `radial-gradient(circle, ${dotHex(look.paper)} 1.1px, transparent 1.5px)`, backgroundSize: '22px 22px',
              color: inkHex(look.ink), fontFamily: fontCss(look.typeface), fontSize: 'var(--t-title2)', lineHeight: 1.5, overflowWrap: 'anywhere',
            }}
          >
            {r.note!.preview}
          </div>
        </div>
        <Line>{t('{date} · {words}', { date: date(new Date(`${r.note!.day}T12:00:00`), { month: 'long', day: 'numeric' }), words: tn(r.note!.words, 'one word', '{n} words') })}</Line>
      </>
    );
  }
  if (k === 'reflect') {
    const c = r.reflections;
    return (
      <>
        <Kicker>{title}</Kicker>
        <Arc frac={c.written / c.days}>
          <span dir="ltr" className="display" style={{ fontSize: 'var(--t-large)', color: '#fff' }}>
            <BigValue text={`${num(c.written)}/${num(c.days)}`} delay={0.5} />
          </span>
        </Arc>
        <Line>{tn(c.skipped, 'Skipped one day of {days}', 'Skipped {n} days of {days}', { days: c.days })}</Line>
        <div style={{ height: 8 }} />
        <Line delay={1.2}>{skipMessage(c)}</Line>
      </>
    );
  }
  // The picture itself. Everything on it has just been said, slide by slide.
  return png ? (
    <img src={png} alt={title} width={CARD_W} height={CARD_H} style={{ width: 'auto', height: 'auto', maxWidth: '100%', maxHeight: '100%', borderRadius: 'var(--r-lg)', boxShadow: '0 24px 56px -16px rgba(0,0,0,.6)', animation: 'storyPop .7s cubic-bezier(.3,1.2,.5,1) both' }} />
  ) : (
    <div className="skeleton" style={{ height: '100%', aspectRatio: `${CARD_W} / ${CARD_H}`, maxWidth: '100%', borderRadius: 'var(--r-lg)' }} />
  );
}
