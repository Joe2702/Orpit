import React, { useState } from 'react';
import { useUnsaved } from '../lib/unsaved';
import { useStore } from '../store';
import { api } from '../api';
import { chip, Pressable } from '../ui';
import { IconTrash } from '../icons';
import { CIcon, CTR_ICONS } from '../lib/iconPaths';
import { elapsed, formatElapsed } from '../lib/since';
import { t } from '../i18n';
import { PICK_COLORS } from '../lib/palette';
import { colorName } from '../lib/pages';
import { notYetHad } from '../lib/presets';

const label = (text: string) => (
  <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{text}</div>
);
const input: React.CSSProperties = {
  width: '100%', height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)',
  background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none',
};
const swatch = (c: string, active: boolean): React.CSSProperties => ({
  width: 38, height: 38, borderRadius: '50%', cursor: 'pointer', flex: 'none',
  background: `var(--${c})`, transition: 'all .15s',
  boxShadow: active ? `0 0 0 3px var(--surface),0 0 0 5px var(--${c})` : '0 0 0 0 transparent',
});

/** Local YYYY-MM-DD — toISOString would hand back yesterday west of Greenwich. */
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// A few starting points, because the blank form doesn't suggest what this is
// for. "Since born" is the one that makes the feature click.
const SUGGESTIONS: { name: string; icon: string; color: string }[] = [
  { name: t('No sugar'), icon: 'drop', color: 'teal' },
  { name: t('Vegan'), icon: 'flame', color: 'emerald' },
  { name: t('Together'), icon: 'heart', color: 'coral' },
  { name: t('Since born'), icon: 'star', color: 'indigo' },
  { name: t('Sober'), icon: 'target', color: 'blue' },
  { name: t('Quit smoking'), icon: 'bolt', color: 'warning' },
];

export function MilestoneSheet() {
  const { state, sheetData, closeSheet, mutate, haptic } = useStore();
  const editId: string | null = sheetData?.id ?? null;
  const ideas = notYetHad(SUGGESTIONS, state!.milestones);
  const [name, setName] = useState<string>(sheetData?.name ?? '');
  const [since, setSince] = useState<string>(sheetData?.since ?? todayISO());
  const [color, setColor] = useState<string>(sheetData?.color ?? 'indigo');
  const [icon, setIcon] = useState<string>(sheetData?.icon ?? 'star');
  useUnsaved([name, since, color, icon]);

  const canSave = !!name.trim() && /^\d{4}-\d{2}-\d{2}$/.test(since);
  // Noon, so the date can't drift a day either way through a timezone.
  const preview = canSave ? formatElapsed(elapsed(new Date(`${since}T12:00:00`).getTime())) : '';

  const save = () => {
    if (!canSave) return;
    haptic();
    const body = { name: name.trim(), since, color, icon };
    mutate(
      () => (editId ? api.editMilestone(editId, body) : api.addMilestone(body)),
      editId ? t('Milestone updated') : t('Milestone added')
    ).catch(() => {});
    closeSheet();
  };

  const del = () => {
    if (!editId) return;
    haptic();
    mutate(() => api.deleteMilestone(editId), t('Milestone removed')).catch(() => {});
    closeSheet();
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 20px' }}>
        {editId ? t('Edit milestone') : t('Counting since')}
      </div>

      {!editId && ideas.length > 0 && (
        <>
          {label(t('Suggestions'))}
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4, marginBottom: 20 }}>
            {ideas.map((s) => (
              <Pressable
                key={s.name}
                onClick={() => { setName(s.name); setIcon(s.icon); setColor(s.color); }}
                style={{ ...chip(false, `var(--${s.color})`), flex: 'none' }}
              >
                {s.name}
              </Pressable>
            ))}
          </div>
        </>
      )}

      {label(t('What are you counting?'))}
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('e.g. No sugar')}
        maxLength={60}
        style={{ ...input, marginBottom: 20 }}
      />

      {label(t('Since'))}
      {/* No `max` on the date: the whole point is entering something long past,
          and a birth date is decades back. A future date is caught on save. */}
      <input
        type="date"
        aria-label={t('Since')}
        value={since}
        onChange={(e) => e.target.value && setSince(e.target.value)}
        style={{ ...input, fontWeight: 600 }}
      />
      <div style={{ fontSize: 'var(--t-foot)', color: preview ? 'var(--text)' : 'var(--text2)', fontWeight: 600, margin: '8px 2px 20px', minHeight: 18 }}>
        {preview}
      </div>

      {label(t('Color'))}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 20, paddingInlineStart: 2 }}>
        {PICK_COLORS.map((c) => (
          <Pressable aria-pressed={color === c} aria-label={colorName(c)} key={c} onClick={() => setColor(c)} style={{ ...swatch(c, color === c), width: 34, height: 34 }} />
        ))}
      </div>

      {label(t('Icon'))}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,1fr)', gap: 8, marginBottom: 24 }}>
        {CTR_ICONS.map((ic) => (
          <Pressable aria-label={ic} aria-pressed={icon === ic}
            key={ic}
            onClick={() => setIcon(ic)}
            style={{
              width: '100%', aspectRatio: '1', borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center',
              justifyContent: 'center', cursor: 'pointer', transition: 'all .15s',
              border: `1px solid ${icon === ic ? 'var(--indigo)' : 'var(--border)'}`,
              background: icon === ic ? 'color-mix(in srgb,var(--indigo) 10%,var(--surface))' : 'var(--surface)',
            }}
          >
            <CIcon icon={ic} color={icon === ic ? 'var(--indigo)' : 'var(--text2)'} size={20} />
          </Pressable>
        ))}
      </div>

      <Pressable block
        onClick={save}
        className={canSave ? 'press99' : undefined}
        style={{
          background: canSave ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))',
          color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center',
          justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: canSave ? 'pointer' : 'default',
        }}
      >
        {editId ? t('Save changes') : t('Start counting')}
      </Pressable>
      {editId && (
        <Pressable block
          onClick={del}
          className="press99"
          style={{
            height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)',
            fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginTop: 8,
          }}
        >
          <IconTrash />{t('Remove')}
        </Pressable>
      )}
    </div>
  );
}
