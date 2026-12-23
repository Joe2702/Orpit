import React, { memo, useState, type CSSProperties } from 'react';
import { useStore } from '../../store';
import { Pressable } from '../../ui';
import type { MenuItem } from '../../sheets/GymMenu';
import { changeDraft, type Draft, type DraftBlock, type DraftSet, type Fit, type Slot } from '../../lib/gymStore';
import {
  addSet, aimAt, carryOn, columns, emptySet, filled, lastText, mapBlock, mapSet, moveBlock, pairNext, restFor, takeAim, tidySupersets, unpair, valuesOf, type History,
} from '../../lib/gymDraft';
import { clock, distName, exerciseKeyOf, fromKg, isWork, plain, recordName, suggest, unitName, warmups, weightText, type RecordKind } from '../../lib/gym';
import { findExercise, setName } from '../../lib/exercises';
import { readySound } from '../../lib/restSound';
import type { CustomExercise } from '../../types';
import { num, t } from '../../i18n';
import { CARD, Check, Dots, ExerciseMark, Plus, Trophy } from './bits';
import { PlateView } from './Plates';

// The exercises of a workout, set by set. The same editor runs a live workout
// (a tick for each set), writes one down afterwards, and builds a routine, so
// there is one way to enter a set everywhere.

export type Mode = 'live' | 'log' | 'routine';

const RESTS = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
export const restText = (secs: number): string => (secs > 0 ? clock(secs) : t('Off'));

const KIND_COLOR = { w: 'var(--warning)', d: 'var(--purple)', f: 'var(--danger)' } as const;
export const kindName = (k: DraftSet['k']): string => (k === 'w' ? t('Warm-up') : k === 'd' ? t('Drop set') : k === 'f' ? t('To failure') : t('Normal set'));
const kindLetter = (k: 'w' | 'd' | 'f'): string => (k === 'w' ? t('W') : k === 'd' ? t('D') : t('F'));
/** What's written in front of each set: 1, 2, 3 for the ones that count, a letter for the rest. */
export const setLabels = (sets: { k?: 'w' | 'd' | 'f' }[]): string[] => {
  let n = 0;
  return sets.map((s) => (s.k ? (s.k === 'w' || n++, kindLetter(s.k)) : num(++n)));
};

export function SetBadge({ label, k, size = 28 }: { label: string; k?: 'w' | 'd' | 'f'; size?: number }) {
  return (
    <span style={{ width: size, height: size, borderRadius: 'calc(var(--r-sm) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-foot)', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: k ? KIND_COLOR[k] : 'var(--text2)', background: k ? `color-mix(in srgb, ${KIND_COLOR[k]} 14%, transparent)` : 'var(--surface2)' }}>
      {label}
    </span>
  );
}

function Cell({ value, onChange, placeholder, label, decimal, done }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; decimal?: boolean; done?: boolean }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onFocus={(e) => e.target.select()}
      placeholder={placeholder}
      aria-label={label}
      inputMode={decimal ? 'decimal' : 'numeric'}
      autoComplete="off"
      maxLength={8}
      className="gym-cell"
      style={{ width: '100%', minWidth: 0, height: 44, padding: '0 4px', textAlign: 'center', border: 'none', outline: 'none', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: done ? 'transparent' : 'var(--surface2)', color: 'var(--text)', fontSize: 'var(--t-body)', fontWeight: 600, fontFamily: 'inherit', fontVariantNumeric: 'tabular-nums' }}
    />
  );
}

const aimFor = (s: DraftSet, key: 'w' | 'r' | 's' | 'm', f: Fit): string => {
  const a = s.aim;
  if (!a) return '';
  if (key === 'w') return a.weight ? plain(fromKg(a.weight, f.unit)) : '';
  if (key === 'r') return a.reps ? num(a.reps) : '';
  if (key === 's') return a.s ? clock(a.s) : '';
  return a.m ? plain(a.m / (f.dist === 'mi' ? 1609.344 : 1000)) : '';
};

interface BlockProps {
  slot: Slot;
  mode: Mode;
  b: DraftBlock;
  first: boolean;
  last: boolean;
  paired: boolean;
  f: Fit;
  custom?: CustomExercise[];
  history: History;
  fromRoutine: boolean;
  noteOpen: boolean;
  openNote: (uid: string) => void;
  records?: Map<string, RecordKind>;
  recordKey: string;
}

const Block = memo(
  function Block({ slot, mode, b, first, last, paired, f, custom, history, fromRoutine, noteOpen, openNote, records }: BlockProps) {
    const { go, open, haptic, showToast } = useStore();
    const e = findExercise(b, custom);
    const key = exerciseKeyOf(b, custom);
    const cols = columns(b, custom, f);
    const labels = setLabels(b.sets);
    const live = mode === 'live';
    const typed = !live;
    const showLast = mode !== 'routine';
    const change = (fn: (d: Draft) => Draft) => changeDraft(slot, fn);
    const mine = (fn: (x: DraftBlock) => DraftBlock) => change((d) => mapBlock(d, b.uid, fn));

    const tick = (s: DraftSet) => {
      if (s.done) {
        haptic(8);
        change((d) => ({ ...mapSet(d, b.uid, s.uid, (x) => ({ ...x, done: false })), rest: d.rest?.ex === s.uid ? null : d.rest }));
        return;
      }
      const full = takeAim(s, b.kind, f);
      if (!filled(full, b.kind, f)) {
        showToast(b.kind === 'cardio' ? t('Type the distance or the time first') : b.kind === 'time' ? t('Type the time first') : t('Type the reps first'));
        return;
      }
      haptic(14);
      readySound();
      change((d) => {
        const next = mapBlock(mapSet(d, b.uid, s.uid, () => ({ ...full, done: true })), b.uid, (x) => carryOn(x, s.uid, f));
        const now = Date.now();
        // The last set of all has nothing to rest for.
        const more = next.blocks.some((x) => x.sets.some((y) => !y.done));
        const secs = more && s.k !== 'd' ? restFor(next, b.uid, f.rest) : 0;
        return { ...next, lastTick: now, rest: secs > 0 ? { until: now + secs * 1000, total: secs, ex: s.uid } : null };
      });
    };

    const setMenu = (s: DraftSet, i: number) => {
      const kinds: DraftSet['k'][] = [undefined, 'w', 'd', 'f'];
      const items: MenuItem[] = kinds.map((k) => ({ label: kindName(k), on: s.k === k, sub: k === 'w' ? t('Left out of records and totals.') : k === 'd' ? t('Straight after the set before, with less weight.') : undefined, onPick: () => change((d) => mapSet(d, b.uid, s.uid, (x) => ({ ...x, k }))) }));
      if (mode !== 'routine' && b.kind !== 'cardio')
        items.push({
          label: s.rpe ? t('Effort: {n} of 10', { n: s.rpe }) : t('How hard was it?'),
          onPick: () =>
            open('wmenu', {
              title: t('How hard was it?'),
              sub: t('10 is nothing left. 8 is two more reps in you.'),
              items: [10, 9.5, 9, 8.5, 8, 7, 6].map((n) => ({ label: num(n), on: s.rpe === n, onPick: () => change((d) => mapSet(d, b.uid, s.uid, (x) => ({ ...x, rpe: x.rpe === n ? undefined : n }))) })),
            }),
        });
      if (b.sets.length > 1) items.push({ label: t('Remove set'), danger: true, onPick: () => mine((x) => ({ ...x, sets: x.sets.filter((y) => y.uid !== s.uid) })) });
      open('wmenu', { title: t('Set {n}', { n: labels[i] }), items });
    };

    const restMenu = () =>
      open('wmenu', {
        title: t('Rest between sets'),
        items: [
          { label: t('Usual ({time})', { time: restText(f.rest) }), on: b.rest == null, onPick: () => mine((x) => ({ ...x, rest: null })) },
          ...RESTS.map((n) => ({ label: restText(n), on: b.rest === n, onPick: () => mine((x) => ({ ...x, rest: n })) })),
        ],
      });

    /** The weight the working sets are at, for warm-ups and plates. */
    const heaviest = () => Math.max(0, ...b.sets.filter((s) => s.k !== 'w').map((s) => valuesOf(s, f, b.kind).weight ?? s.aim?.weight ?? 0));

    const menu = () => {
      const items: MenuItem[] = [];
      if (e) items.push({ label: t('History and records'), onPick: () => go('wexercise', { key }) });
      items.push({ label: t('Replace exercise'), onPick: () => go('wpick', { into: slot, replace: b.uid }) });
      if (b.kind === 'weight' && e?.equip !== 'dumbbell' && !b.sets.some((s) => s.k === 'w'))
        items.push({
          label: t('Add warm-up sets'),
          onPick: () => {
            const top = heaviest();
            const bar = e?.equip === 'barbell' ? fromKg(f.bar, f.unit) : f.unit === 'lb' ? 10 : 5;
            const sets = top ? warmups(fromKg(top, f.unit), bar, f.unit) : [];
            if (!sets.length) return showToast(t('Type the weight of a set first'));
            mine((x) => ({ ...x, sets: [...sets.map((s) => emptySet({ k: 'w', w: String(s.weight), r: String(s.reps) })), ...x.sets] }));
          },
        });
      if (e?.equip === 'barbell' && b.kind === 'weight') items.push({ label: t('Plates to load'), onPick: () => open('wmenu', { title: t('Plates to load'), body: <PlateView start={heaviest()} /> }) });
      if (b.ss) items.push({ label: t('Take out of the superset'), onPick: () => change((d) => unpair(d, b.uid)) });
      if (!last && !paired) items.push({ label: t('Superset with the next one'), sub: t('Done back to back, resting after both.'), onPick: () => change((d) => pairNext(d, b.uid)) });
      if (!b.note && !noteOpen) items.push({ label: t('Add a note'), onPick: () => openNote(b.uid) });
      if (!first) items.push({ label: t('Move up'), onPick: () => change((d) => moveBlock(d, b.uid, -1)) });
      if (!last) items.push({ label: t('Move down'), onPick: () => change((d) => moveBlock(d, b.uid, 1)) });
      items.push({ label: t('Remove exercise'), danger: true, onPick: () => change((d) => ({ ...d, blocks: tidySupersets(d.blocks.filter((x) => x.uid !== b.uid)) })) });
      open('wmenu', { title: setName(b, custom), items });
    };

    // What to try, until the first set is done or the sets already aim at it.
    const work = b.sets.filter(isWork);
    const tip = live && b.kind === 'weight' && !b.sets.some((s) => s.done && isWork(s)) ? suggest(history.get(key)?.[0], fromRoutine ? work[0]?.aim?.reps ?? null : null, key, custom, f.unit) : null;
    const aimed = tip && work.every((s) => s.k === 'd' || (s.aim?.weight === tip.weight && s.aim?.reps === tip.reps));

    const grid: CSSProperties = { display: 'grid', gridTemplateColumns: `36px ${showLast ? 'minmax(0,1fr) ' : ''}${cols.map((c) => (showLast ? (c.key === 'r' ? '60px' : '72px') : 'minmax(0,1fr)')).join(' ')} 44px`, columnGap: 4, alignItems: 'center' };
    const head: CSSProperties = { fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--text2)', textAlign: 'center' };

    return (
      <div style={{ ...CARD, position: 'relative', padding: '16px 0 8px' }}>
        {b.ss && <span aria-hidden style={{ position: 'absolute', insetInlineStart: 0, top: 0, bottom: 0, width: 4, background: 'var(--purple)' }} />}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px 0 16px', paddingInline: '16px 8px' }}>
          <ExerciseMark equip={e?.equip} kind={b.kind} />
          <Pressable onClick={() => (e || history.has(key) ? go('wexercise', { key }) : menu())} className="hit" style={{ flex: 1, minWidth: 0, textAlign: 'start', cursor: 'pointer' }}>
            <span dir="auto" className="own-text" style={{ display: 'block', fontSize: 'var(--t-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.25 }}>{setName(b, custom) || t('Exercise')}</span>
            {b.ss && <span style={{ display: 'block', fontSize: 'var(--t-cap2)', fontWeight: 600, color: 'var(--purple)', marginTop: 2 }}>{t('Superset {n}', { n: b.ss })}</span>}
          </Pressable>
          <Pressable onClick={menu} aria-label={t('Options for {name}', { name: setName(b, custom) })} className="press92" style={{ width: 44, height: 44, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text2)', cursor: 'pointer' }}>
            <Dots />
          </Pressable>
        </div>

        {(b.note || noteOpen) && (
          <div style={{ padding: '8px 16px 0' }}>
            <input
              value={b.note}
              autoFocus={noteOpen && !b.note}
              onChange={(ev) => mine((x) => ({ ...x, note: ev.target.value }))}
              placeholder={t('e.g. seat on 4, elbows in')}
              aria-label={t('Note')}
              dir="auto"
              maxLength={300}
              style={{ width: '100%', height: 44, padding: 0, border: 'none', borderBottom: '1px solid var(--hairline)', outline: 'none', background: 'transparent', color: 'var(--text)', fontSize: 'var(--t-body)', fontFamily: 'inherit' }}
            />
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '12px 16px 0' }}>
          {b.kind !== 'cardio' && mode !== 'log' && (
            <Pressable onClick={restMenu} className="hit press92" style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 12px', borderRadius: 'var(--r-pill)', background: 'var(--surface2)', color: 'var(--text2)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer' }}>
              {t('Rest {time}', { time: restText(b.rest ?? f.rest) })}
            </Pressable>
          )}
          {tip && !aimed && (
            <Pressable
              onClick={() => {
                haptic(8);
                mine((x) => aimAt(x, tip.weight, tip.reps));
              }}
              className="hit press92"
              style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 12px', borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb, var(--indigo) 12%, transparent)', color: 'var(--indigo)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer' }}
            >
              {t('Try {set}', { set: `${weightText(tip.weight, f.unit)} × ${num(tip.reps)}` })}
            </Pressable>
          )}
        </div>

        <div style={{ padding: '8px 12px 0' }}>
          <div style={{ ...grid, padding: '4px 4px' }}>
            <span style={head}>{t('Set')}</span>
            {showLast && <span style={head}>{t('Last')}</span>}
            {cols.map((c) => (
              <span key={c.key} style={head}>{c.head}</span>
            ))}
            <span />
          </div>
          {b.sets.map((s, i) => {
            const rec = records?.get(s.uid);
            return (
              <div key={s.uid} style={{ ...grid, padding: '4px 4px', borderRadius: 'calc(var(--r-sm) * var(--sq))', background: s.done ? 'color-mix(in srgb, var(--success) 14%, transparent)' : 'transparent', transition: 'background .2s' }}>
                <Pressable onClick={() => setMenu(s, i)} aria-label={t('Set {n}: {kind}', { n: i + 1, kind: kindName(s.k) })} className="press92" style={{ height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                  <SetBadge label={labels[i]} k={s.k} />
                </Pressable>
                {showLast && (
                  <Pressable
                    onClick={() => {
                      if (!s.last || s.done) return;
                      haptic(8);
                      change((d) => mapSet(d, b.uid, s.uid, (x) => takeAim({ ...x, w: '', r: '', s: '', m: '', aim: { weight: x.last!.weight, reps: x.last!.reps, ...(x.last!.s ? { s: x.last!.s } : {}), ...(x.last!.m ? { m: x.last!.m } : {}) } }, b.kind, f)));
                    }}
                    aria-label={rec ? recordName(rec) : s.last ? t('Same as last time: {set}', { set: lastText(s, b.kind, f) }) : t('No set last time')}
                    style={{ minWidth: 0, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, fontSize: 'var(--t-foot)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', cursor: s.last && !s.done ? 'pointer' : 'default' }}
                  >
                    {rec ? <Trophy size={20} /> : <bdi>{lastText(s, b.kind, f)}</bdi>}
                  </Pressable>
                )}
                {cols.map((c) => (
                  <Cell
                    key={c.key}
                    value={s[c.key]}
                    onChange={(v) => change((d) => mapSet(d, b.uid, s.uid, (x) => ({ ...x, [c.key]: v })))}
                    placeholder={live ? aimFor(s, c.key, f) || '–' : '–'}
                    label={t('{field}, set {n}', { field: c.name, n: i + 1 })}
                    decimal={c.decimal}
                    done={s.done}
                  />
                ))}
                {live ? (
                  <Pressable onClick={() => tick(s)} aria-pressed={!!s.done} aria-label={t('Set {n} done', { n: i + 1 })} className="press92" style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                    <span style={{ width: 32, height: 32, borderRadius: 'calc(var(--r-sm) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', background: s.done ? 'var(--success)' : 'var(--surface2)', color: s.done ? 'var(--on-accent)' : 'var(--text3)', transition: 'background .15s' }}>
                      <Check />
                    </span>
                  </Pressable>
                ) : b.sets.length > 1 ? (
                  <Pressable onClick={() => mine((x) => ({ ...x, sets: x.sets.filter((y) => y.uid !== s.uid) }))} aria-label={t('Remove set {n}', { n: i + 1 })} className="press92" style={{ width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text3)', cursor: 'pointer' }}>
                    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }}><path d="M4 4l8 8M12 4l-8 8" /></svg>
                  </Pressable>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
        <Pressable block onClick={() => (haptic(8), mine((x) => addSet(x, f, typed)))} className="pressRow" style={{ minHeight: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
          <Plus size={16} />
          {t('Add set')}
        </Pressable>
      </div>
    );
  },
  // `records` is a new map on every tick; only this block's own part of it matters.
  (a, b) => a.b === b.b && a.first === b.first && a.last === b.last && a.paired === b.paired && a.f === b.f && a.custom === b.custom && a.history === b.history && a.noteOpen === b.noteOpen && a.recordKey === b.recordKey && a.fromRoutine === b.fromRoutine
);

export function BlocksEditor({ slot, mode, draft, f, custom, history, records }: { slot: Slot; mode: Mode; draft: Draft; f: Fit; custom?: CustomExercise[]; history: History; records?: Map<string, RecordKind> }) {
  const { go } = useStore();
  const [note, setNote] = useState<string | null>(null);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {draft.blocks.map((b, i) => (
        <Block
          key={b.uid}
          slot={slot}
          mode={mode}
          b={b}
          first={i === 0}
          last={i === draft.blocks.length - 1}
          paired={!!b.ss && draft.blocks[i + 1]?.ss === b.ss}
          f={f}
          custom={custom}
          history={history}
          fromRoutine={!!draft.routineId}
          noteOpen={note === b.uid}
          openNote={setNote}
          records={records}
          recordKey={b.sets.map((s) => records?.get(s.uid) ?? '').join()}
        />
      ))}
      <Pressable
        block
        onClick={() => go('wpick', { into: slot })}
        className="press99"
        style={{ minHeight: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1.5px dashed color-mix(in srgb,var(--indigo) 40%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}
      >
        <Plus />
        {t('Add exercises')}
      </Pressable>
    </div>
  );
}
