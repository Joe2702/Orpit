import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../../store';
import { api } from '../../api';
import { PaperDesk } from '../../PaperDesk';
import { cleanPage, isBlank, lastLook } from '../../lib/pages';
import { dayKey } from '../../lib/format';
import { putLive } from '../../lib/live';
import { useSaved, useUnsaved } from '../../lib/unsaved';
import type { Page } from '../../types';
import { t } from '../../i18n';
import { Failed, Pill } from './parts';

/**
 * A note written for friends, on the same paper as a journal page. A new one
 * goes nowhere until Share, where who reads it is chosen; one that's shared
 * already changes for them on Save. Leaving with something unsaved asks.
 */
export function SharedNoteEdit() {
  const { screenData, back, open, showToast, haptic } = useStore();
  const id = typeof screenData?.id === 'string' ? screenData.id : null;
  const people: string[] = Array.isArray(screenData?.people) ? screenData.people : [];
  const [page, setPage] = useState<Page | null>(() => (id ? null : { day: dayKey(), body: '', strokes: [], ts: 0, ...lastLook() }));
  const [title, setTitle] = useState('');
  const [loadKey, setLoadKey] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edits, setEdits] = useState(0);
  const latest = useRef(page);
  latest.current = page;
  const saved = useSaved();
  // What's drawn is a lot to compare on every keystroke, so changes are counted instead.
  useUnsaved([edits]);

  const load = () => {
    if (!id) return;
    setFailed(null);
    api.sharedNote(id).then(
      (n) => {
        setPage(cleanPage(dayKey(), { ...n, day: undefined }, n.ts));
        setTitle(n.title ?? '');
        setLoadKey((k) => k + 1);
      },
      (e) => setFailed(e instanceof Error ? e.message : t('Something went wrong'))
    );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id]);

  const finish = async () => {
    const p = latest.current;
    if (!p || busy) return;
    if (isBlank(p)) return showToast(t('Write something first'));
    const { body, typeface, size, ink, paper, strokes } = cleanPage(p.day, p);
    const note = { title: title.trim() || null, body, typeface, size, ink, paper, strokes };
    if (!id) {
      open('shareNote', {
        draft: note,
        people,
        done: () => {
          saved();
          back();
        },
      });
      return;
    }
    haptic();
    setBusy(true);
    try {
      putLive('notes', (await api.editSharedNote(id, note)).notes);
      saved();
      back();
    } catch (e) {
      showToast(e instanceof Error ? e.message : t('Could not save that'));
      setBusy(false);
    }
  };

  return (
    <PaperDesk
      title={
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setEdits((n) => n + 1);
          }}
          dir={title ? 'auto' : undefined}
          placeholder={t('Title')}
          aria-label={t('Title')}
          maxLength={80}
          className="display"
          style={{ width: '100%', minWidth: 0, border: 'none', outline: 'none', background: 'transparent', padding: 0, fontSize: 'var(--t-title2)', lineHeight: 1.2, color: 'var(--text)' }}
        />
      }
      label={t('Shared note')}
      said=""
      page={page}
      look={page ?? lastLook()}
      loadKey={loadKey}
      change={(fn) => {
        setPage((cur) => (cur ? fn(cur) : cur));
        setEdits((n) => n + 1);
      }}
      end={page && <Pill busy={busy} onClick={() => void finish()}>{id ? t('Save') : t('Share')}</Pill>}
      instead={failed && <Failed why={failed} again={load} />}
    />
  );
}
