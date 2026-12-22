import React, { useState } from 'react';
import { useStore } from '../store';
import { api } from '../api';
import { daysLabel, fmtClock, parseClock } from '../lib/format';
import { HABIT_PRESETS, notYetHad } from '../lib/presets';
import { IconTrash } from '../icons';
import { toggleTrack, toggleKnob, Pressable } from '../ui';
import { Glyph } from '../lib/appIcons';
import { t, tData } from '../i18n';
import { sectionsOf } from '../lib/sections';
import { PICK_COLORS } from '../lib/palette';
import { dayLetter, dayName } from '../lib/period';
import { colorName } from '../lib/pages';

const COLORS = PICK_COLORS;

export function HabitSheet() {
  const { state, sheetData, open, closeSheet, mutateOpt, haptic, confirm, showToast } = useStore();
  const editId: string | null = sheetData?.id ?? null;
  const ideas = notYetHad(HABIT_PRESETS, state!.habits.filter((h) => !h.archived));
  const [name, setName] = useState<string>(sheetData?.name ?? '');
  const [color, setColor] = useState<string>(sheetData?.color ?? 'teal');
  const [days, setDays] = useState<string>(
    /^[01]{7}$/.test(sheetData?.days) ? sheetData.days : '1111111'
  );
  const [why, setWhy] = useState<string>(sheetData?.why ?? '');
  const [cue, setCue] = useState<string>(sheetData?.cue ?? '');
  const [hReminder, setHReminder] = useState<string>(sheetData?.reminderTime ?? '');
  const [paused, setPaused] = useState<boolean>(!!sheetData?.paused);
  // Its time of day (lib/sections.ts), or null for All day.
  const sections = sectionsOf(state?.profile);
  const [slot, setSlot] = useState<string | null>(sections.some((s) => s.id === sheetData?.slot) ? sheetData.slot : null);
  // Editing the times leaves this sheet; the draft rides along and comes back.
  const editTimes = () =>
    open('times', { back: { kind: 'habit', data: { ...sheetData, name, color, days, why, cue, reminderTime: hReminder || null, paused, slot } } });

  const toggleDay = (i: number) => {
    const arr = days.split('');
    arr[i] = arr[i] === '1' ? '0' : '1';
    const next = arr.join('');
    if (next.includes('1')) setDays(next); // keep at least one day on
  };

  const canSave = !!name.trim();

  // The schedule label is derived from the chosen days (replaces the old target picker).
  // An optimistic row still carries a temporary id until the server replies —
  // editing it then would hit a record that doesn't exist yet.
  const pending = !!editId && editId.startsWith('tmp_');

  const save = () => {
    if (!canSave) return;
    if (pending) {
      showToast(t('Still saving. Try again in a moment.'));
      return;
    }
    haptic();
    const body = {
      name: name.trim(),
      color,
      target: daysLabel(days),
      days,
      why: why.trim() || null,
      cue: cue.trim() || null,
      reminderTime: hReminder || null,
      paused,
      archived: false,
      slot,
    };
    if (editId) {
      mutateOpt(
        (s) => ({ ...s, habits: s.habits.map((hb) => (hb.id === editId ? { ...hb, ...body } : hb)) }),
        () => api.editHabit(editId, body),
        t('Habit updated')
      ).catch(() => {});
    } else {
      const tempId = 'tmp_' + Date.now();
      mutateOpt(
        (s) => ({
          ...s,
          habits: [
            ...s.habits,
            { id: tempId, ...body, locked: false, paused: false, archived: false, why: body.why ?? null, cue: body.cue ?? null, reminderTime: body.reminderTime ?? null },
          ],
        }),
        () => api.addHabit(body),
        t('Habit added')
      ).catch(() => {});
    }
    closeSheet();
  };

  // Archiving hides the habit but keeps every check-in — the safe alternative
  // to deleting, which destroys history for good.
  const archive = async () => {
    if (!editId) return;
    if (!(await confirm({
      title: t('Archive this habit?'),
      message: t('It disappears from your lists, but its history is kept. You can\'t undo this from the app yet.'),
      confirmLabel: t('Archive'),
    }))) return;
    haptic();
    mutateOpt(
      (s) => ({ ...s, habits: s.habits.map((hb) => (hb.id === editId ? { ...hb, archived: true } : hb)) }),
      () => api.editHabit(editId, { name: name.trim(), color, target: daysLabel(days), days, why: why.trim() || null, cue: cue.trim() || null, reminderTime: hReminder || null, paused, archived: true, slot }),
      t('Habit archived')
    ).catch(() => {});
    closeSheet();
  };

  const del = async () => {
    if (!editId) return;
    if (pending) {
      showToast(t('Still saving. Try again in a moment.'));
      return;
    }
    if (!(await confirm({ title: t('Delete this habit?'), message: t('It and all its check-ins will be removed.') }))) return;
    haptic();
    mutateOpt(
      (s) => ({
        ...s,
        habits: s.habits.filter((hb) => hb.id !== editId),
        checkins: s.checkins.filter((c) => c.habitId !== editId),
      }),
      () => api.deleteHabit(editId),
      t('Habit deleted')
    ).catch(() => {});
    closeSheet();
  };

  return (
    <div style={{ padding: '4px 20px 32px' }}>
      <div style={{ fontSize: 'var(--t-title2)', fontWeight: 700, letterSpacing: '-.02em', color: 'var(--text)', margin: '8px 0 20px' }}>
        {editId ? t('Edit habit') : t('Add habit')}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Name')}</div>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={t('e.g. Morning walk')}
        style={{ width: '100%', height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', marginBottom: editId ? 24 : 16 }}
      />

      {!editId && ideas.length > 0 && (
        <>
          <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Suggestions')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
            {ideas.map((p) => (
              <Pressable
                key={p.name}
                onClick={() => {
                  setName(p.name);
                  setColor(p.color);
                  setDays(p.days);
                }}
                className="pressRow"
                style={{ padding: '8px 12px', borderRadius: 'var(--r-pill)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer', border: `1.5px solid color-mix(in srgb,var(--${p.color}) 45%,var(--border))`, background: `color-mix(in srgb,var(--${p.color}) 10%,transparent)`, color: `var(--${p.color})` }}
              >
                {p.name}
              </Pressable>
            ))}
          </div>
        </>
      )}

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 12 }}>{t('Color')}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 24, paddingInlineStart: 2 }}>
        {COLORS.map((c) => (
          <Pressable aria-label={colorName(c)} aria-pressed={color === c}
            key={c}
            onClick={() => setColor(c)}
            style={{ width: 38, height: 38, borderRadius: '50%', cursor: 'pointer', flex: 'none', background: `var(--${c})`, transition: 'all .15s', boxShadow: color === c ? `0 0 0 3px var(--surface),0 0 0 5px var(--${c})` : '0 0 0 0 transparent' }}
          />
        ))}
      </div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Days of the week')}</div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
        {[0, 1, 2, 3, 4, 5, 6].map(dayLetter).map((lbl, i) => {
          const on = days[i] === '1';
          return (
            <Pressable
              key={i}
              aria-label={dayName(i)}
              aria-pressed={on}
              onClick={() => toggleDay(i)}
              style={{
                flex: 1,
                height: 42,
                borderRadius: 'calc(var(--r-sm) * var(--sq))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 'var(--t-sub)',
                fontWeight: 700,
                cursor: 'pointer',
                transition: 'all .15s',
                border: `1.5px solid ${on ? 'var(--indigo)' : 'var(--border)'}`,
                background: on ? 'var(--indigo)' : 'var(--surface)',
                color: on ? '#fff' : 'var(--text2)',
              }}
            >
              {lbl}
            </Pressable>
          );
        })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 20 }}>
        {t('This habit only appears on the days you pick.')}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
        <div style={{ flex: 1, fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)' }}>{t('Time of day')}</div>
        <Pressable inline onClick={editTimes} className="hit" style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--indigo)', cursor: 'pointer' }}>
          {t('Edit times')}
        </Pressable>
      </div>
      <div role="radiogroup" aria-label={t('Time of day')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        {[null, ...sections].map((s) => {
          const on = (s?.id ?? null) === slot;
          return (
            <Pressable
              key={s?.id ?? 'all'}
              role="radio"
              aria-checked={on}
              onClick={() => setSlot(s?.id ?? null)}
              className="pressRow"
              style={{ padding: '8px 12px', borderRadius: 'var(--r-pill)', fontSize: 'var(--t-foot)', fontWeight: 600, cursor: 'pointer', border: `1.5px solid ${on ? 'var(--indigo)' : 'var(--border)'}`, background: on ? 'var(--indigo)' : 'var(--surface)', color: on ? 'var(--on-accent)' : 'var(--text2)', transition: 'all .15s' }}
            >
              {s ? tData(s.name) : t('All day')}
              {s && <span style={{ fontWeight: 400, opacity: 0.75, marginInlineStart: 4 }}>{fmtClock(parseClock(s.start))}</span>}
            </Pressable>
          );
        })}
      </div>
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 20 }}>
        {state?.profile.sectionLock && slot ? t('Locked once its time has passed.') : t('Groups it on Today with the others due then.')}
      </div>

      {/* The plan, before the reason: saying when and where you'll do it is
          what most reliably turns an intention into the act. */}
      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('When and where (optional)')}</div>
      <input
        value={cue}
        onChange={(e) => setCue(e.target.value)}
        placeholder={t('e.g. After my morning coffee, at my desk')}
        maxLength={120}
        style={{ width: '100%', height: 50, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', marginBottom: 8 }}
      />
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 20 }}>{t('People who plan the moment are far more likely to follow through.')}</div>

      <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>{t('Why this matters (optional)')}</div>
      <input
        value={why}
        onChange={(e) => setWhy(e.target.value)}
        placeholder={t('e.g. so I have energy for my kids')}
        maxLength={200}
        style={{ width: '100%', height: 50, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid var(--border)', background: 'var(--bg)', padding: '0 16px', fontSize: 'var(--t-sub)', color: 'var(--text)', outline: 'none', marginBottom: 8 }}
      />
      <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', marginBottom: 20 }}>{t('Shown when you\'re slipping, as a nudge.')}</div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px', marginBottom: 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{t('Its own reminder')}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>{t('Leave empty to use the daily one')}</div>
        </div>
        <input
          type="time"
          aria-label={t('Its own reminder')}
          value={hReminder}
          onChange={(e) => setHReminder(e.target.value)}
          style={{ fontSize: 'var(--t-sub)', fontWeight: 700, color: 'var(--text)', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', borderRadius: 'calc(var(--r-sm) * var(--sq))', padding: '8px 8px', outline: 'none' }}
        />
      </div>

      {editId && (
        <Pressable block
          onClick={() => setPaused(!paused)}
          className="pressRow"
          role="switch"
          aria-checked={paused}
          style={{ display: 'flex', alignItems: 'center', gap: 12, background: paused ? 'color-mix(in srgb,var(--warning) 12%,var(--surface))' : 'var(--bg)', border: `1px solid ${paused ? 'color-mix(in srgb,var(--warning) 35%,var(--border))' : 'var(--border)'}`, borderRadius: 'calc(var(--r-md) * var(--sq))', padding: '12px 16px', marginBottom: 20, cursor: 'pointer' }}
        >
          <Glyph name={paused ? 'pause' : 'play'} size={19} color={paused ? 'var(--warning)' : 'var(--text2)'} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 'var(--t-body)', fontWeight: 400, color: 'var(--text)' }}>{paused ? t('Paused') : t('Pause this habit')}</div>
            <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', marginTop: 1 }}>
              {t('Travelling or unwell? Pausing hides it without breaking your run.')}
            </div>
          </div>
          <div style={toggleTrack(paused)}>
            <div style={toggleKnob(paused)} />
          </div>
        </Pressable>
      )}

      <Pressable block
        onClick={save}
        style={{ background: canSave ? 'var(--indigo)' : 'color-mix(in srgb,var(--indigo) 40%,var(--surface))', color: 'var(--on-accent)', height: 54, borderRadius: 'calc(var(--r-md) * var(--sq))', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: canSave ? 'pointer' : 'default', marginTop: 8, transition: 'all .2s' }}
      >
        {editId ? t('Save changes') : t('Create habit')}
      </Pressable>

      {editId && (
        <Pressable block
          onClick={archive}
          className="press99"
          style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: 'var(--card-line) solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text2)', cursor: 'pointer', marginTop: 8 }}
        >
          {t('Archive (keeps your history)')}
        </Pressable>
      )}

      {editId && (
        <Pressable block onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginTop: 8 }}>
          <IconTrash />
          {t('Delete habit')}
        </Pressable>
      )}
    </div>
  );
}
