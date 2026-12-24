import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';
import { t, isRTL } from '../i18n';
import { useStore } from '../store';
import { discardQuestion } from '@core/lib/unsaved';
import { PICK_COLORS } from '@core/lib/palette';
import type { Area } from '@core/lib/areas';
import { useTickPop } from '@core/lib/tickPop';
import { colorName } from '@core/lib/pages';

// The website's building blocks. Every overlay goes to <body> through a
// portal, closes on Esc and on a click outside, and gives focus back.

const portal = (node: React.ReactNode) => createPortal(node, document.body);

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Open overlays, newest last: only the top one keeps hold of Tab.
const traps: HTMLElement[] = [];

/**
 * While an overlay is open, Tab and Shift+Tab go round what's inside it and
 * never wander to the page behind; when it closes, focus goes back to what
 * opened it. `first` picks what to focus on opening (the overlay itself if
 * nothing is given).
 */
export function useFocusTrap(ref: React.RefObject<HTMLElement | null>, first?: () => HTMLElement | null | undefined) {
  // What had focus before the overlay existed, taken while it first renders:
  // by the time effects run, a field marked autoFocus inside it has already
  // taken focus, and that's not where it should go back to.
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  if (opener.current === undefined) opener.current = document.activeElement as HTMLElement | null;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const back = opener.current;
    traps.push(el);
    if (!el.contains(document.activeElement)) (first?.() || el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || traps[traps.length - 1] !== el) return;
      const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.getClientRects().length > 0);
      const active = document.activeElement as HTMLElement | null;
      if (!items.length) {
        e.preventDefault();
        el.focus();
        return;
      }
      const [head, tail] = [items[0], items[items.length - 1]];
      if (!el.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? tail : head).focus();
      } else if (e.shiftKey && (active === head || active === el)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && active === tail) {
        e.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      traps.splice(traps.indexOf(el), 1);
      if (back?.isConnected) back.focus?.();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

/** `box`: an overlay's own, so that with a question open over a form, Esc answers the question only. */
function useEsc(on: boolean, close: () => void, box?: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!on) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (box && traps[traps.length - 1] !== box.current) return;
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, [on, close, box]);
}

/**
 * How a form closes by a touch (outside it, Esc, the ×): with something typed
 * in it that isn't saved, only once they've said so. Cancel, Save and Delete
 * say it themselves.
 */
function useCloseByHand(unsaved: boolean, onClose: () => void): () => void {
  const { confirm } = useStore();
  const latest = useRef({ unsaved, onClose });
  latest.current = { unsaved, onClose };
  return useCallback(() => {
    if (!latest.current.unsaved) return latest.current.onClose();
    const q = discardQuestion();
    void confirm({ title: q.title, message: q.message, confirm: q.discard, cancel: q.keep, danger: true }).then((yes) => {
      if (yes) latest.current.onClose();
    });
  }, [confirm]);
}

export function Button({
  children,
  icon,
  kind,
  size,
  onClick,
  type = 'button',
  disabled,
  title,
  style,
  className = '',
  tour,
  tip,
}: {
  children?: React.ReactNode;
  icon?: IconName;
  kind?: 'primary' | 'ghost' | 'danger' | 'danger solid';
  size?: 'sm';
  onClick?: (e: React.MouseEvent) => void;
  type?: 'button' | 'submit';
  disabled?: boolean;
  title?: string;
  style?: React.CSSProperties;
  className?: string;
  /** What the quick tour calls it (layout/Tour.tsx). */
  tour?: string;
  /** What its page's tips call it (layout/tips.ts). */
  tip?: string;
}) {
  const only = icon && !children;
  return (
    <button
      data-tour={tour}
      data-tip={tip}
      type={type}
      className={`btn ${kind || ''} ${size || ''} ${only ? 'icon' : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={only ? title : undefined}
      style={style}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} />}
      {children}
    </button>
  );
}

/** A centred dialog: a form, a question, a list to pick from. */
export function Dialog({
  title,
  onClose,
  children,
  footer,
  wide,
  onSubmit,
  unsaved = false,
  ask,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
  onSubmit?: () => void;
  /** It holds something typed and not saved (lib/unsaved): ask before a touch closes it. */
  unsaved?: boolean;
  /** A question: small, over any form that's open, and starting on the button that changes nothing. */
  ask?: boolean;
}) {
  const box = useRef<HTMLFormElement>(null);
  const close = useCloseByHand(unsaved, onClose);
  useEsc(true, close, box);
  const titleId = useId();
  useFocusTrap(box, () => box.current?.querySelector<HTMLElement>(ask ? '.dialog-foot button' : 'input:not([type=checkbox]):not([disabled]), textarea, select'));
  return portal(
    <>
      <div className={`scrim${ask ? ' ask' : ''}`} onMouseDown={close} />
      <form
        ref={box}
        tabIndex={-1}
        className={`dialog${wide ? ' wide' : ''}${ask ? ' ask' : ''}`}
        role="dialog"
        aria-modal
        aria-labelledby={titleId}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.();
        }}
      >
        <div className="dialog-head">
          <div className="dialog-title" id={titleId}>{title}</div>
          <span className="spacer" />
          <Button icon="x" kind="ghost" size="sm" title={t('Close')} onClick={close} />
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </form>
    </>
  );
}

/** Save / Cancel, the way every form ends. */
export function FormFoot({ onCancel, saveLabel, busy, left }: { onCancel: () => void; saveLabel?: string; busy?: boolean; left?: React.ReactNode }) {
  return (
    <>
      {left}
      <span className="spacer" />
      <Button kind="ghost" onClick={onCancel}>
        {t('Cancel')}
      </Button>
      <Button kind="primary" type="submit" disabled={busy}>
        {saveLabel || t('Save')}
      </Button>
    </>
  );
}

/** A panel sliding in from the side: the details of one thing, beside the list it came from. */
export function Drawer({ title, sub, onClose, children, actions, wide, area, unsaved = false }: { title: React.ReactNode; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode; actions?: React.ReactNode; wide?: boolean; /** Whose colour its charts and marks take: it's outside the page, so it can't inherit it. */ area?: Area; unsaved?: boolean }) {
  const box = useRef<HTMLElement>(null);
  const close = useCloseByHand(unsaved, onClose);
  useEsc(true, close, box);
  useFocusTrap(box);
  return portal(
    <>
      <div className="scrim" style={{ background: 'color-mix(in srgb, var(--scrim) 50%, transparent)' }} onMouseDown={close} />
      <aside ref={box} data-area={area} tabIndex={-1} className={`drawer${wide ? ' wide' : ''}`} role="dialog" aria-modal aria-label={typeof title === 'string' ? title : undefined}>
        <div className="dialog-head" style={{ padding: '16px 24px', alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 16, fontWeight: 600, letterSpacing: '-0.015em' }}>{title}</div>
            {sub && <div className="muted" style={{ fontSize: 14, marginTop: 2 }}>{sub}</div>}
          </div>
          {actions}
          <Button icon="x" kind="ghost" size="sm" title={t('Close')} onClick={close} />
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>{children}</div>
      </aside>
    </>
  );
}

export interface MenuItem {
  label: string;
  icon?: IconName;
  /** What it adds to: its icon is in that area's colour. */
  area?: Area;
  run: () => void;
  danger?: boolean;
  hint?: React.ReactNode;
}

/**
 * A dropdown that opens under whatever was clicked, or above it when there's
 * no room below (a row near the bottom of the window).
 */
export function Menu({ trigger, items, align = 'end', width }: { trigger: (open: () => void, isOpen: boolean) => React.ReactNode; items: (MenuItem | '-' | { label: string; heading: true })[]; align?: 'start' | 'end'; width?: number }) {
  // `above` is where the menu's bottom goes if it opens upward; `placed` once
  // it has been measured and moved there if need be.
  const [at, setAt] = useState<{ top: number; left: number; above: number; placed?: boolean } | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const opener = () => anchor.current?.querySelector<HTMLElement>('button, [role=button], [tabindex]');
  /** Close; `refocus` puts focus back on the button that opened it (Esc, or a choice made by keyboard). */
  const close = (refocus = false) => {
    setAt(null);
    if (refocus) opener()?.focus();
  };
  useEsc(!!at, () => close(true));
  // Say on the button that it opens a menu, and whether it's open.
  useLayoutEffect(() => {
    const b = opener();
    if (!b) return;
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', at ? 'true' : 'false');
  });
  // Under the button if it fits, else above it, else as low as fits; done
  // before the menu is painted, so it never shows off the bottom of the window.
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight;
    if (!at || at.placed || !h) return;
    const max = window.innerHeight - 8;
    const top = at.top + h <= max ? at.top : at.above - h >= 8 ? at.above - h : Math.max(8, max - h);
    setAt({ ...at, top, placed: true });
  }, [at]);
  // Opening moves focus into the menu, on its first choice. Without
  // preventScroll the browser scrolls to show it, and any scroll closes it.
  useEffect(() => {
    if (at) box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true });
  }, [!!at]); // eslint-disable-line react-hooks/exhaustive-deps
  const keys = (e: React.KeyboardEvent) => {
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role=menuitem]') || [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => {
      e.preventDefault();
      items[(n + items.length) % items.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i < 0 ? items.length - 1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(items.length - 1);
    else if (e.key === 'Tab') close();
  };
  const open = () => {
    const r = anchor.current!.getBoundingClientRect();
    const w = width || 220;
    const endSide = (align === 'end') !== isRTL();
    setAt({ top: r.bottom + 6, above: r.top - 6, left: Math.max(8, Math.min(window.innerWidth - w - 8, endSide ? r.right - w : r.left)) });
  };
  useEffect(() => {
    if (!at) return;
    const off = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) close();
    };
    const scroll = () => close();
    window.addEventListener('mousedown', off);
    window.addEventListener('scroll', scroll, true);
    return () => {
      window.removeEventListener('mousedown', off);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [at]);
  return (
    <>
      <span
        ref={anchor}
        style={{ display: 'inline-flex' }}
        onKeyDown={(e) => {
          // Down arrow on the button opens the menu, as it does in a native one.
          if (!at && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            open();
          }
        }}
      >
        {trigger(() => (at ? close() : open()), !!at)}
      </span>
      {at &&
        portal(
          <div ref={box} className="menu" role="menu" style={{ top: at.top, left: at.left, width: width || 220 }} onKeyDown={keys}>
            {items.map((it, i) =>
              it === '-' ? (
                <div key={i} className="menu-sep" />
              ) : 'heading' in it ? (
                <div key={i} className="menu-label">
                  {it.label}
                </div>
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  tabIndex={-1}
                  className={`menu-item${it.danger ? ' danger' : ''}`}
                  onClick={(e) => {
                    // Chosen by keyboard (no pointer position): focus goes back to the button.
                    close(e.detail === 0);
                    it.run();
                  }}
                >
                  {it.icon && <Icon name={it.icon} size={15} style={it.area ? { color: `var(--area-${it.area})` } : undefined} />}
                  <span style={{ flex: 1 }}>{it.label}</span>
                  {it.hint}
                </button>
              )
            )}
          </div>
        )}
    </>
  );
}

export function Field({ label, children, hint, full, style }: { label: React.ReactNode; children: React.ReactNode; hint?: React.ReactNode; full?: boolean; style?: React.CSSProperties }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  // The visible label is the control's name for a screen reader: a text box,
  // a list or a date gets it through `for`, and a set of buttons (a choice
  // between a few options) through `aria-labelledby`. Done after render so it
  // works whatever the control is wrapped in.
  useLayoutEffect(() => {
    const el = box.current;
    const lab = el?.querySelector<HTMLLabelElement>(':scope > label');
    if (!el || !lab) return;
    const control = el.querySelector<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea, select');
    if (control) {
      if (!control.id) control.id = `${id}-control`;
      lab.htmlFor = control.id;
      if (hint) control.setAttribute('aria-describedby', `${id}-hint`);
      return;
    }
    const group = el.querySelector<HTMLElement>('[role=radiogroup], [role=group], [role=switch], [role=checkbox], [role=slider]');
    if (group && !group.hasAttribute('aria-label') && !group.hasAttribute('aria-labelledby')) group.setAttribute('aria-labelledby', `${id}-label`);
  });
  return (
    <div ref={box} className={`field${full ? ' full' : ''}`} style={style}>
      <label id={`${id}-label`}>{label}</label>
      {children}
      {hint && <div className="hint" id={`${id}-hint`}>{hint}</div>}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, full, tip }: { value: T; options: [T, React.ReactNode][]; onChange: (v: T) => void; full?: boolean; tip?: string }) {
  return (
    <div data-tip={tip} className={`seg${full ? ' full' : ''}`} role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

const SPARKS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * The ring and sparks that fly out of a tick, like a liked post's heart. Put
 * it inside the tick (position: relative); it plays each time `on` turns on.
 */
export function TickBurst({ on }: { on: boolean }) {
  const n = useTickPop(on);
  if (!n) return null;
  return (
    <span key={n} className="tick-burst" aria-hidden>
      {SPARKS.map((a) => (
        <span key={a} style={{ ['--a' as string]: `${a}deg` }} />
      ))}
    </span>
  );
}

/** The class that bounces a tick in when it's ticked: two names in turn, so a second tick replays it. */
export function useTickBounce(on: boolean): string {
  const n = useTickPop(on);
  return n ? (n % 2 ? ' tick-bounce-a' : ' tick-bounce-b') : '';
}

export function Check({ on, onChange, label, round, partial, celebrate }: { on: boolean; onChange: () => void; label: string; round?: boolean; partial?: boolean; celebrate?: boolean }) {
  const bounce = useTickBounce(on);
  return (
    <span
      role="checkbox"
      aria-checked={partial ? 'mixed' : on}
      aria-label={label}
      tabIndex={0}
      className={`check${round ? ' round' : ''}${on || partial ? ' on' : ''}${celebrate ? bounce : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          onChange();
        }
      }}
    >
      {on && <Icon name="check" size={12} sw={3} />}
      {partial && !on && <Icon name="minus" size={12} sw={3} />}
      {celebrate && <TickBurst on={on} />}
    </span>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <span role="switch" aria-checked={on} aria-label={label} tabIndex={0} className={`switch${on ? ' on' : ''}`} onClick={() => onChange(!on)} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && (e.preventDefault(), onChange(!on))} />;
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Empty({ title, children, action, icon }: { title: string; children?: React.ReactNode; action?: React.ReactNode; icon?: IconName }) {
  return (
    <div className="empty">
      {icon && (
        <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--panel-2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 12, color: 'var(--text-2)' }}>
          <Icon name={icon} size={20} />
        </div>
      )}
      <div className="empty-title">{title}</div>
      {children && <div style={{ fontSize: 14, maxWidth: 380, margin: '0 auto' }}>{children}</div>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

// Every colour something may have been given before; the ones offered now are
// the phone's seven (@core/lib/palette).
const SWATCH: Record<string, string> = {
  indigo: '#6d78f7',
  blue: '#5b8cf0',
  cyan: '#38b3cf',
  teal: '#35b0a0',
  emerald: '#3aa97c',
  amber: '#dc9a3b',
  coral: '#e47a63',
  rose: '#e36377',
  pink: '#d965a0',
  purple: '#9a78ea',
};
/** A stored colour (a name or a hex) as something CSS can paint. */
export const paint = (c: string | null | undefined): string => (c && c.startsWith('#') ? c : SWATCH[c || 'indigo'] || SWATCH.indigo);

export function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      {PICK_COLORS.map((c) => (
        <span key={c} role="radio" aria-checked={value === c} aria-label={colorName(c)} tabIndex={0} className={`swatch${value === c ? ' on' : ''}`} style={{ background: SWATCH[c], color: SWATCH[c] }} onClick={() => onChange(c)} onKeyDown={(e) => e.key === 'Enter' && onChange(c)} />
      ))}
    </div>
  );
}

/** Measures an element's width, for charts that fill whatever space they're given. */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    setW(ref.current.clientWidth);
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

export function Avatar({ name, src, size = 30 }: { name: string; src?: string | null; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }}>
      {src ? <img src={src} alt="" /> : (name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Delta({ pct, goodWhenUp = true, suffix }: { pct: number | null; goodWhenUp?: boolean; suffix?: string }) {
  if (pct == null || !isFinite(pct)) return null;
  const r = Math.round(pct);
  const cls = r === 0 ? 'flat' : (r > 0) === goodWhenUp ? 'up' : 'down';
  return (
    <span className={`delta ${cls}`}>
      {r !== 0 && <Icon name={r > 0 ? 'arrowUp' : 'arrowDown'} size={11} sw={2.4} />}
      {Math.abs(r)}%{suffix ? ` ${suffix}` : ''}
    </span>
  );
}
