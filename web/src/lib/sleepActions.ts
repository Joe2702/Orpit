import { useStore } from '../store';
import { api } from '../api';
import { t } from '../i18n';
import { setSleeping, sleepingSince, sleptBetween } from './bedtime';
import { hm } from './format';
import { draftOf, FEEL_QUALITY, isMeasured, nightBody, sameNight, type Feel } from './nights';
import { isUnsynced } from './offline';
import type { AppState, Night } from '../types';

type NewNight = Pick<Night, 'hours' | 'bedH' | 'wakeH' | 'ts'> & { nap?: boolean; feel?: Feel | null };

/** What can be done about a night in one tap, the same from the Sleep page, Today, a notification and a widget. */
export function useSleepActions() {
  const { mutateOpt, showToast, haptic } = useStore();

  /** Log one. `quick`: at the usual times, on their word alone, so a night a device measured stays as it is. */
  const log = (n: NewNight, opts: { quick?: boolean; toast?: string } = {}) => {
    const body = { hours: n.hours, bedH: n.bedH, wakeH: n.wakeH, ts: n.ts, nap: !!n.nap, asleep: false, note: null, quality: n.feel ? FEEL_QUALITY[n.feel] : 0, rated: !!n.feel };
    const tempId = 'tmp_' + Date.now();
    return mutateOpt(
      (s: AppState) => {
        const same = sameNight(s.nights, n.ts, body.nap);
        if (!same) return { ...s, nights: [...s.nights, { id: tempId, ...body }] };
        if (opts.quick && isMeasured(same)) return s;
        const { note: _keep, quality, rated, ...times } = body;
        return { ...s, nights: s.nights.map((x) => (x === same ? { ...x, ...times, ...(n.feel ? { quality, rated } : {}) } : x)) };
      },
      () => api.addNight({ ...body, ...(opts.quick ? { quick: true } : {}) }),
      opts.toast ?? (body.nap ? t('Nap logged') : t('Sleep logged'))
    ).catch(() => {});
  };

  /** How it felt; null takes it back. */
  const rate = (n: Night, feel: Feel | null) => {
    haptic(8);
    const body = nightBody({ ...draftOf(n), feel }, n);
    mutateOpt(
      (s: AppState) => ({ ...s, nights: s.nights.map((x) => (x.id === n.id ? { ...x, ...body } : x)) }),
      () => (isUnsynced(n.id) ? api.addNight(body) : api.editNight(n.id, body))
    ).catch(() => {});
  };

  const goodNight = (at: number = Date.now()) => {
    haptic(12);
    setSleeping(at);
    showToast(t('Good night. Tap I’m awake when you get up.'));
  };

  const cancelNight = () => {
    haptic(8);
    setSleeping(null);
  };

  /** Up: the night since good night is logged. Returns whether there was one. */
  const awake = (at: number = Date.now()): boolean => {
    const since = sleepingSince(at);
    if (since == null) return false;
    haptic();
    setSleeping(null);
    const slept = sleptBetween(since, at);
    if (!slept) {
      showToast(t('Too short to log'));
      return false;
    }
    void log(slept, { toast: slept.nap ? t('Nap logged: {time}', { time: hm(slept.hours) }) : t('Good morning. {time} logged.', { time: hm(slept.hours) }) });
    return true;
  };

  return { log, rate, goodNight, cancelNight, awake };
}
