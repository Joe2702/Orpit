import { useStore } from '../store';
import { SMS_DISCLOSURE } from '../lib/smsSync';
import { answerBankAsk } from '../lib/bankTracking';
import { Pressable } from '../ui';

// One line drawing per promise, on the 20-point grid the app's icons use.
const ICON: Record<(typeof SMS_DISCLOSURE.rows)[number]['icon'], string> = {
  bank: 'M3 8l7-4 7 4M4.5 8v7M8 8v7M12 8v7M15.5 8v7M3 16h14',
  phone: 'M7 3h6v14H7zM9.5 14.5h1',
  list: 'M5 3h10v14l-2.5-1.5L10 17l-2.5-1.5L5 17zM7.5 7h5M7.5 10h5',
};

/**
 * Asking to read bank messages, before Android does (lib/bankTracking): what
 * Orpit reads, what stays on the phone and what is saved, as three rows to
 * take in at a glance, like Apple's privacy splash screens. Android's own
 * prompt comes only after "Allow bank messages"; "Not now", or closing the
 * sheet any other way, leaves everything as it was.
 */
export function BankAskSheet() {
  const { closeSheet } = useStore();
  const answer = (ok: boolean) => {
    answerBankAsk(ok);
    closeSheet();
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div className="display" style={{ fontSize: 'var(--t-title1)', lineHeight: 1.1, color: 'var(--text)', margin: '8px 2px 20px' }}>
        {SMS_DISCLOSURE.title}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginBottom: 28 }}>
        {SMS_DISCLOSURE.rows.map((r) => (
          <div key={r.icon} style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
            <span
              aria-hidden
              style={{ width: 40, height: 40, flex: 'none', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: 'color-mix(in srgb, var(--indigo) 12%, var(--surface))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <svg width="22" height="22" viewBox="0 0 20 20" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                <path d={ICON[r.icon]} />
              </svg>
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.35 }}>{r.title}</div>
              <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, marginTop: 2 }}>{r.detail}</div>
            </div>
          </div>
        ))}
      </div>

      <Pressable
        block
        onClick={() => answer(true)}
        className="press"
        style={{ background: 'var(--indigo)', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer' }}
      >
        {SMS_DISCLOSURE.confirmLabel}
      </Pressable>
      <Pressable
        block
        onClick={() => answer(false)}
        className="press99"
        style={{ height: 48, marginTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}
      >
        {SMS_DISCLOSURE.cancelLabel}
      </Pressable>
    </div>
  );
}
