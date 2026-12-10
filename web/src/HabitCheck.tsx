import { useStore } from './store';
import { useTickPop } from './lib/tickPop';
import { skinOf, lastSkin, type Skin } from './lib/skins';

/** The theme the app is wearing (lib/skins.ts), as App.tsx works it out. */
export function useSkin(): Skin {
  const { state } = useStore();
  return skinOf(state?.profile.skin ?? lastSkin());
}

const TICK = 'M4 9l3.2 3.2L13.5 5.5';

/**
 * A habit's tick box, drawn the way the theme draws it: a filled circle
 * (Classic, Calm), [x] (Terminal), a heart (Kawaii) or a pen-drawn box
 * (Notebook, Chalkboard). Pass `skin` to draw a particular theme's, as the
 * theme picker does.
 */
export function HabitCheck({ done, skin: forced }: { done: boolean; skin?: Skin }) {
  const current = useSkin();
  const skin = forced || current;
  const n = useTickPop(done);
  // Each tick remounts the mark with a bounce and sends a ring and sparks out
  // of it, the way a heart does when it's liked. Loading a done habit doesn't.
  return (
    <span style={{ position: 'relative', flex: 'none', display: 'inline-flex' }}>
      <span key={n} className={n ? 'tick-bounce' : undefined} style={{ display: 'inline-flex' }}>
        <Mark done={done} skin={skin} />
      </span>
      {n > 0 && (
        <span key={`b${n}`} className="tick-burst" aria-hidden>
          {SPARKS.map((a) => (
            <i key={a} style={{ ['--a' as string]: `${a}deg` }} />
          ))}
        </span>
      )}
    </span>
  );
}

const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * The big mark that pops up over a habit's row when it's ticked and floats
 * away, like the heart on a double-tapped post. Put it inside the row, which
 * needs position: relative.
 */
export function LikePop({ done }: { done: boolean }) {
  const skin = useSkin();
  const n = useTickPop(done);
  if (!n) return null;
  return (
    <span key={n} className="like-pop" aria-hidden>
      {skin.check === 'brackets' ? (
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--t-large)', fontWeight: 700, color: 'var(--indigo)', direction: 'ltr' }}>[x]</span>
      ) : skin.check === 'heart' ? (
        <svg width="56" height="50" viewBox="0 0 20 18" style={{ display: 'block' }}>
          <path d={HEART} style={{ fill: 'var(--indigo)' }} />
        </svg>
      ) : skin.check === 'hand' ? (
        <svg width="56" height="56" viewBox="0 0 20 20" style={{ display: 'block', overflow: 'visible' }}>
          <path d="M3.5 10.5L8.5 16L18 2.5" style={{ fill: 'none', stroke: skin.id === 'notebook' ? 'var(--danger)' : 'var(--indigo)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
        </svg>
      ) : (
        <span style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--indigo)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <svg width="28" height="28" viewBox="0 0 18 18" style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
            <path d={TICK} />
          </svg>
        </span>
      )}
    </span>
  );
}

const HEART = 'M10 16.2C4 11.6 1.5 8.9 1.5 5.7 1.5 3.3 3.4 1.5 5.6 1.5c1.8 0 3.3 1 4.4 2.5 1.1-1.5 2.6-2.5 4.4-2.5 2.2 0 4.1 1.8 4.1 4.2 0 3.2-2.5 5.9-8.5 10.5z';

function Mark({ done, skin }: { done: boolean; skin: Skin }) {
  const pop = { transition: 'transform .3s cubic-bezier(.34,1.56,.64,1), opacity .2s', transform: done ? 'scale(1)' : 'scale(.3)', opacity: done ? 1 : 0 };

  if (skin.check === 'brackets')
    return (
      <span aria-hidden style={{ flex: 'none', width: 30, textAlign: 'center', fontFamily: 'var(--font-mono)', fontSize: 'var(--t-sub)', fontWeight: 700, color: done ? 'var(--indigo)' : 'var(--text3)', transition: 'color .2s', direction: 'ltr' }}>
        {done ? '[x]' : '[ ]'}
      </span>
    );

  if (skin.check === 'heart')
    return (
      <svg width="27" height="25" viewBox="0 0 20 18" aria-hidden style={{ flex: 'none', overflow: 'visible' }}>
        <path
          d={HEART}
          style={{ fill: done ? 'var(--indigo)' : 'transparent', stroke: 'var(--indigo)', strokeWidth: 1.8, strokeLinejoin: 'round', transition: 'fill .25s', transformOrigin: 'center', transformBox: 'fill-box', transform: done ? 'scale(1)' : 'scale(.92)' }}
        />
      </svg>
    );

  if (skin.check === 'hand')
    // A box drawn by hand, a little crooked, and a tick that overshoots it.
    // Notebook ticks in red pen, Chalkboard in yellow chalk.
    return (
      <svg width="26" height="26" viewBox="0 0 20 20" aria-hidden style={{ flex: 'none', overflow: 'visible' }}>
        <path d="M3 4.5Q9.5 2.6 16 3.6Q17 10 16.2 16.4Q9.6 17.4 3.6 16.6Q2.4 10.2 3 4.5Z" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', opacity: 0.85 }} />
        <path d="M5.5 10L9 14.2L18.5 1.8" style={{ fill: 'none', stroke: skin.id === 'notebook' ? 'var(--danger)' : 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', ...pop }} />
      </svg>
    );

  return (
    <div
      style={{
        width: 26,
        height: 26,
        borderRadius: '50%',
        flex: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'background .25s, border-color .25s',
        border: `1.5px solid ${done ? 'var(--indigo)' : 'var(--text3)'}`,
        background: done ? 'var(--indigo)' : 'transparent',
      }}
    >
      <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ fill: 'none', stroke: 'var(--surface)', strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round', ...pop }}>
        <path d={TICK} />
      </svg>
    </div>
  );
}
