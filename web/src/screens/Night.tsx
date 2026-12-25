import React, { useEffect } from 'react';
import { useStore } from '../store';
import { draftOf, bandName, feelOf, isMeasured, isNap, nightScore, sameNight, scoreBand, sleepGoal, sourceName, vsUsual } from '../lib/nights';
import { fmtClock, hm, minutes, relLabel } from '../lib/format';
import { useSleepActions } from '../lib/sleepActions';
import { useEntryActions } from '../lib/entryActions';
import { FeelPicker } from '../FeelPicker';
import { Hypnogram, ScoreRing, scoreLines, StageBar, StageList } from '../SleepParts';
import { UnsyncedDot } from '../UnsyncedDot';
import { IconPencil, IconTrash } from '../icons';
import type { Night } from '../types';
import { date, num, t } from '../i18n';
import { BackButton, Card, editBtn, Pressable, SectionLabel } from '../ui';

const pad: React.CSSProperties = { padding: 16, marginBottom: 12 };
const quiet: React.CSSProperties = { fontSize: 'var(--t-sub)', color: 'var(--text2)', lineHeight: 1.45 };

/** One night, whole: how long, its score and why, the kinds of sleep in it, how it felt and what was noted. */
export function NightPage() {
  const { state, screenData, open, back, confirm } = useStore();
  const { rate } = useSleepActions();
  const { remove } = useEntryActions();
  const s = state!;
  const at = screenData as { id?: string; ts?: number; nap?: boolean } | null;
  // By its id, or, for one opened before it reached the server and got its
  // real one, by when it ended.
  const n: Night | undefined = s.nights.find((x) => x.id === at?.id) ?? (at?.ts ? sameNight(s.nights, at.ts, !!at.nap) : undefined);
  const gone = !n;
  useEffect(() => {
    if (gone) back();
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!n) return null;

  const nap = isNap(n);
  const goal = sleepGoal(s);
  const score = nightScore(s, n);
  const more = nap ? null : vsUsual(s, n);
  const { bedH, wakeH } = draftOf(n);

  const del = async () => {
    if (!(await confirm({ title: nap ? t('Delete this nap?') : t('Delete this night?'), message: t('You can undo this right after.'), confirmLabel: t('Delete'), danger: true }))) return;
    remove('sleep', n);
  };

  return (
    <div style={{ padding: '8px 20px 28px', animation: 'fadeIn .35s ease' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <BackButton onClick={back} />
        <Pressable onClick={() => open('sleep', { night: n })} aria-label={t('Edit')} className="press92 hit" style={{ ...editBtn(false), display: 'flex', alignItems: 'center', gap: 8, color: 'color-mix(in srgb, var(--area-sleep) 80%, var(--text))', cursor: 'pointer' }}>
          <IconPencil c="var(--area-sleep)" />
          {t('Edit')}
        </Pressable>
      </div>
      <h1 className="display" style={{ fontSize: 'var(--t-large)', lineHeight: 1.05, color: 'var(--text)', margin: 0 }}>{nap ? t('Nap') : relLabel(n.ts)}</h1>
      <div style={{ ...quiet, marginTop: 4, marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
        {date(n.ts, { weekday: 'long', day: 'numeric', month: 'long' })}
        <UnsyncedDot id={n.id} />
      </div>

      <Card style={{ ...pad, display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 'var(--t-large)', fontWeight: 700, letterSpacing: '-.035em', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 }}>{hm(n.hours)}</div>
          <div style={{ ...quiet, marginTop: 4 }}>{isMeasured(n) ? t('Time asleep') : t('Time in bed')}</div>
          <div style={{ fontSize: 'var(--t-sub)', color: 'var(--text)', marginTop: 8 }}>
            {fmtClock(bedH)} – {fmtClock(wakeH)}
          </div>
          {more != null && (
            <div style={{ ...quiet, marginTop: 2 }}>
              {Math.abs(more) < 5 ? t('About your usual') : more > 0 ? t('{time} more than usual', { time: minutes(more) }) : t('{time} less than usual', { time: minutes(-more) })}
            </div>
          )}
        </div>
        {score && (
          <div style={{ textAlign: 'center', flex: 'none' }}>
            <ScoreRing score={score} size={96} />
            <div style={{ fontSize: 'var(--t-foot)', fontWeight: 600, color: 'var(--text2)', marginTop: 4 }}>{bandName(scoreBand(score.total))}</div>
          </div>
        )}
      </Card>

      {n.stages && (
        <>
          <SectionLabel>{t('Kinds of sleep')}</SectionLabel>
          <Card style={pad}>
            {n.stages.segs?.length ? <Hypnogram night={{ ...n, bedH }} /> : <StageBar stages={n.stages} />}
            <div style={{ height: 1, background: 'var(--hairline)', margin: '16px 0' }} />
            <StageList stages={n.stages} />
          </Card>
        </>
      )}

      {score && (
        <>
          <SectionLabel>{t('Why {n}', { n: num(score.total) })}</SectionLabel>
          <Card style={pad}>
            {scoreLines(score, hm(n.hours), hm(goal)).map((x, i) => (
              <div key={x.key} style={i ? { marginTop: 16 } : undefined}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--text)' }}>{x.name}</span>
                  <span style={{ fontSize: 'var(--t-sub)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>{x.got == null ? '—' : t('{n} of {total}', { n: num(x.got), total: num(x.of) })}</span>
                </div>
                <div aria-hidden style={{ height: 6, borderRadius: 'var(--r-pill)', background: 'color-mix(in srgb, var(--area-sleep) 16%, var(--surface))', margin: '8px 0 4px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${((x.got ?? 0) / x.of) * 100}%`, borderRadius: 'var(--r-pill)', background: 'var(--area-sleep)' }} />
                </div>
                <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)' }}>{x.why}</div>
              </div>
            ))}
          </Card>
        </>
      )}

      <SectionLabel>{t('How did it feel?')}</SectionLabel>
      <Card style={{ ...pad, padding: '12px 16px' }}>
        <FeelPicker value={feelOf(n)} onPick={(f) => rate(n, f)} />
      </Card>

      {n.note && (
        <>
          <SectionLabel>{t('Note')}</SectionLabel>
          <Card style={pad}>
            <div dir="auto" style={{ fontSize: 'var(--t-body)', color: 'var(--text)', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{n.note}</div>
          </Card>
        </>
      )}

      {n.source && <div style={{ fontSize: 'var(--t-foot)', color: 'var(--text2)', textAlign: 'center', margin: '4px 0 12px' }}>{t('From {app}', { app: sourceName(n.source) })}</div>}

      <Pressable block onClick={del} className="press99" style={{ height: 52, borderRadius: 'calc(var(--r-md) * var(--sq))', border: '1px solid color-mix(in srgb,var(--danger) 35%,var(--border))', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 'var(--t-sub)', fontWeight: 600, color: 'var(--danger)', cursor: 'pointer', marginTop: 8 }}>
        <IconTrash />
        {nap ? t('Delete nap') : t('Delete night')}
      </Pressable>
    </div>
  );
}
