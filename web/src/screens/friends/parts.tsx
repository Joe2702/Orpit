import React from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { Avatar, BackButton, Pressable, Skeleton, toggleKnob, toggleTrack } from '../../ui';
import { IconChevron } from '../../icons';
import { useLive } from '../../lib/live';
import { useUnsaved } from '../../lib/unsaved';
import { date, num, t } from '../../i18n';

// The pieces the friends, partner and shared notes pages are made of.

export const card: React.CSSProperties = { background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-lg) * var(--sq))', boxShadow: 'var(--shadow)', overflow: 'hidden' };
export const small: React.CSSProperties = { fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5 };
export const field: React.CSSProperties = { width: '100%', minWidth: 0, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-body)', color: 'var(--text)', outline: 'none' };

/** Asked for again on every opening, and shown as they were meanwhile (lib/live). */
export const useFriends = () => useLive('friends', api.friends);
export const useNews = (on = true) => useLive(on ? 'news' : null, api.friendNews);
export const useBoard = (days: 7 | 30) => useLive(`board:${days}`, () => api.friendsBoard(days));
export const usePartner = (every = 0) => useLive('partner', api.partner, every);
export const useSharedNotes = (on = true) => useLive(on ? 'notes' : null, () => api.sharedNotes().then((r) => r.notes));

export function Page({ title, end, children }: { title: string; end?: React.ReactNode; children: React.ReactNode }) {
  const { back } = useStore();
  return (
    <div style={{ padding: '8px 20px 32px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <BackButton onClick={back} />
        <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-large)', lineHeight: 1.1, color: 'var(--text)' }}>{title}</div>
        {end}
      </div>
      {children}
    </div>
  );
}

/** A round button in a page's header, the size of Back. */
export function RoundButton({ label, onClick, tip, children }: { label: string; onClick: () => void; tip?: string; children: React.ReactNode }) {
  return (
    <Pressable aria-label={label} data-tip={tip} onClick={onClick} className="press92 hit" style={{ width: 38, height: 38, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', background: 'var(--surface)', border: '1px solid var(--border)', color: 'var(--text)' }}>
      {children}
    </Pressable>
  );
}

export function BigButton({ children, onClick, kind = 'main', busy, off }: { children: React.ReactNode; onClick: () => void; kind?: 'main' | 'soft' | 'danger'; busy?: boolean; off?: boolean }) {
  const col = kind === 'danger' ? 'var(--danger)' : 'var(--indigo)';
  return (
    <Pressable
      block
      onClick={busy || off ? undefined : onClick}
      aria-disabled={off || undefined}
      aria-busy={busy || undefined}
      className={off ? undefined : 'press99'}
      style={{
        minHeight: 50, padding: '8px 16px', borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-body)', fontWeight: 600, textAlign: 'center',
        cursor: off ? 'default' : 'pointer', opacity: off || busy ? 0.5 : 1,
        background: kind === 'main' ? col : `color-mix(in srgb, ${col} 12%, var(--surface))`, color: kind === 'main' ? 'var(--on-accent)' : col,
      }}
    >
      {children}
    </Pressable>
  );
}

/** A small button at the end of a row. */
export function Pill({ children, onClick, kind = 'main', busy, label }: { children: React.ReactNode; onClick?: () => void; kind?: 'main' | 'soft' | 'plain'; busy?: boolean; label?: string }) {
  const look: React.CSSProperties = { flex: 'none', minHeight: 34, padding: '4px 16px', borderRadius: 'var(--r-pill)', display: 'inline-flex', alignItems: 'center', fontSize: 'var(--t-foot)', fontWeight: 600, whiteSpace: 'nowrap' };
  if (!onClick) return <span style={{ ...look, padding: 0, color: 'var(--text2)' }}>{children}</span>;
  return (
    <Pressable
      onClick={busy ? undefined : onClick}
      aria-label={label}
      aria-busy={busy || undefined}
      className="press92 hit"
      style={{ ...look, cursor: 'pointer', opacity: busy ? 0.6 : 1, background: kind === 'main' ? 'var(--indigo)' : kind === 'soft' ? 'color-mix(in srgb, var(--indigo) 12%, transparent)' : 'transparent', color: kind === 'main' ? 'var(--on-accent)' : kind === 'soft' ? 'var(--indigo)' : 'var(--text2)' }}
    >
      {children}
    </Pressable>
  );
}

export function Count({ n }: { n: number }) {
  return n > 0 ? (
    <span style={{ minWidth: 22, height: 22, padding: '0 8px', borderRadius: 'var(--r-pill)', background: 'var(--danger)', color: '#fff', fontSize: 'var(--t-foot)', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>{num(n)}</span>
  ) : null;
}

/** A row of a card: a picture, a line or two, and something at the end. Opens something when it has an onClick. */
export function Line({ icon, title, note, end, onClick, last, danger, tip }: { icon?: React.ReactNode; title: React.ReactNode; note?: React.ReactNode; end?: React.ReactNode; onClick?: () => void; last?: boolean; danger?: boolean; tip?: string }) {
  const look: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', minHeight: 56, borderBottom: last ? 'none' : '1px solid var(--hairline)' };
  const inside = (
    <>
      {icon}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div dir="auto" className="own-line" style={{ fontSize: 'var(--t-body)', color: danger ? 'var(--danger)' : 'var(--text)' }}>{title}</div>
        {note != null && note !== '' && <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{note}</div>}
      </div>
      {end}
      {onClick && !danger && <IconChevron />}
    </>
  );
  return onClick ? (
    <Pressable block data-tip={tip} onClick={onClick} className="pressRow" style={{ ...look, cursor: 'pointer' }}>{inside}</Pressable>
  ) : (
    <div data-tip={tip} style={look}>{inside}</div>
  );
}

/** The rows of a card while they're on their way, in their real shape. */
export function Waiting({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" style={{ ...card, marginBottom: 24 }}>
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{t('Loading…')}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: i === rows - 1 ? 'none' : '1px solid var(--hairline)' }}>
          <Skeleton w={48} h={48} r="50%" />
          <div style={{ flex: 1 }}>
            <Skeleton w="45%" h={14} />
            <Skeleton w="65%" h={12} style={{ marginTop: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Couldn't be asked for: why, and trying again. */
export function Failed({ why, again }: { why: string; again: () => void }) {
  return (
    <div style={{ ...card, padding: 20, textAlign: 'center', marginBottom: 24 }}>
      <div style={{ ...small, marginBottom: 8 }}>{why}</div>
      <Pill kind="soft" onClick={again}>{t('Try again')}</Pill>
    </div>
  );
}

/** What a page says before there's anything on it. */
export function Hello({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div style={{ textAlign: 'center', padding: '12px 8px 20px' }}>
      <span aria-hidden style={{ width: 64, height: 64, margin: '0 auto 16px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--indigo)', background: 'color-mix(in srgb, var(--indigo) 12%, transparent)' }}>{icon}</span>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', marginBottom: 8 }}>{title}</div>
      <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.5 }}>{children}</div>
    </div>
  );
}

export const Face = ({ who, size = 44 }: { who: { name: string; avatar: string | null }; size?: number }) => <Avatar name={who.name} src={who.avatar} size={size} />;
export const IconSpot = ({ children }: { children: React.ReactNode }) => <span style={{ width: 28, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{children}</span>;

/** An on/off row: what it is, what it means, and its switch. */
export function SwitchRow({ icon, title, note, on, onChange, last }: { icon?: React.ReactNode; title: string; note?: string; on: boolean; onChange: (on: boolean) => void; last?: boolean }) {
  return (
    <Line
      icon={icon}
      title={title}
      note={note}
      last={last}
      end={
        <Pressable className="hit" role="switch" aria-checked={on} aria-label={title} onClick={() => onChange(!on)} style={toggleTrack(on)}>
          <div style={toggleKnob(on)} />
        </Pressable>
      }
    />
  );
}

/** One message or reply. `tag` is what it's about; `name` who wrote it, where there's more than one it could be. */
export function Bubble({ body, mine, ts, tag, name, onClick }: { body: string; mine: boolean; ts: number; tag?: string; name?: string; onClick?: () => void }) {
  const look: React.CSSProperties = {
    maxWidth: '82%', textAlign: 'start', padding: '8px 16px', borderRadius: 'calc(var(--r-lg) * var(--sq))',
    background: mine ? 'var(--indigo)' : 'var(--surface)', color: mine ? 'var(--on-accent)' : 'var(--text)', border: mine ? 'none' : '1px solid var(--border)',
    borderEndEndRadius: mine ? 'var(--r-sm)' : undefined, borderEndStartRadius: mine ? undefined : 'var(--r-sm)',
  };
  const inside = (
    <>
      {(tag || name) && <span style={{ display: 'block', fontSize: 'var(--t-cap)', fontWeight: 700, opacity: 0.75, marginBottom: 2 }}>{[name, tag].filter(Boolean).join(' · ')}</span>}
      <span dir="auto" style={{ display: 'block', fontSize: 'var(--t-sub)', lineHeight: 1.45, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{body}</span>
      <span style={{ display: 'block', fontSize: 'var(--t-cap2)', opacity: 0.7, marginTop: 2, textAlign: 'end' }}>{date(ts, { hour: 'numeric', minute: '2-digit' })}</span>
    </>
  );
  return (
    <div style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
      {onClick ? <Pressable onClick={onClick} className="press99" style={{ ...look, cursor: 'pointer' }}>{inside}</Pressable> : <div style={look}>{inside}</div>}
    </div>
  );
}

/** Messages in the order they came, with the day between days. */
export function Talk<T extends { id: string; ts: number }>({ list, draw }: { list: T[]; draw: (m: T) => React.ReactNode }) {
  let last = '';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {list.map((m) => {
        const day = date(m.ts, { weekday: 'long', month: 'short', day: 'numeric' });
        const first = day !== last;
        last = day;
        return (
          <React.Fragment key={m.id}>
            {first && <div style={{ textAlign: 'center', fontSize: 'var(--t-cap)', fontWeight: 600, color: 'var(--text2)', margin: '8px 0 2px' }}>{day}</div>}
            {draw(m)}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** Where a message is written. It keeps what's typed until it has gone. */
export function Composer({ placeholder, send, max = 500 }: { placeholder: string; send: (body: string) => Promise<boolean>; max?: number }) {
  const { haptic } = useStore();
  const [text, setText] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  useUnsaved([text]);
  const ready = !!text.trim() && !busy;
  const area = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const a = area.current;
    if (!a) return;
    a.style.height = '0px';
    a.style.height = `${Math.min(120, Math.max(48, a.scrollHeight + 2))}px`;
  }, [text]);
  const go = async () => {
    if (!ready) return;
    haptic();
    setBusy(true);
    if (await send(text.trim())) setText('');
    setBusy(false);
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
      <textarea
        ref={area}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        dir={text ? 'auto' : undefined}
        maxLength={max}
        rows={1}
        style={{ ...field, flex: 1, height: 48, padding: '12px 16px', background: 'var(--surface)', fontSize: 'var(--t-callout)', lineHeight: 1.4, resize: 'none', fontFamily: 'inherit' }}
      />
      <Pressable onClick={ready ? () => void go() : undefined} aria-label={t('Send')} aria-disabled={!ready || undefined} aria-busy={busy || undefined} className={ready ? 'press92' : undefined} style={{ width: 48, height: 48, borderRadius: '50%', flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: ready ? 'pointer' : 'default', background: 'var(--indigo)', opacity: ready ? 1 : 0.4 }}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'var(--on-accent)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M10 16V4M5 9l5-5 5 5" /></svg>
      </Pressable>
    </div>
  );
}
