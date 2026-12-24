import React, { useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore, type SheetKind } from '../store';
import { api } from '../api';
import { DEFAULT_SECTIONS, MAX_SECTIONS, blankSection, clashes, sectionsOf, sectionsToSave, sectionsValid } from '../lib/sections';
import { toggleTrack, toggleKnob, Pressable } from '../ui';
import { t, tData, tn } from '../i18n';
import type { DaySection } from '../types';

const shown = (list: readonly DaySection[]) => list.map((s) => ({ ...s, name: tData(s.name) }));

/**
 * Times of day: the sections a person's day is split into (Wake up from 5:00,
 * Morning from 8:00…), each running until the next one starts, and the switch
 * that locks a habit once its time has passed. Opened from the Habits screen,
 * and from the habit editor, which it goes back to when it's saved.
 */
export function TimesSheet() {
  const { state, sheetData, open, closeSheet, mutateOpt, haptic } = useStore();
  const profile = state!.profile;
  const back = sheetData?.back as { kind: SheetKind; data: { unsaved?: boolean } } | undefined;
  const initial = shown(sectionsOf(profile));
  const [list, setList] = useState<DaySection[]>(initial);
  const [lock, setLock] = useState<boolean>(!!profile.sectionLock);
  // The habit it goes back to is only here till then: closing this loses that too.
  useUnsaved([list, lock], !!back?.data.unsaved);

  const counts = new Map<string, number>();
  for (const h of state!.habits) if (!h.archived && h.slot) counts.set(h.slot, (counts.get(h.slot) || 0) + 1);

  const clash = (s: DaySection) => clashes(list, s);
  const valid = sectionsValid(list);

  const edit = (id: string, patch: Partial<DaySection>) => setList((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const remove = (id: string) => setList((l) => l.filter((s) => s.id !== id));
  const add = () => setList((l) => [...l, blankSection(l)]);

  const done = () => (back ? open(back.kind, back.data) : closeSheet());

  const save = () => {
    if (!valid) return;
    haptic();
    const sections = sectionsToSave(list, tData);
    const changed = JSON.stringify(sections ?? shown(DEFAULT_SECTIONS)) !== JSON.stringify(initial) || lock !== !!profile.sectionLock;
    if (changed)
      mutateOpt(
        (s) => ({ ...s, profile: { ...s.profile, sections, sectionLock: lock } }),
        () => api.updateMe({ sections, sectionLock: lock }),
        t('Times of day saved')
      ).catch(() => {});
    done();
  };

  const field: React.CSSProperties = { height: 48, borderRadius: 'calc(var(--r-sm) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 12px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none' };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 8px' }}>{t('Times of day')}</div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', lineHeight: 1.5, marginBottom: 20 }}>
        {t('Each one runs until the next begins, and the last until midnight. Habits without a time are All day.')}
      </div>

      {list.map((s) => (
        <div key={s.id} style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input value={s.name} onChange={(e) => edit(s.id, { name: e.target.value })} placeholder={t('Name')} maxLength={40} aria-label={t('Name')} style={{ ...field, flex: 1, minWidth: 0 }} />
            <input
              type="time"
              value={s.start}
              onChange={(e) => e.target.value && edit(s.id, { start: e.target.value })}
              aria-label={t('Starts at')}
              style={{ ...field, width: 112, fontWeight: 600, borderColor: clash(s) ? 'var(--danger)' : 'var(--border)' }}
            />
            <Pressable
              aria-label={t('Remove {name}', { name: s.name || t('this time') })}
              onClick={() => list.length > 1 && remove(s.id)}
              className="press99"
              style={{ width: 40, height: 48, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: list.length > 1 ? 'pointer' : 'default', opacity: list.length > 1 ? 1 : 0.3 }}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden style={{ fill: 'none', stroke: 'var(--text2)', strokeWidth: 2, strokeLinecap: 'round' }}>
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
            </Pressable>
          </div>
          {(counts.get(s.id) || clash(s)) && (
            <div style={{ fontSize: 'var(--t-foot)', color: clash(s) ? 'var(--danger)' : 'var(--text3)', margin: '4px 4px 0' }}>
              {clash(s) ? t('Two times can’t start at the same moment.') : tn(counts.get(s.id)!, '{n} habit', '{n} habits')}
            </div>
          )}
        </div>
      ))}

      {list.length < MAX_SECTIONS && (
        <Pressable block
          onClick={add}
          className="press99"
          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 48, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1.5px dashed color-mix(in srgb,var(--indigo) 40%,var(--border))', color: 'var(--indigo)', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer', background: 'color-mix(in srgb,var(--indigo) 6%,transparent)', marginBottom: 8 }}
        >
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'var(--indigo)', strokeWidth: 2.2, strokeLinecap: 'round' }}>
            <path d="M10 4v12M4 10h12" />
          </svg>
          {t('Add a time')}
        </Pressable>
      )}
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text3)', marginBottom: 24, marginInline: 4 }}>{t('Removing a time moves its habits to All day.')}</div>

      <Pressable block
        role="switch"
        aria-checked={lock}
        onClick={() => setLock(!lock)}
        className="pressRow"
        style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px', marginBottom: 20, cursor: 'pointer' }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Lock habits once their time has passed')}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 2, lineHeight: 1.45 }}>
            {t('A Wake up habit can’t be ticked once Morning starts, today or any earlier day. All-day habits never lock.')}
          </div>
        </div>
        <div style={toggleTrack(lock)}>
          <div style={toggleKnob(lock)} />
        </div>
      </Pressable>

      <Pressable block
        onClick={save}
        style={{ background: valid ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: valid ? 'pointer' : 'default', transition: 'all .2s' }}
      >
        {back ? t('Save and go back') : t('Save')}
      </Pressable>
      {sectionsToSave(list, tData) !== null && (
        <Pressable block onClick={() => setList(shown(DEFAULT_SECTIONS))} className="press99" style={{ height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer', marginTop: 8 }}>
          {t('Back to Orpit’s four')}
        </Pressable>
      )}
    </div>
  );
}
