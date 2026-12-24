import { useStore } from '../store';
import { money, moneySign } from '../lib/format';
import { guessFinIcon, FinIcon } from '../lib/iconPaths';
import { isRefund } from '../lib/money';
import { UnsyncedDot } from '../UnsyncedDot';
import type { Txn } from '../types';
import { isPay } from '../lib/ledger';
import { isRTL, t, tData } from '../i18n';
import { Pressable } from '../ui';
import { Hold } from '../HoldMenu';
import { useItemMenus } from '../lib/itemMenus';
import { catTone } from '../lib/catTone';

// The ledger row and the category lookup it uses, on their own so the Finances
// tab can show recent entries without loading every finance screen with it.

export function fcatByName(fcats: { name: string; icon: string; color: string }[], name: string) {
  return fcats.find((c) => c.name === name) || { ...guessFinIcon(name), name };
}

/**
 * One line of the ledger, the same everywhere it appears.
 *
 * A transfer shows both ends and a neutral colour: it is not a loss, and
 * painting it like an expense is the whole confusion transfers exist to remove.
 * A correction is real money but not an event you did, shown plainly with its
 * direction. A refund says so, so a plus sign on a shop's name isn't a puzzle.
 */
export function TxnRow({ t: tx, onClick, last }: { t: Txn; onClick: () => void; last?: boolean }) {
  const { state } = useStore();
  const menus = useItemMenus();
  const accById = Object.fromEntries(state!.accounts.map((a) => [a.id, a]));
  const fc = fcatByName(state!.fcats, tx.cat);
  const xfer = !!tx.toAccId;
  const adj = tx.adjust;
  const refund = isRefund(tx);
  const accName = accById[tx.accId || '']?.name;
  const acc = accName && tData(accName);
  const sub = xfer
    ? `${accById[tx.accId || '']?.name || t('Account')} ${isRTL() ? '←' : '→'} ${accById[tx.toAccId || '']?.name || t('Account')}`
    : adj
      ? [t('Balance correction'), acc].filter(Boolean).join(' · ')
      : [refund ? t('Refund') : null, tData(tx.cat), acc].filter(Boolean).join(' · ');
  return (
    <Hold items={() => menus.txn(tx, onClick)}>
    <Pressable block onClick={onClick} className="pressRow" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px', borderBottom: last ? 'none' : '1px solid var(--border)', background: 'var(--surface)', cursor: 'pointer' }}>
      <span style={{ position: 'relative', width: 38, height: 38, borderRadius: 'calc(var(--r-sm) * var(--sq))', flex: 'none', background: 'var(--surface2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {xfer ? (
          <svg width="20" height="20" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-label={t('Transfer')}>
            <path d="M3 7h12M12 4l3 3-3 3M17 13H5M8 10l-3 3 3 3" />
          </svg>
        ) : adj ? (
          <svg width="20" height="20" style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-label={t('Balance correction')}>
            <path d="M4 13.5a6 6 0 0 1 10-4.4M16 6.5a6 6 0 0 1-10 4.4" />
            <path d="M14 5v4h-4M6 15v-4h4" />
          </svg>
        ) : (
          <FinIcon icon={fc.icon} color={catTone(tx.income ? 'income' : 'expense')} size={20} />
        )}
        {/* Waiting for a look: the category was a guess. A dot, not a badge,
            so a list with a few of them still reads as a list. */}
        {tx.review && (
          <span aria-label={t('Needs a look')} style={{ position: 'absolute', top: -2, insetInlineEnd: -2, width: 10, height: 10, borderRadius: '50%', background: 'var(--indigo)', boxShadow: '0 0 0 2px var(--surface)' }} />
        )}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        {/* The merchant reads at Body, regular; the amount carries the row's
            weight (medium, tabular), as in Wallet and Copilot. */}
        <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {/* dir="auto": a Latin name in the Arabic layout is cut at its end
              ("El Nour Pharm…"), not its start. */}
          <span dir="auto" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{tData(tx.name)}</span>
          <UnsyncedDot id={tx.id} />
          {tx.photo && (
            <svg width="13" height="13" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 1.8, strokeLinejoin: 'round', flex: 'none' }} aria-label={t('Has a receipt')}>
              <path d="M1.5 4h2.2l1-1.4h3.6L9.3 4h2.2v7h-10z" />
              <circle cx="6.5" cy="7.4" r="2.1" />
            </svg>
          )}
        </div>
        {/* The SMS tag sits after "Health · CIB" rather than beside the name,
            so the merchant gets the row's full width at 320px. */}
        <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sub}</span>
          {tx.sms && (
            // Read out of a bank message, or passed on from Apple Pay, rather than entered. Worth a tag: a
            // machine picked the name and the category, and the user should be
            // able to see at a glance which figures came from that.
            <span
              style={{ fontSize: 'var(--t-cap2)', fontWeight: 700, letterSpacing: '.04em', color: 'var(--indigo)', background: 'color-mix(in srgb,var(--indigo) 14%,transparent)', borderRadius: 'calc(var(--r-sm) * var(--sq))', padding: '2px 4px', flex: 'none' }}
              aria-label={isPay(tx.smsKey) ? t('Came in from Apple Pay') : t('Imported from a bank message')}
            >
              {isPay(tx.smsKey) ? 'Apple Pay' : t('SMS')}
            </span>
          )}
        </div>
      </div>
      <div style={{ fontSize: 'var(--t-body)', fontWeight: 500, fontVariantNumeric: 'tabular-nums', flex: 'none', color: xfer || adj ? 'var(--text2)' : 'var(--text)' }}>
        {moneySign(xfer ? '' : tx.amount >= 0 ? '+' : '−') + money(tx.amount)}
      </div>
    </Pressable>
    </Hold>
  );
}
