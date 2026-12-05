import React, { useState } from 'react';
import { useStore } from './store';
import { api } from './api';
import { dayKey, fmtClock, fmtDate, money, moneySymbol } from './lib/format';
import { FinIcon } from './lib/iconPaths';
import { chip } from './ui';
import { IconTrash } from './icons';
import { StickySave } from './StickySave';
import { ReceiptField, ReceiptPicker } from './Receipt';
import type { AppState, Txn } from './types';
import { derive } from './lib/derive';
import { savedTxnMessage } from './lib/endings';
import { isRefund } from './lib/money';
import { merchantKey } from './lib/merchants';
import { smsText } from './lib/smsSync';
import { t, tData, tn } from './i18n';

/**
 * The one way to log money (audit VIS-03). The + sheet and the full-screen
 * Add transaction used to be two designs of the same task, with different
 * categories, keypads, titles and segments. Both now show this composer: the
 * full screen's layout, which was the complete one (expense, income and
 * transfer; the category grid with icons; the account under the amount; date,
 * note and receipt; the bank message an entry came from; edit and delete).
 *
 * `inSheet` changes only where it lives: the title has no back button, Save
 * sits at the end of the title row (pinned while the form scrolls, as an iOS
 * sheet's Save does) rather than floating above the tab bar, and saving closes
 * the sheet instead of moving to the transactions list. A Save floating at a
 * short sheet's bottom edge sat over the keypad's last row, so a tap meant for
 * "0" saved.
 */
export function TxnComposer({
  edit,
  back = null,
  inSheet = false,
  header,
}: {
  edit?: Txn;
  /** Where the transactions list should return to after an edit. */
  back?: unknown;
  inSheet?: boolean;
  /** Draws the title on a screen (with its back button). */
  header?: (title: string) => React.ReactNode;
}) {
  const { state, go, closeSheet, mutateOpt, haptic, confirm, showToast } = useStore();
  const fcats = state!.fcats;
  const accounts = state!.accounts;
  const [kind, setKind] = useState<'expense' | 'income' | 'transfer'>(
    edit ? (edit.toAccId ? 'transfer' : edit.income ? 'income' : 'expense') : 'expense'
  );
  // Money back for a purchase: kept with spending, and taken off it.
  const [refund, setRefund] = useState<boolean>(!!edit && isRefund(edit));
  const source = edit?.sms ? smsText(edit.smsKey) : null;
  const [showSource, setShowSource] = useState(false);
  const [amount, setAmount] = useState<string>(edit ? String(Math.abs(edit.amount)) : '');
  const [exCat, setExCat] = useState<string>(edit && !edit.income ? edit.cat : fcats.find((c) => c.kind === 'expense')?.name || 'Food');
  const [incCat, setIncCat] = useState<string>(edit && edit.income ? edit.cat : fcats.find((c) => c.kind === 'income')?.name || 'Salary');
  const [accId, setAccId] = useState<string>(edit?.accId || accounts[0]?.id || '');
  // Where a transfer lands. Defaults to the first account that isn't the source,
  // so the form is never sitting on the one combination it must refuse.
  const [toAccId, setToAccId] = useState<string>(
    edit?.toAccId || accounts.find((a) => a.id !== (edit?.accId || accounts[0]?.id))?.id || ''
  );
  // The local day, not the UTC one: logged after midnight UTC but before local
  // midnight, a payment used to land on tomorrow.
  const [date, setDate] = useState<string>(edit ? dayKey(edit.ts) : dayKey());
  const [note, setNote] = useState<string>(edit?.note || '');
  // Only used when creating: an existing transaction manages its receipt
  // directly through ReceiptField, which uploads on the spot.
  const [newPhoto, setNewPhoto] = useState<string | null>(null);

  const isTransfer = kind === 'transfer';
  const income = kind === 'income';
  const cat = isTransfer ? 'Transfer' : income ? incCat : exCat;
  const fromAcc = accounts.find((a) => a.id === accId);
  const toAcc = accounts.find((a) => a.id === toAccId);
  // Two accounts, both real, and not the same one.
  const transferOk = !isTransfer || (!!accId && !!toAccId && accId !== toAccId);

  // Choosing the source that the destination already occupies would leave the
  // form in a state it can't save, so the other side steps aside.
  const pickFrom = (id: string) => {
    setAccId(id);
    if (isTransfer && id === toAccId) setToAccId(accounts.find((a) => a.id !== id)?.id || '');
  };
  const pickTo = (id: string) => {
    setToAccId(id);
    if (id === accId) setAccId(accounts.find((a) => a.id !== id)?.id || '');
  };

  const press = (k: string) => {
    if (k === 'del') {
      setAmount((a) => a.slice(0, -1));
      return;
    }
    setAmount((v) => {
      if (k === '.' && v.includes('.')) return v;
      if (v.replace('.', '').length >= 7) return v;
      if (v.includes('.') && v.split('.')[1].length >= 2) return v;
      return v + k;
    });
  };

  // Leaving: a sheet closes where it was opened; the screen goes to the list.
  const leave = () => (inSheet ? closeSheet() : go('ftxns', back ?? null));

  const save = async () => {
    const amt = parseFloat(amount || '0');
    // Say why nothing happened, rather than a Save button that seems dead.
    if (!amt || amt <= 0) return showToast(t('Add an amount'));
    if (!transferOk) return;
    // Typing in a payment the bank's message already brought in counts it
    // twice. Asked, not blocked: two of the same coffee in a day happens.
    if (!edit && !isTransfer) {
      const day = new Date(date + 'T12:00:00').toDateString();
      const seen = state!.txns.find(
        (t) =>
          t.sms && !t.toAccId && t.amount > 0 === (income || refund) && Math.abs(Math.abs(t.amount) - amt) < 0.01 && new Date(t.ts).toDateString() === day
      );
      if (seen) {
        const ok = await confirm({
          title: t('Already added from your bank?'),
          message: t('{name} · {amount} · {n} at {v} came in from your bank messages today. Add this one as well?', { name: seen.name, amount: money(seen.amount), n: state!.accounts.find((a) => a.id === seen.accId)?.name || t('imported'), v: fmtClock(new Date(seen.ts).getHours() + new Date(seen.ts).getMinutes() / 60) }),
          confirmLabel: t('Add anyway'),
        });
        if (!ok) return;
      }
    }
    haptic();
    // An edit keeps the time of day it had: a bank message's 9:41 is worth
    // keeping, and noon would reorder the day's list.
    const ts = edit && dayKey(edit.ts) === date ? edit.ts : new Date(date + 'T12:00:00').getTime();
    // An edit keeps its name (a shop, read from the bank) unless it was only
    // ever its category's name.
    const name = isTransfer
      ? `${fromAcc?.name || t('Account')} → ${toAcc?.name || t('Account')}`
      : edit && !edit.toAccId && edit.name !== edit.cat
        ? edit.name
        : cat;
    const isRef = !isTransfer && !income && refund;
    const body = {
      name,
      cat,
      amount: amt,
      refund: isRef,
      // A transfer is never income: it leaves the source account, and the money
      // arriving at the other end is derived from toAccId when balances are
      // computed. Storing it as income would double-count it.
      income: isTransfer ? false : income,
      accId,
      toAccId: isTransfer ? toAccId : null,
      note: note.trim() || null,
      ts,
    };
    const signed = isTransfer || (!income && !isRef) ? -amt : amt;
    // Update the list immediately and leave; the server call settles in the
    // background. Waiting on a sleepy free-tier host made saving feel broken
    // even though it always worked.
    const tempId = 'tmp_' + Date.now();
    const apply = (s: AppState): AppState => ({
      ...s,
      txns: edit
        ? s.txns.map((t) => (t.id === edit.id ? { ...t, ...body, amount: signed, ts, review: false, auto: false } : t))
        : [...s.txns, { id: tempId, name, cat, amount: signed, income: body.income, accId, toAccId: body.toAccId, adjust: false, note: note.trim() || null, photo: !!newPhoto, ts }],
    });
    // A new entry ends on what it changed: what's left to spend a day, worked
    // out with this entry already in.
    const ended = () => {
      const now = new Date();
      const when = new Date(ts);
      const thisMonth = when.getFullYear() === now.getFullYear() && when.getMonth() === now.getMonth();
      const kind = isTransfer ? 'transfer' : isRef ? 'refund' : income ? 'income' : 'expense';
      return savedTxnMessage(kind, kind === 'expense' || kind === 'income' ? derive(apply(state!), 'Month').safe : null, thisMonth);
    };
    mutateOpt(
      apply,
      () => (edit ? api.editTxn(edit.id, body) : api.addTxn({ ...body, ...(newPhoto ? { photo: newPhoto } : {}) })),
      edit ? t('Transaction updated') : ended()
    ).catch(() => {});
    leave();

    // A new category for a shop is usually a new category for the shop, not
    // for one payment. Offer to move the others; never move ones the user
    // already filed somewhere themselves without asking.
    if (edit && !isTransfer && cat !== edit.cat) {
      const k = merchantKey(name);
      const others = k
        ? state!.txns.filter((t) => t.id !== edit.id && !t.toAccId && !t.adjust && t.income === income && t.cat !== cat && merchantKey(t.name) === k)
        : [];
      if (others.length) {
        const ok = await confirm({
          title: t('Move all {name} payments?', { name }),
          message: tn(
            others.length,
            '{n} other payment from {name} is filed elsewhere. Put it under {cat} too? New ones will follow.',
            '{n} other payments from {name} are filed elsewhere. Put them under {cat} too? New ones will follow.',
            { name, cat: tData(cat) }
          ),
          confirmLabel: t('Move all'),
        });
        if (ok) {
          const ids = others.map((t) => t.id);
          mutateOpt(
            (s) => ({ ...s, txns: s.txns.map((t) => (ids.includes(t.id) ? { ...t, cat, review: false, auto: false } : t)) }),
            () => api.recategorise(ids, cat),
            t('{n} {name} payments under {cat}', { n: others.length + 1, name, cat })
          ).catch(() => {});
        }
      }
    }
  };
  const del = () => {
    if (!edit) return;
    haptic();
    mutateOpt(
      (s) => ({ ...s, txns: s.txns.filter((t) => t.id !== edit.id) }),
      () => api.deleteTxn(edit.id),
      t('Transaction deleted')
    ).catch(() => {});
    leave();
  };

  // Same 44px floor as the range tabs: three targets share this row. The
  // thumb takes the segmented-control tokens, so it shows in the dark too.
  // Every label is in the text colour: the accent on the thumb fell under
  // 4.5:1 in the dark, and the thumb already says which one is picked.
  const tab = (active: boolean, color: string): React.CSSProperties => ({
    flex: 1,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    borderRadius: 'calc(11px * var(--sq))',
    fontSize: 15,
    fontWeight: 600,
    cursor: 'pointer',
    transition: 'all .2s',
    ...(active ? { background: 'var(--seg-thumb)', color, boxShadow: 'var(--seg-thumb-shadow)' } : { color: 'var(--text2)' }),
  });
  const catList = fcats.filter((c) => c.kind === kind);
  const title = edit ? (isTransfer ? t('Edit transfer') : t('Edit transaction')) : t('Add transaction');

  return (
    <>
      {inSheet ? (
        // Pinned at the sheet's top on its glass, like the currency search.
        // The negative margin spans the sheet's 20px side padding.
        <div style={{ position: 'sticky', top: 0, zIndex: 5, display: 'flex', alignItems: 'center', gap: 12, margin: '0 -20px 16px', padding: '8px 20px', background: 'var(--glass-bg-strong)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}>
          <div className="display" style={{ flex: 1, minWidth: 0, fontSize: 28, lineHeight: 1.1, color: 'var(--text)' }}>
            {title}
          </div>
          <div
            role="button"
            tabIndex={0}
            aria-disabled={!transferOk}
            aria-label={isTransfer ? t('Save transfer') : t('Save transaction')}
            onClick={transferOk ? save : undefined}
            className={transferOk ? 'press96' : undefined}
            style={{ flex: 'none', display: 'flex', alignItems: 'center', height: 44, padding: '0 20px', borderRadius: 999, fontSize: 15, fontWeight: 700, cursor: transferOk ? 'pointer' : 'default', color: 'var(--on-accent)', background: transferOk ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))' }}
          >
            {t('Save')}
          </div>
        </div>
      ) : (
        header?.(title)
      )}
      <div style={{ display: 'flex', gap: 2, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(14px * var(--sq))', padding: 4, marginBottom: 20 }}>
        <div role="button" aria-pressed={kind === 'expense'} tabIndex={0} onClick={() => setKind('expense')} style={tab(kind === 'expense', 'var(--text)')}>{t('Expense')}</div>
        <div role="button" aria-pressed={income} tabIndex={0} onClick={() => setKind('income')} style={tab(income, 'var(--text)')}>{t('Income')}</div>
        <div role="button" aria-pressed={isTransfer} tabIndex={0} onClick={() => setKind('transfer')} style={tab(isTransfer, 'var(--text)')}>{t('Transfer')}</div>
      </div>
      <div style={{ textAlign: 'center', marginBottom: 16 }}>
        <span style={{ fontSize: 28, fontWeight: 600, color: 'var(--text2)', verticalAlign: 'top', lineHeight: 1.7 }}>{moneySymbol().trim()}</span>
        <span style={{ fontSize: amount.length > 7 ? 34 : amount.length > 5 ? 40 : 56, fontWeight: 700, letterSpacing: '-.03em', color: income || isTransfer ? 'var(--indigo)' : 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{amount === '' ? '0' : amount}</span>
      </div>
      {/* Which account, right under the amount: it used to sit below the
          category grid, under the floating Save button, so it took a scroll
          past Save to check it. A transfer keeps its From and To lists below. */}
      {!isTransfer && accounts.length > 0 && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: -4, marginBottom: 20 }}>
          <label className="press96" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 8, height: 44, maxWidth: '100%', padding: '0 16px', borderRadius: 999, background: 'var(--surface)', border: '1px solid var(--border)', fontSize: 15, fontWeight: 600, color: 'var(--text)', cursor: 'pointer' }}>
            <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', flex: 'none', background: `var(--${fromAcc?.color || 'indigo'})` }} />
            <span style={{ color: 'var(--text2)', fontWeight: 500, flex: 'none' }}>{income ? t('To') : t('From')}</span>
            <span style={{ minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{tData(fromAcc?.name || '')}</span>
            {accounts.length > 1 && (
              <svg width="14" height="14" viewBox="0 0 18 18" aria-hidden style={{ flex: 'none', fill: 'none', stroke: 'var(--text2)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                <path d="M4.5 7l4.5 4.5L13.5 7" />
              </svg>
            )}
            {/* The phone's own picker, laid invisibly over the pill. */}
            <select
              value={accId}
              onChange={(e) => pickFrom(e.target.value)}
              aria-label={t('Account')}
              disabled={accounts.length < 2}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', fontSize: 15 }}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {tData(a.name)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {/* Keys in a faint well of the text colour: the same on the page and on
          a sheet, light or dark. (The page colour made them wells on a sheet
          and bare digits on the screen.) */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 24 }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map((k) => (
          <div role="button" tabIndex={0} aria-label={k === 'del' ? t('Delete digit') : k === '.' ? t('Decimal point') : k} key={k} onClick={() => press(k)} className="press96" style={{ height: 52, borderRadius: 'calc(14px * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22, fontWeight: 600, color: 'var(--text)', cursor: 'pointer', background: 'color-mix(in srgb, var(--text) 6%, transparent)' }}>
            {k === 'del' ? (
              <svg width="24" height="24" style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 1.9, strokeLinecap: 'round', strokeLinejoin: 'round' }} aria-hidden>
                <path d="M9 5h10v14H9l-6-7 6-7ZM13 9.5l4 5M17 9.5l-4 5" />
              </svg>
            ) : (
              k
            )}
          </div>
        ))}
      </div>
      {/* A transfer has no category: it isn't spending, so there is nothing to
          categorise. Showing an inert grid would only invite a wrong answer. */}
      {!isTransfer && (
        <>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 12 }}>{t('Category')}</div>
          {/* Four across on most phones, three on a 320px one, where four left
              "Subscriptions" and most Arabic names cut short. */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(72px, 1fr))', gap: 8, marginBottom: 24 }}>
            {catList.map((c) => {
              const active = cat === c.name;
              // Picked: a tint of the category's colour with its outline, the
              // name staying in the text colour. White on the colour itself was
              // unreadable on the dark theme's lighter hues.
              return (
                <div role="button" tabIndex={0} aria-pressed={active} key={c.id} onClick={() => (income ? setIncCat(c.name) : setExCat(c.name))} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: '12px 4px', borderRadius: 'calc(16px * var(--sq))', cursor: 'pointer', transition: 'all .15s', border: `1.5px solid ${active ? `var(--${c.color})` : 'var(--border)'}`, background: active ? `color-mix(in srgb, var(--${c.color}) 16%, var(--surface))` : 'var(--surface)' }}>
                  <FinIcon icon={c.icon} color={`var(--${c.color})`} size={22} />
                  {/* Up to two lines, broken between words, before it's cut. */}
                  <span style={{ fontSize: 13, lineHeight: '16px', fontWeight: 600, color: 'var(--text)', maxWidth: '100%', overflow: 'hidden', textAlign: 'center', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{tData(c.name)}</span>
                </div>
              );
            })}
          </div>
          {kind === 'expense' && (edit ? isRefund(edit) || edit.sms : false) && (
            <div tabIndex={0} onClick={() => setRefund((v) => !v)} role="switch" aria-checked={refund} className="press99" style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: -8, marginBottom: 24, cursor: 'pointer' }}>
              <span style={{ flex: 1, fontSize: 15, color: 'var(--text)' }}>
                {t('Money back (a refund)')}
                <span style={{ display: 'block', fontSize: 13, color: 'var(--text2)', marginTop: 2 }}>{t('Takes it off your spending instead of counting as income')}</span>
              </span>
              <span style={{ width: 44, height: 26, borderRadius: 999, flex: 'none', background: refund ? 'var(--indigo)' : 'var(--surface2)', border: '1px solid var(--border)', position: 'relative', transition: 'background .2s' }}>
                <span style={{ position: 'absolute', top: 2, insetInlineStart: refund ? 20 : 2, width: 20, height: 20, borderRadius: '50%', background: 'var(--surface)', boxShadow: '0 1px 2px rgba(0,0,0,.2)', transition: 'inset-inline-start .2s' }} />
              </span>
            </div>
          )}
        </>
      )}
      {edit?.sms && (
        // What the entry was read from, so a strange name or amount can be
        // checked against the bank's own words. The text lives on this phone
        // only; another device, or one that was reset, won't have it.
        <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'calc(16px * var(--sq))', padding: '12px 16px', marginBottom: 24 }}>
          <div tabIndex={0} onClick={() => source && setShowSource((v) => !v)} role={source ? 'button' : undefined} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: source ? 'pointer' : 'default' }}>
            <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>
              {source ? t('From {sender} · {date}', { sender: source.sender, date: fmtDate(source.ts) }) : t('Read from a bank message')}
            </span>
            {source && <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--indigo)' }}>{showSource ? t('Hide') : t('Show message')}</span>}
          </div>
          {!source && (
            <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.5, marginTop: 4 }}>
              {t('The message itself stays on the phone that read it, and isn’t on this one.')}
            </div>
          )}
          {source && showSource && (
            <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[source, ...(source.more || [])].map((m, i) => (
                <div key={i} dir="auto" style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.5, background: 'var(--surface2)', borderRadius: 'calc(12px * var(--sq))', padding: '8px 12px', overflowWrap: 'anywhere' }}>
                  {i > 0 && <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text2)', marginBottom: 4 }}>{t('Also from {sender}', { sender: m.sender })}</div>}
                  {m.body}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {isTransfer && (
        <>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('From')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
            {accounts.map((a) => (
              <div role="button" tabIndex={0} aria-pressed={accId === a.id} key={a.id} onClick={() => pickFrom(a.id)} style={{ ...chip(accId === a.id, `var(--${a.color})`), minHeight: 44, display: 'flex', alignItems: 'center' }}>{tData(a.name)}</div>
            ))}
          </div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('To')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            {accounts.filter((a) => a.id !== accId).map((a) => (
              <div role="button" tabIndex={0} aria-pressed={toAccId === a.id} key={a.id} onClick={() => pickTo(a.id)} style={{ ...chip(toAccId === a.id, `var(--${a.color})`), minHeight: 44, display: 'flex', alignItems: 'center' }}>{tData(a.name)}</div>
            ))}
          </div>
          {/* The one thing worth saying about transfers, said once, where the
              question actually arises. */}
          <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.5, marginBottom: 24 }}>
            {accounts.length < 2
              ? t('Add a second account first. A transfer needs somewhere to go.')
              : t('Moves money between your own accounts. It won\'t count as spending or income.')}
          </div>
        </>
      )}
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Date')}</div>
      {/* No date ahead from the + sheet, as before: a mis-tap there shouldn't
          date a coffee next month. The screen still takes bills logged ahead.
          The scroll margins keep a focused field clear of the floating Save. */}
      <input type="date" aria-label={t('Date')} value={date} max={inSheet ? dayKey() : undefined} onChange={(e) => e.target.value && setDate(e.target.value)} style={{ width: '100%', height: 52, borderRadius: 'calc(14px * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 15, fontWeight: 600, color: 'var(--text)', outline: 'none', marginBottom: 24, scrollMarginBottom: 96 }} />
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Note')}</div>
      <input aria-label={t('Note')} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Optional note')} style={{ width: '100%', height: 52, borderRadius: 'calc(14px * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 15, color: 'var(--text)', outline: 'none', marginBottom: 24, scrollMarginBottom: 96 }} />
      {!isTransfer && (
        <>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Receipt')}</div>
          <div style={{ marginBottom: 24, scrollMarginBottom: 96 }}>{edit ? <ReceiptField txn={edit} /> : <ReceiptPicker value={newPhoto} onChange={setNewPhoto} />}</div>
        </>
      )}
      {/* On a screen, 92 clears the tab bar, which overlays the bottom of the
          scroll area. A sheet has its Save in the title row. */}
      {!inSheet && <StickySave label={isTransfer ? t('Save transfer') : t('Save transaction')} onClick={save} enabled={transferOk} bottom={92} />}
      {edit && (
        <div role="button" tabIndex={0} onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(16px * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 15, fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginTop: 8 }}>
          <IconTrash />
          {t('Delete transaction')}
        </div>
      )}
    </>
  );
}
