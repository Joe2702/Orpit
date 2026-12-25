import express from 'express';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { isDbDown, query, one } from './db.js';
import { requireAuth, signNote, readNote, type AuthedRequest } from './auth.js';
import { buildState } from './state.js';
import { answerError } from './wrap.js';
import { pickLang } from './legal.js';
import { cleanStages, isNap, type Stages } from './sleepRules.js';

// Fitbit, read straight from Google. Fitbit keeps sleep and workouts to
// itself on an iPhone (nothing reaches Apple Health), and its own Web API was
// turned off on 2 November 2026. What replaced it is the Google Health API:
// the person signs in with the Google account their Fitbit lives in, once,
// and the server reads their sleep, workouts and daily steps from there and
// saves them as Orpit entries, through the same import the phone's health
// sync uses (index.ts: importHealth, saveSteps).
//
// Google's side: an OAuth client ("Web application") in a Cloud project with
// the Google Health API turned on, its ID and secret in
// GOOGLE_HEALTH_CLIENT_ID / GOOGLE_HEALTH_CLIENT_SECRET, and
// https://<server>/api/fitbit/callback as its redirect URI. Without them the
// app says Fitbit isn't set up yet. Google calls every Health scope
// "restricted": an app nobody has reviewed is limited to 100 people.
//
// Reference: https://developers.google.com/health (v4).

const cfg = () => ({
  id: process.env.GOOGLE_HEALTH_CLIENT_ID || '',
  secret: process.env.GOOGLE_HEALTH_CLIENT_SECRET || '',
  // The tests point these at a stand-in for Google.
  api: (process.env.GOOGLE_HEALTH_API || 'https://health.googleapis.com/v4').replace(/\/$/, ''),
  token: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  auth: process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
  revoke: process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke',
});
export const fitbitReady = (): boolean => !!(cfg().id && cfg().secret);

const SLEEP = 'https://www.googleapis.com/auth/googlehealth.sleep.readonly';
const ACTIVITY = 'https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly';

// ---- Tokens, sealed at rest -------------------------------------------------
// A refresh token reads someone's health data for months, so it's kept
// encrypted (AES-256-GCM) under a key derived from the server's secret.

const KEY = createHash('sha256')
  .update(`orpit-fitbit:${process.env.TOKEN_KEY || process.env.JWT_SECRET || 'dev-secret-change-me'}`)
  .digest();

export function seal(s: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(s, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}

export function unseal(s: string | null | undefined): string | null {
  if (!s) return null;
  try {
    const [iv, tag, enc] = s.split('.').map((x) => Buffer.from(x, 'base64url'));
    const d = createDecipheriv('aes-256-gcm', KEY, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// ---- Google's data, as Orpit entries ----------------------------------------
// Pure, so the tests can feed them Google's documented examples.

export interface FitbitNight {
  extId: string;
  source: string;
  hours: number;
  quality: number;
  bedH: number;
  wakeH: number;
  ts: number;
  nap: boolean;
  asleep: true;
  stages: Stages | null;
}
export interface FitbitWorkout {
  extId: string;
  source: string;
  name: string;
  catId: string | null;
  dur: number;
  dist: string | null;
  kcal: number | null;
  ts: number;
}

const SOURCE = 'Fitbit';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const msOf = (v: unknown): number => {
  const t = Date.parse(String(v ?? ''));
  return Number.isFinite(t) ? t : NaN;
};
/** "-14400s" → -14400. */
const secsOf = (v: unknown): number => {
  const m = /^(-?\d+(?:\.\d+)?)s$/.exec(String(v ?? ''));
  return m ? Number(m[1]) : 0;
};
/** The id at the end of "users/…/dataTypes/sleep/dataPoints/123". */
const idOf = (dp: any): string => String(dp?.dataPointName || dp?.name || '').split('/').pop() || '';
/** The clock time, to the minute, where it happened (its UTC offset). */
const localHour = (t: number, offsetS: number): number => {
  const d = new Date(t + offsetS * 1000);
  return d.getUTCHours() + d.getUTCMinutes() / 60;
};

const STAGE: Record<string, string> = { LIGHT: 'light', DEEP: 'deep', REM: 'rem', AWAKE: 'awake', RESTLESS: 'awake', ASLEEP: 'asleep' };
const ASLEEP = ['asleep', 'light', 'deep', 'rem'];
type Stage = { stage: string; minutes: number; from?: number };
const minutesIn = (stages: Stage[], kinds: string[]) => stages.filter((s) => kinds.includes(s.stage)).reduce((a, s) => a + s.minutes, 0);

/**
 * Orpit's nights carry a quality score and Fitbit has none to give, so it's
 * estimated the way the phone does for Health Connect (web/src/lib/health.ts,
 * estimateQuality): enough sleep, little of it awake, a fair share deep or REM.
 */
export function estimateQuality(asleepMin: number, stages: Stage[] = []): number {
  const h = asleepMin / 60;
  const length = h >= 7 && h <= 9 ? 1 : h < 7 ? clamp((h - 4) / 3, 0, 1) : clamp(1 - (h - 9) / 3, 0.6, 1);
  const awake = minutesIn(stages, ['awake']);
  const asleep = minutesIn(stages, ASLEEP);
  const restorative = minutesIn(stages, ['deep', 'rem']);
  if (!asleep) return clamp(Math.round(3 + 6 * length), 1, 10);
  const efficiency = clamp((asleep / (asleep + awake) - 0.75) / 0.2, 0, 1);
  const depth = restorative ? clamp(restorative / asleep / 0.4, 0, 1) : length;
  return clamp(Math.round(1 + 9 * (0.45 * length + 0.3 * efficiency + 0.25 * depth)), 1, 10);
}

const LETTER: Record<string, 'd' | 'r' | 'l' | 'a'> = { deep: 'd', rem: 'r', light: 'l', asleep: 'l', awake: 'a' };

/** The stages as Orpit keeps them: minutes of each, and the order they came in. Null without real ones. */
export function stagesOf(stages: Stage[], start: number): Stages | null {
  if (!stages.some((x) => x.stage === 'deep' || x.stage === 'rem')) return null;
  const segs: NonNullable<Stages['segs']> = [];
  for (const x of [...stages].sort((a, b) => (a.from ?? 0) - (b.from ?? 0))) {
    const at = Math.round(((x.from ?? start) - start) / 60_000);
    const last = segs[segs.length - 1];
    if (last && last[2] === LETTER[x.stage] && at - (last[0] + last[1]) <= 1) last[1] = at + Math.round(x.minutes) - last[0];
    else segs.push([Math.max(0, at), Math.max(1, Math.round(x.minutes)), LETTER[x.stage]]);
  }
  return cleanStages({
    deep: minutesIn(stages, ['deep']),
    rem: minutesIn(stages, ['rem']),
    light: minutesIn(stages, ['light', 'asleep']),
    awake: minutesIn(stages, ['awake']),
    // Woken up, rather than turning over: five minutes or more.
    wakes: segs.filter((g, i) => g[2] === 'a' && g[1] >= 5 && i > 0 && i < segs.length - 1).length,
    segs,
  });
}

/**
 * A Google Health sleep session as an Orpit night, or as a nap when it's a
 * short one in the daytime. A few minutes' doze is left out, and so is a short
 * stretch at night: half of a broken night would count as a second one.
 */
export function nightFromSleep(dp: any): FitbitNight | null {
  const s = dp?.sleep;
  const id = idOf(dp);
  const start = msOf(s?.interval?.startTime);
  const end = msOf(s?.interval?.endTime);
  if (!id || !(end > start)) return null;
  const stages: Stage[] = (Array.isArray(s.stages) ? s.stages : [])
    .map((x: any) => ({ stage: STAGE[String(x?.type || '').toUpperCase()] || '', minutes: (msOf(x?.endTime) - msOf(x?.startTime)) / 60_000, from: msOf(x?.startTime) }))
    .filter((x: Stage) => x.stage && x.minutes > 0);
  const told = Number(s.summary?.minutesAsleep);
  const asleepMin = told > 0 ? told : minutesIn(stages, ASLEEP) || (end - start) / 60_000;
  const bedH = localHour(start, secsOf(s.interval.startUtcOffset));
  const nap = isNap(asleepMin / 60, bedH);
  if (asleepMin < (nap ? 20 : 180) || asleepMin >= 24 * 60) return null;
  return {
    extId: `gh:${id}`,
    source: SOURCE,
    hours: Math.round((asleepMin / 60) * 100) / 100,
    quality: estimateQuality(asleepMin, stages),
    bedH,
    wakeH: localHour(end, secsOf(s.interval.endUtcOffset)),
    ts: end,
    nap,
    asleep: true,
    stages: stagesOf(stages, start),
  };
}

// Google's exercise types (RUNNING, BIKING, WEIGHTLIFTING…) as the names the
// phone gives imports (web/src/lib/health.ts, KINDS), and words that find the
// person's own category for each.
const KINDS: [RegExp, string, string[]][] = [
  [/RUN|JOG|TREADMILL|TRACK/, 'Run', ['run', 'jog']],
  [/HIK/, 'Hike', ['hike', 'hiking', 'walk']],
  [/WALK/, 'Walk', ['walk']],
  [/BIK|CYCL|SPIN/, 'Cycling', ['cycl', 'bike', 'ride', 'spin']],
  [/SWIM/, 'Swim', ['swim']],
  [/WEIGHT|STRENGTH|CALISTHENIC|LIFT|BODYWEIGHT|CORE_TRAINING/, 'Strength training', ['strength', 'weight', 'lift', 'gym']],
  [/HIIT|INTERVAL|CROSSFIT|CROSS_TRAINING|CIRCUIT|BOOT_?CAMP|BURPEE/, 'HIIT', ['hiit', 'circuit', 'cross']],
  [/YOGA/, 'Yoga', ['yoga']],
  [/PILATES/, 'Pilates', ['pilates']],
  [/STRETCH|FLEXIB|MOBILITY/, 'Stretching', ['stretch', 'mobility']],
  [/ELLIPTICAL/, 'Elliptical', ['elliptical', 'cardio']],
  [/ROWING/, 'Rowing', ['row']],
  [/SOCCER|FOOTBALL|FUTSAL/, 'Football', ['football', 'soccer', 'five']],
  [/BASKETBALL/, 'Basketball', ['basket']],
  [/TENNIS|SQUASH|BADMINTON|PADEL|RACQUET|RACKET|PICKLEBALL/, 'Racket sports', ['tennis', 'squash', 'padel', 'badminton', 'racket']],
  [/BOX|MARTIAL|KARATE|JUDO|TAEKWONDO|WRESTL/, 'Boxing', ['box', 'martial', 'fight', 'mma']],
  [/DANC|ZUMBA/, 'Dance', ['dance']],
  [/STAIR|STEP/, 'Stairs', ['stair', 'step']],
];

/** A Google Health exercise session as an Orpit workout. Under five minutes is left out, as on the phone. */
export function workoutFromExercise(dp: any, cats: { id: string; name: string }[]): FitbitWorkout | null {
  const e = dp?.exercise;
  const id = idOf(dp);
  const start = msOf(e?.interval?.startTime);
  const end = msOf(e?.interval?.endTime);
  if (!id || !Number.isFinite(start)) return null;
  const active = secsOf(e.activeDuration);
  const dur = Math.round((active > 0 ? active : end > start ? (end - start) / 1000 : 0) / 60);
  if (dur < 5) return null;
  const kind = KINDS.find(([re]) => re.test(String(e.exerciseType || '').toUpperCase()));
  const cat = kind ? cats.find((c) => kind[2].some((k) => c.name.toLowerCase().includes(k))) : undefined;
  const m = e.metricsSummary || {};
  const km = Number(m.distanceMillimeters) / 1e6;
  const kcal = Number(m.caloriesKcal);
  return {
    extId: `gh:${id}`,
    source: SOURCE,
    name: kind?.[1] ?? 'Workout',
    catId: cat?.id ?? null,
    dur: Math.min(dur, 1440),
    dist: km >= 0.1 ? `${km.toFixed(1)} km` : null,
    kcal: kcal > 0 ? Math.round(kcal) : null,
    ts: start,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Google's daily step totals as the rows /api/steps saves. Days with no steps are left out. */
export function stepDays(resp: any): { day: string; count: number; source: string }[] {
  const out: { day: string; count: number; source: string }[] = [];
  for (const p of Array.isArray(resp?.rollupDataPoints) ? resp.rollupDataPoints : []) {
    const d = p?.civilStartTime?.date;
    const count = Math.round(Number(p?.steps?.countSum));
    if (!d?.year || !d?.month || !d?.day || !(count > 0) || count > 200_000) continue;
    out.push({ day: `${d.year}-${pad(d.month)}-${pad(d.day)}`, count, source: SOURCE });
  }
  return out;
}

// ---- Talking to Google --------------------------------------------------------

export class GoogleError extends Error {
  constructor(
    public status: number,
    public body: string
  ) {
    super(`Google answered ${status}`);
  }
  /** The Google account has no Fitbit data moved into Google Health yet. */
  get notLinked(): boolean {
    return /ACCOUNT_NOT_LINKED/.test(this.body);
  }
  /** The refresh token was revoked or expired: only signing in again helps. */
  get revoked(): boolean {
    return /invalid_grant/.test(this.body);
  }
}

async function form(url: string, fields: Record<string, string>): Promise<any> {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(fields).toString(),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await r.text();
  if (!r.ok) throw new GoogleError(r.status, text);
  return text ? JSON.parse(text) : {};
}

async function health(token: string, path: string, opts: { params?: Record<string, string>; body?: unknown } = {}): Promise<any> {
  const qs = opts.params ? `?${new URLSearchParams(opts.params).toString()}` : '';
  const r = await fetch(`${cfg().api}/users/me/${path}${qs}`, {
    method: opts.body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await r.text();
  if (!r.ok) throw new GoogleError(r.status, text);
  return text ? JSON.parse(text) : {};
}

/** Every page of a reconciled session list (sleep or exercise come 25 to a page). */
async function sessions(token: string, type: 'sleep' | 'exercise', filter: string): Promise<any[]> {
  const out: any[] = [];
  let pageToken = '';
  for (let page = 0; page < 12; page++) {
    const params: Record<string, string> = { filter, pageSize: '25' };
    if (pageToken) params.pageToken = pageToken;
    const r = await health(token, `dataTypes/${type}/dataPoints:reconcile`, { params });
    if (Array.isArray(r.dataPoints)) out.push(...r.dataPoints);
    pageToken = r.nextPageToken || '';
    if (!pageToken) break;
  }
  return out;
}

const civil = (d: Date) => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

export interface Pulled {
  sleep: any[];
  exercise: any[];
  steps: any;
}

/** Sleep ending, workouts starting, and steps counted on or after `since`. */
async function pull(token: string, scopes: string, since: Date): Promise<Pulled> {
  const day = isoDay(since);
  // Two days past today (UTC), so no time zone ahead of Greenwich misses its today.
  const end = new Date(Date.now() + 2 * 86_400_000);
  const [sleep, exercise, steps] = await Promise.all([
    scopes.includes(SLEEP) ? sessions(token, 'sleep', `sleep.interval.civil_end_time >= "${day}"`) : [],
    scopes.includes(ACTIVITY) ? sessions(token, 'exercise', `exercise.interval.civil_start_time >= "${day}"`) : [],
    scopes.includes(ACTIVITY)
      ? health(token, 'dataTypes/steps/dataPoints:dailyRollUp', {
          body: { range: { start: { date: civil(since) }, end: { date: civil(end) } }, windowSizeDays: 1, pageSize: 90 },
        })
      : {},
  ]);
  return { sleep, exercise, steps };
}

// ---- The routes -----------------------------------------------------------------

interface Link {
  refresh: string | null;
  access: string | null;
  expires: number | null;
  scopes: string;
  last_sync: number | null;
}

type Import = (uid: number, nights: FitbitNight[], workouts: FitbitWorkout[]) => Promise<{ nights: number; workouts: number; skipped: number }>;
type SaveSteps = (uid: number, days: { day: string; count: number; source: string }[]) => Promise<string[]>;
type Limit = (bucket: string, max: number, windowMs: number) => express.RequestHandler;

/** Where Google sends the person back: this server, as the request reached it. */
function redirectUri(req: express.Request): string {
  if (process.env.GOOGLE_HEALTH_REDIRECT) return process.env.GOOGLE_HEALTH_REDIRECT;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim();
  return `${proto}://${req.get('host')}/api/fitbit/callback`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The page Google's sign-in lands on: back to the app, or (in a browser) close the tab. */
function landing(req: express.Request, res: express.Response, ok: boolean, app: boolean, why = '') {
  const ar = pickLang(req) === 'ar';
  const title = ok ? (ar ? 'تم ربط Fitbit' : 'Fitbit is connected') : ar ? 'لم يُربط Fitbit' : 'Fitbit wasn’t connected';
  const body = ok
    ? ar
      ? 'نومك وتمارينك وخطواتك تصل إلى Orpit الآن.'
      : 'Your sleep, workouts and steps come into Orpit now.'
    : why;
  const back = `orbit://fitbit/${ok ? 'connected' : 'failed'}`;
  res.status(ok ? 200 : 400).type('html').send(`<!doctype html><html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0c0c0f;color:#f4f4f6;font:16px/1.5 -apple-system,system-ui,sans-serif}main{max-width:360px;padding:32px 24px;text-align:center}h1{font-size:24px;margin:0 0 8px}p{color:#a1a1aa;margin:0 0 24px}a{display:block;height:52px;line-height:52px;border-radius:14px;background:#5b5bd6;color:#fff;text-decoration:none;font-weight:700}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(body)}</p>${
    app ? `<a href="${back}">${ar ? 'العودة إلى Orpit' : 'Back to Orpit'}</a><script>location.href=${JSON.stringify(back)}</script>` : `<p>${ar ? 'يمكنك إغلاق هذه الصفحة.' : 'You can close this tab.'}</p><script>setTimeout(function(){window.close()},1200)</script>`
  }</main></body></html>`);
}

/** A working access token for this link, refreshed when it's within a minute of running out. */
async function accessToken(uid: number, link: Link): Promise<string> {
  const access = unseal(link.access);
  if (access && link.expires && link.expires > Date.now() + 60_000) return access;
  const refresh = unseal(link.refresh);
  if (!refresh) throw new GoogleError(400, 'invalid_grant');
  const t = await form(cfg().token, { grant_type: 'refresh_token', refresh_token: refresh, client_id: cfg().id, client_secret: cfg().secret });
  await query(`UPDATE fitbit_links SET access_token = $2, access_expires = now() + make_interval(secs => $3) WHERE user_id = $1`, [
    uid,
    seal(String(t.access_token)),
    Number(t.expires_in) || 3600,
  ]);
  return String(t.access_token);
}

export function fitbitRouter(deps: { importHealth: Import; saveSteps: SaveSteps; rateLimit: Limit }) {
  const r = express.Router();
  const wrap =
    (fn: (req: AuthedRequest, res: express.Response) => Promise<unknown>) =>
    (req: AuthedRequest, res: express.Response) =>
      fn(req, res).catch((e) => {
        if (isDbDown(e)) return answerError(e, res, '[fitbit]');
        console.error('[fitbit]', e instanceof GoogleError ? `${e.status} ${e.body.slice(0, 300)}` : e);
        if (!res.headersSent) res.status(502).json({ error: 'Couldn’t reach Fitbit just now. Try again in a moment.' });
      });

  // Where to send the person to sign in with Google.
  r.get(
    '/api/fitbit/connect',
    requireAuth,
    wrap(async (req, res) => {
      if (!fitbitReady()) return res.status(503).json({ error: 'Fitbit isn’t set up on the server yet' });
      const ru = redirectUri(req);
      const state = signNote({ u: req.userId, app: req.query.ret === 'app' ? 1 : 0, ru }, 'fitbit');
      const url = new URL(cfg().auth);
      url.search = new URLSearchParams({
        client_id: cfg().id,
        redirect_uri: ru,
        response_type: 'code',
        scope: [SLEEP, ACTIVITY].join(' '),
        access_type: 'offline',
        prompt: 'consent',
        state,
      }).toString();
      res.json({ url: url.toString() });
    })
  );

  // Google sends the person back here with a code, which becomes their tokens.
  r.get(
    '/api/fitbit/callback',
    wrap(async (req, res) => {
      const ar = pickLang(req) === 'ar';
      const note = readNote<{ u: number; app: number; ru: string }>(String(req.query.state || ''), 'fitbit');
      if (!note?.u) return landing(req, res, false, true, ar ? 'انتهت صلاحية هذا الرابط. ارجع إلى Orpit واربط Fitbit مرة أخرى.' : 'That link has expired. Go back to Orpit and connect Fitbit again.');
      const app = !!note.app;
      const code = String(req.query.code || '');
      if (!code || req.query.error) return landing(req, res, false, app, ar ? 'لم تُمنح الموافقة. يمكنك المحاولة مرة أخرى من Orpit.' : 'Access wasn’t given. You can try again from Orpit.');
      let t: any;
      try {
        t = await form(cfg().token, { grant_type: 'authorization_code', code, redirect_uri: note.ru, client_id: cfg().id, client_secret: cfg().secret });
      } catch (e) {
        console.error('[fitbit] code exchange', e instanceof GoogleError ? `${e.status} ${e.body.slice(0, 300)}` : e);
        return landing(req, res, false, app, ar ? 'تعذّر إكمال الربط. حاول مرة أخرى من Orpit.' : 'Couldn’t finish connecting. Try again from Orpit.');
      }
      const scopes = String(t.scope || '');
      if (!scopes.includes(SLEEP) && !scopes.includes(ACTIVITY))
        return landing(req, res, false, app, ar ? 'اسمح بالنوم والنشاط ليتمكن Orpit من قراءتهما.' : 'Allow sleep and activity so Orpit can read them.');
      await query(
        `INSERT INTO fitbit_links (user_id, refresh_token, access_token, access_expires, scopes) VALUES ($1,$2,$3, now() + make_interval(secs => $4), $5)
         ON CONFLICT (user_id) DO UPDATE SET refresh_token = COALESCE(EXCLUDED.refresh_token, fitbit_links.refresh_token), access_token = EXCLUDED.access_token,
           access_expires = EXCLUDED.access_expires, scopes = EXCLUDED.scopes, reconnect = FALSE, linked_at = now()`,
        [note.u, t.refresh_token ? seal(String(t.refresh_token)) : null, seal(String(t.access_token)), Number(t.expires_in) || 3600, scopes]
      );
      landing(req, res, true, app);
    })
  );

  // Bring in what's new: sleep and workouts since a little before the last sync (a month, the first time), and daily steps.
  r.post(
    '/api/fitbit/sync',
    requireAuth,
    deps.rateLimit('fitbit', 120, 60 * 60 * 1000),
    wrap(async (req, res) => {
      const uid = req.userId!;
      const link = await one<Link>(
        `SELECT refresh_token AS refresh, access_token AS access, (EXTRACT(EPOCH FROM access_expires) * 1000)::float8 AS expires, scopes,
                (EXTRACT(EPOCH FROM last_sync_at) * 1000)::float8 AS last_sync
         FROM fitbit_links WHERE user_id = $1`,
        [uid]
      );
      if (!link) return res.status(404).json({ error: 'Fitbit isn’t connected' });
      if (!fitbitReady()) return res.status(503).json({ error: 'Fitbit isn’t set up on the server yet' });
      let got: Pulled;
      try {
        const token = await accessToken(uid, link);
        const since = new Date(link.last_sync ? link.last_sync - 3 * 86_400_000 : Date.now() - 30 * 86_400_000);
        got = await pull(token, link.scopes, since);
      } catch (e) {
        if (e instanceof GoogleError && (e.revoked || e.status === 401)) {
          await query('UPDATE fitbit_links SET reconnect = TRUE WHERE user_id = $1', [uid]);
          return res.status(409).json({ error: 'Connect Fitbit again to keep syncing', reconnect: true });
        }
        if (e instanceof GoogleError && e.notLinked)
          return res.status(409).json({ error: 'Your Fitbit account isn’t in Google yet. Open the Fitbit app and move it to your Google account, then sync again.' });
        throw e;
      }
      const cats = await query<{ id: string; name: string }>('SELECT id::text, name FROM workout_categories WHERE user_id = $1', [uid]);
      const nights = got.sleep.map(nightFromSleep).filter((n): n is FitbitNight => !!n);
      const workouts = got.exercise.map((x) => workoutFromExercise(x, cats)).filter((w): w is FitbitWorkout => !!w);
      const days = stepDays(got.steps);
      const imported = await deps.importHealth(uid, nights, workouts);
      const ticked = days.length ? await deps.saveSteps(uid, days) : [];
      await query('UPDATE fitbit_links SET last_sync_at = now(), reconnect = FALSE WHERE user_id = $1', [uid]);
      res.json({ ...(await buildState(uid)), imported: { ...imported, steps: days.length }, ticked });
    })
  );

  // Stop: Google forgets Orpit's access, and the link is gone. What came in stays.
  r.delete(
    '/api/fitbit',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.userId!;
      const link = await one<{ refresh: string | null }>('SELECT refresh_token AS refresh FROM fitbit_links WHERE user_id = $1', [uid]);
      const token = unseal(link?.refresh);
      if (token) await form(cfg().revoke, { token }).catch(() => null);
      await query('DELETE FROM fitbit_links WHERE user_id = $1', [uid]);
      res.json(await buildState(uid));
    })
  );

  return r;
}
