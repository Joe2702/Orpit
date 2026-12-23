import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useStore } from '../../store';
import { useGym, useGymActions } from '../../lib/useGym';
import { changeDraft, useDraft, writeDraft } from '../../lib/gymStore';
import { inUnits, liveRecords, tally } from '../../lib/gymDraft';
import { clock, recordName, volumeText } from '../../lib/gym';
import { cancelRest } from '../../lib/notify';
import { Pressable } from '../../ui';
import { t, tData, tn } from '../../i18n';
import { BlocksEditor } from './BlocksEditor';
import { Button, Nothing, Page, useNow } from './bits';

// Started from Today: the request is good once, so coming back to this page later doesn't start another.
let begun = 0;

/** A workout while it's happening: every set ticked as it's done, last time's numbers beside it, and a rest that times itself. */
export function WLive() {
  const { state, go, jump, confirm, showToast, haptic, open, screenData } = useStore();
  const { f, custom, history } = useGym();
  const { start, begin, refresh } = useGymActions();
  const d = useDraft('live');
  const ask = screenData?.start as { id: string | null; at: number } | undefined;
  const asked = !!ask && !d && ask.at > begun && Date.now() - ask.at < 60_000;
  useLayoutEffect(() => {
    if (!ask || !asked) return;
    begun = ask.at;
    haptic(14);
    const routine = state!.wTemplates.find((r) => r.id === ask.id);
    begin(routine ? { routine } : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);

  // Units switched in Settings while it was going, and last time's numbers brought up to date.
  useEffect(() => {
    changeDraft('live', (x) => refresh(inUnits(x, f)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.unit, f.dist, history]);

  useAwake(!!d && f.awake);

  const records = useMemo(() => (d ? liveRecords(d, history, f, custom) : new Map()), [d, history, f, custom]);
  // Say so the moment a set beats everything before it.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(records.keys());
      return;
    }
    for (const [uid, kind] of records) {
      if (seen.current.has(uid)) continue;
      seen.current.add(uid);
      haptic([14, 70, 28]);
      showToast(t('New record: {what}', { what: recordName(kind) }), undefined, 'trophy');
    }
  }, [records, showToast, haptic]);

  if (asked) return null;
  if (!d)
    return (
      <Page>
        <LiveHead onFinish={null} startedAt={null} />
        <Nothing title={t('No workout going')} body={t('Start one and every set you tick is kept here, even if the app closes.')}>
          <Button label={t('Start an empty workout')} onClick={() => start(null)} />
        </Nothing>
      </Page>
    );

  const sum = tally(d, f);
  const discard = async () => {
    if (!(await confirm({ title: t('Throw this workout away?'), message: sum.done ? tn(sum.done, '{n} set you ticked is deleted.', '{n} sets you ticked are deleted.') : undefined, confirmLabel: t('Throw away'), danger: true }))) return;
    writeDraft('live', null);
    void cancelRest();
    jump('workouts');
  };
  const finish = () => {
    if (!d.blocks.length) {
      showToast(t('Add an exercise first'));
      return;
    }
    go('wfinish');
  };

  return (
    <div style={{ paddingBottom: d.rest ? 112 : 24, animation: 'fadeIn .35s ease' }}>
      <LiveHead onFinish={finish} startedAt={d.startedAt} />
      <div style={{ padding: '8px 20px 0' }}>
        <input
          value={tData(d.name)}
          onChange={(e) => changeDraft('live', (x) => ({ ...x, name: e.target.value }))}
          placeholder={t('Workout')}
          aria-label={t('Workout name')}
          dir="auto"
          maxLength={60}
          className="display own-text"
          style={{ width: '100%', border: 'none', outline: 'none', background: 'transparent', padding: 0, height: 48, fontSize: 'var(--t-large)', color: 'var(--text)' }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, fontSize: 'var(--t-sub)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>
          <span>{tn(sum.total, '{done} of {n} set', '{done} of {n} sets', { done: sum.done })}</span>
          {sum.volume > 0 && <span>· {volumeText(sum.volume, f.unit)}</span>}
        </div>
        <div aria-hidden style={{ height: 4, borderRadius: 'var(--r-pill)', background: 'var(--surface2)', overflow: 'hidden', marginBottom: 20 }}>
          <div style={{ height: '100%', width: `${sum.total ? (sum.done / sum.total) * 100 : 0}%`, borderRadius: 'var(--r-pill)', background: 'var(--area-workouts)', transition: 'width .3s ease' }} />
        </div>
        <BlocksEditor slot="live" mode="live" draft={d} f={f} custom={custom} history={history} records={records} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 24 }}>
          {d.blocks.length > 0 && <Button label={t('Finish workout')} onClick={finish} />}
          <Button
            kind="plain"
            label={t('Rest after each set: {time}', { time: f.rest ? clock(f.rest) : t('Off') })}
            onClick={() => open('wmenu', { title: t('Rest timer'), sub: t('Change it for one exercise from the menu beside its name.'), body: <RestChoices /> })}
          />
          <Button kind="danger" label={t('Throw away')} onClick={discard} />
        </div>
      </div>
    </div>
  );
}

function RestChoices() {
  const { f } = useGym();
  const { saveFitness } = useGymActions();
  const { closeSheet } = useStore();
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
      {[0, 30, 60, 90, 120, 150, 180, 240, 300].map((n) => (
        <Pressable
          key={n}
          aria-pressed={f.rest === n}
          onClick={() => {
            saveFitness({ rest: n });
            closeSheet();
          }}
          className="press92"
          style={{ minHeight: 44, padding: '8px 16px', borderRadius: 'var(--r-pill)', fontSize: 'var(--t-sub)', fontWeight: 600, cursor: 'pointer', background: f.rest === n ? 'var(--indigo)' : 'var(--surface)', color: f.rest === n ? 'var(--on-accent)' : 'var(--text)', border: '1px solid var(--border)' }}
        >
          {n ? clock(n) : t('Off')}
        </Pressable>
      ))}
    </div>
  );
}

/** Stays at the top while the sets scroll: put it away, the clock, finish. */
function LiveHead({ onFinish, startedAt }: { onFinish: (() => void) | null; startedAt: number | null }) {
  const { back } = useStore();
  const now = useNow(1000, startedAt != null);
  return (
    <div style={{ position: 'sticky', top: 0, zIndex: 6, display: 'flex', alignItems: 'center', gap: 12, padding: '8px 20px', background: 'var(--bg)' }}>
      {/* Over the status bar too, or the sets scrolling by show above the header. */}
      <div aria-hidden style={{ position: 'absolute', insetInline: 0, bottom: '100%', height: 'env(safe-area-inset-top)', background: 'var(--bg)' }} />
      <Pressable onClick={back} aria-label={t('Hide the workout and keep it going')} className="press92" style={{ width: 44, height: 44, flex: 'none', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface)', border: 'var(--card-line) solid var(--border)', cursor: 'pointer' }}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden style={{ fill: 'none', stroke: 'var(--text)', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }}><path d="M5 8l5 5 5-5" /></svg>
      </Pressable>
      <div role="timer" aria-label={t('Time so far')} style={{ flex: 1, textAlign: 'center', fontSize: 'var(--t-title3)', fontWeight: 700, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
        {startedAt != null && clock(Math.max(0, Math.floor((now - startedAt) / 1000)))}
      </div>
      {onFinish ? (
        <Pressable onClick={onFinish} className="press99" style={{ height: 44, padding: '0 20px', borderRadius: 'var(--r-pill)', background: 'var(--indigo)', color: 'var(--on-accent)', fontSize: 'var(--t-sub)', fontWeight: 700, cursor: 'pointer' }}>{t('Finish')}</Pressable>
      ) : (
        <span style={{ width: 44 }} />
      )}
    </div>
  );
}

/** Keep the screen lit while a workout is on it, where the phone allows it. */
function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    let lock: { release: () => Promise<void> } | null = null;
    let gone = false;
    const take = async () => {
      try {
        const got = await (navigator as unknown as { wakeLock?: { request: (k: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen');
        if (!got) return;
        if (gone) void got.release().catch(() => {});
        else lock = got;
      } catch {
        /* not allowed here: the screen dims as usual */
      }
    };
    const again = () => {
      if (document.visibilityState === 'visible') void take();
    };
    void take();
    document.addEventListener('visibilitychange', again);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', again);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}

