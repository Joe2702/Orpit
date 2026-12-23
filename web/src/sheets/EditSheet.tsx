import React from 'react';
import { useStore } from '../store';
import { Pressable } from '../ui';
import { IconTrash } from '../icons';
import { hm, signMoney } from '../lib/format';
import { useEntryActions } from '../lib/entryActions';
import { ReceiptField } from '../Receipt';
import type { Night, Txn } from '../types';
import { t } from '../i18n';

export function EditSheet() {
  const { sheetData, closeSheet, confirm, guest } = useStore();
  const { remove, duplicate: dup } = useEntryActions();
  const kind: 'sleep' | 'txn' = sheetData?.kind;
  const item = sheetData?.item;

  const title = kind === 'sleep' ? t('Edit sleep') : kind === 'txn' ? t('Edit transaction') : t('Edit entry');
  const summary =
    kind === 'sleep'
      ? `${hm((item as Night).hours)} · ${(item as Night).quality}/10`
      : kind === 'txn'
      ? `${(item as Txn).name} · ${signMoney((item as Txn).amount)}`
      : '';

  // Duplicate: re-log the same entry with today's date — quicker than retyping
  // a repeat meal, expense or session.
  const duplicate = () => {
    dup(kind, item);
    closeSheet();
  };

  // Opened from a tap rather than a swipe, so confirm first — the swipe path
  // relies on the undo toast instead.
  const del = async () => {
    const title = kind === 'sleep' ? t('Delete this sleep entry?') : t('Delete this transaction?');
    if (!(await confirm({ title, message: t('You can undo this right after.') }))) return;
    remove(kind, item);
    closeSheet();
  };

  const label = (text: string) => (
    <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>
  );

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 16px' }}>{title}</div>
      <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '16px 16px', marginBottom: 20, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{summary}</div>

      {/* Receipts are kept on the server, so they wait for an account. */}
      {kind === 'txn' && !guest && (
        <div style={{ marginBottom: 20 }}>
          {label(t('Receipt'))}
          <ReceiptField txn={item as Txn} />
        </div>
      )}

      <Pressable block onClick={duplicate} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', marginBottom: 8 }}>
        <svg width="18" height="18" style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
          <rect x="6" y="6" width="10" height="10" rx="2" />
          <path d="M12 4H4v8" />
        </svg>
        {t('Duplicate to today')}
      </Pressable>

      <Pressable block onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer' }}>
        <IconTrash />
        {t('Delete entry')}
      </Pressable>
    </div>
  );
}
