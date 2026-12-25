// Fitbit, read from Google (src/fitbit.ts), against a stand-in for Google's
// sign-in and Health API that answers in the shapes Google documents.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { startServer, Client, type Server } from './harness';
import { nightFromSleep, workoutFromExercise, stepDays, seal, unseal } from '../src/fitbit';

const D = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * D);
const civil = (d: Date) => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
const iso = (d: Date) => d.toISOString().slice(0, 10);

// What the stand-in for Google holds for the one person in these tests.
const google = {
  refreshFails: false,
  revoked: [] as string[],
  sleepFilters: [] as string[],
  sleep: () => {
    const end = new Date(`${iso(day(-1))}T06:30:00Z`).getTime();
    const start = end - 8 * 3_600_000;
    const at = (t: number) => new Date(t).toISOString();
    return [
      {
        dataPointName: 'users/1/dataTypes/sleep/dataPoints/night-1',
        sleep: {
          interval: { startTime: at(start), startUtcOffset: '7200s', endTime: at(end), endUtcOffset: '7200s' },
          type: 'STAGES',
          stages: [
            { startTime: at(start), endTime: at(start + 75 * 60_000), type: 'LIGHT' },
            { startTime: at(start + 75 * 60_000), endTime: at(start + 165 * 60_000), type: 'DEEP' },
            { startTime: at(start + 165 * 60_000), endTime: at(start + 180 * 60_000), type: 'AWAKE' },
            { startTime: at(start + 180 * 60_000), endTime: at(end), type: 'REM' },
          ],
          summary: { minutesInSleepPeriod: '480', minutesAsleep: '455', minutesAwake: '25' },
        },
      },
      // A forty-minute nap.
      {
        dataPointName: 'users/1/dataTypes/sleep/dataPoints/nap-1',
        sleep: { interval: { startTime: at(end + 7 * 3_600_000), endTime: at(end + 7 * 3_600_000 + 40 * 60_000) }, summary: { minutesAsleep: '38' } },
      },
    ];
  },
  exercise: () => [
    {
      dataPointName: 'users/1/dataTypes/exercise/dataPoints/run-1',
      exercise: {
        interval: { startTime: `${iso(day(-1))}T15:00:00Z`, endTime: `${iso(day(-1))}T15:35:00Z` },
        exerciseType: 'RUNNING',
        activeDuration: '1800s',
        metricsSummary: { caloriesKcal: 380, distanceMillimeters: 5000000, steps: '6200', averageHeartRateBeatsPerMinute: '148' },
        displayName: 'Run',
      },
    },
  ],
};

let fake: HttpServer;
let fakeBase = '';
let server: Server;

before(async () => {
  fake = createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://x');
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const json = (code: number, v: unknown) => {
        res.writeHead(code, { 'content-type': 'application/json' });
        res.end(JSON.stringify(v));
      };
      if (url.pathname === '/token') {
        const f = new URLSearchParams(body);
        if (f.get('grant_type') === 'authorization_code' && /^(good|short)-code$/.test(f.get('code') || ''))
          return json(200, {
            access_token: 'at-1',
            // A token about to run out, so the first sync has to refresh it.
            expires_in: f.get('code') === 'short-code' ? 30 : 3599,
            refresh_token: 'rt-1',
            scope: 'https://www.googleapis.com/auth/googlehealth.sleep.readonly https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly',
          });
        if (f.get('grant_type') === 'refresh_token' && f.get('refresh_token') === 'rt-1' && !google.refreshFails) return json(200, { access_token: 'at-1', expires_in: 3599 });
        return json(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
      }
      if (url.pathname === '/revoke') {
        google.revoked.push(new URLSearchParams(body).get('token') || '');
        return json(200, {});
      }
      if (req.headers.authorization !== 'Bearer at-1') return json(401, { error: { status: 'UNAUTHENTICATED' } });
      if (url.pathname === '/v4/users/me/dataTypes/sleep/dataPoints:reconcile') {
        google.sleepFilters.push(url.searchParams.get('filter') || '');
        return json(200, { dataPoints: google.sleep() });
      }
      if (url.pathname === '/v4/users/me/dataTypes/exercise/dataPoints:reconcile') return json(200, { dataPoints: google.exercise() });
      if (url.pathname === '/v4/users/me/dataTypes/steps/dataPoints:dailyRollUp') {
        const b = JSON.parse(body);
        assert.equal(b.windowSizeDays, 1);
        return json(200, {
          rollupDataPoints: [
            { civilStartTime: { date: civil(day(-1)), time: {} }, steps: { countSum: '11250' } },
            { civilStartTime: { date: civil(day(0)), time: {} }, steps: { countSum: '4300' } },
            // A day not walked yet: left out.
            { civilStartTime: { date: civil(day(1)), time: {} }, steps: {} },
          ],
        });
      }
      json(404, { error: 'not here' });
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
  fakeBase = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  server = await startServer({
    GOOGLE_HEALTH_CLIENT_ID: 'test-client',
    GOOGLE_HEALTH_CLIENT_SECRET: 'test-secret',
    GOOGLE_HEALTH_API: `${fakeBase}/v4`,
    GOOGLE_TOKEN_URL: `${fakeBase}/token`,
    GOOGLE_REVOKE_URL: `${fakeBase}/revoke`,
  });
});
after(() => {
  server?.stop();
  fake?.close();
});

type FitbitState = { fitbit: { ready: boolean; linked: boolean; lastSync: number | null; reconnect: boolean } };
type Synced = { imported: { nights: number; workouts: number; steps: number } };

/** Sign up and connect Fitbit the way a person does: the sign-in link, then Google's redirect back. */
async function connected(code = 'good-code'): Promise<Client> {
  const c = await new Client(server.base).signup();
  const { url } = await c.call<{ url: string }>('/api/fitbit/connect?ret=app');
  const u = new URL(url);
  assert.equal(u.searchParams.get('client_id'), 'test-client');
  assert.match(u.searchParams.get('scope') || '', /googlehealth\.sleep\.readonly/);
  assert.equal(u.searchParams.get('access_type'), 'offline');
  const back = await fetch(`${server.base}/api/fitbit/callback?code=${code}&state=${encodeURIComponent(u.searchParams.get('state')!)}`);
  assert.equal(back.status, 200);
  assert.match(await back.text(), /orbit:\/\/fitbit\/connected/);
  return c;
}

test('Google’s sleep, workouts and steps arrive as Orpit entries, once', async () => {
  const c = await connected();
  const s0 = (await c.call('/api/state')) as unknown as FitbitState;
  assert.deepEqual([s0.fitbit.ready, s0.fitbit.linked, s0.fitbit.lastSync], [true, true, null]);

  const first = await c.call<Synced & FitbitState & { nights: any[]; workouts: any[]; steps: any[] }>('/api/fitbit/sync', 'POST');
  // The night, and the afternoon's nap beside it.
  assert.deepEqual(first.imported, { nights: 2, workouts: 1, skipped: 0, steps: 2 });
  assert.deepEqual(first.nights.filter((x) => x.nap).map((x) => x.hours), [0.63]);
  const n = first.nights.find((x) => !x.nap);
  assert.equal(n.hours, 7.58);
  // 22:30 to 06:30 UTC, at UTC+2.
  assert.deepEqual([n.bedH, n.wakeH], [0.5, 8.5]);
  const w = first.workouts.find((x) => x.source === 'Fitbit');
  assert.deepEqual([w.name, w.dur, w.dist, w.kcal], ['Run', 30, '5.0 km', 380]);
  const yesterday = first.steps.find((x) => x.day === iso(day(-1)));
  assert.deepEqual([yesterday.count, yesterday.source], [11250, 'Fitbit']);
  assert.ok(first.fitbit.lastSync);
  // The first sync looks back a month, filtering sleep on its end, as Google requires.
  assert.match(google.sleepFilters.at(-1)!, /^sleep\.interval\.civil_end_time >= "\d{4}-\d{2}-\d{2}"$/);

  const again = await c.call<Synced>('/api/fitbit/sync', 'POST');
  assert.deepEqual(again.imported, { nights: 0, workouts: 0, skipped: 0, steps: 2 });
});

test('a day counted by the phone and the Fitbit keeps the higher count, whichever syncs last', async () => {
  const c = await connected();
  const d = iso(day(-1));
  const count = (s: { steps: { day: string; count: number }[] }) => s.steps.find((x) => x.day === d)?.count;
  await c.call('/api/steps', 'POST', { days: [{ day: d, count: 6000, source: 'Apple Health' }] });
  assert.equal(count(await c.call<any>('/api/fitbit/sync', 'POST')), 11250);
  assert.equal(count(await c.call<any>('/api/steps', 'POST', { days: [{ day: d, count: 6500, source: 'Apple Health' }] })), 11250);
  // A phone that counted more wins.
  assert.equal(count(await c.call<any>('/api/steps', 'POST', { days: [{ day: d, count: 14000, source: 'Apple Health' }] })), 14000);
  // A source correcting its own day still can.
  assert.equal(count(await c.call<any>('/api/steps', 'POST', { days: [{ day: d, count: 13000, source: 'Apple Health' }] })), 13000);
});

test('when Google stops honouring the sign-in, the app is asked to reconnect; disconnecting forgets it', async () => {
  const c = await connected('short-code');
  google.refreshFails = true;
  try {
    await assert.rejects(c.call('/api/fitbit/sync', 'POST'), /409.*reconnect/);
  } finally {
    google.refreshFails = false;
  }
  assert.equal(((await c.call('/api/state')) as unknown as FitbitState).fitbit.reconnect, true);
  // Signed in again: the refresh works, and the flag clears.
  const back = await c.call<FitbitState>('/api/fitbit/sync', 'POST');
  assert.equal(back.fitbit.reconnect, false);
  const off = await c.call<FitbitState>('/api/fitbit', 'DELETE');
  assert.equal(off.fitbit.linked, false);
  assert.ok(google.revoked.includes('rt-1'));
  await assert.rejects(c.call('/api/fitbit/sync', 'POST'), /404/);
});

test('a forged or expired sign-in state links nothing', async () => {
  const r = await fetch(`${server.base}/api/fitbit/callback?code=good-code&state=not-a-real-state`);
  assert.equal(r.status, 400);
  assert.match(await r.text(), /expired/);
});

test('Google’s shapes, read the way the phone reads Health Connect', () => {
  const [night, nap] = google.sleep();
  assert.equal(nightFromSleep(nap)!.nap, true);
  assert.equal(nightFromSleep(night)!.nap, false);
  assert.equal(nightFromSleep(night)!.extId, 'gh:night-1');
  assert.ok(nightFromSleep(night)!.quality >= 7);
  const cats = [{ id: '7', name: 'Running club' }];
  assert.equal(workoutFromExercise(google.exercise()[0], cats)!.catId, '7');
  const swim = { name: 'x/y/s1', exercise: { interval: { startTime: '2026-12-01T08:00:00Z', endTime: '2026-12-01T08:45:00Z' }, exerciseType: 'SWIMMING_POOL' } };
  assert.deepEqual([workoutFromExercise(swim, [])!.name, workoutFromExercise(swim, [])!.dur], ['Swim', 45]);
  const odd = { name: 'x/y/o1', exercise: { interval: { startTime: '2026-12-01T08:00:00Z', endTime: '2026-12-01T08:20:00Z' }, exerciseType: 'AEROBIC_WORKOUT' } };
  assert.equal(workoutFromExercise(odd, [])!.name, 'Workout');
  assert.deepEqual(stepDays({ rollupDataPoints: [{ civilStartTime: { date: { year: 2026, month: 3, day: 4 } }, steps: { countSum: '8430' } }] }), [
    { day: '2026-03-04', count: 8430, source: 'Fitbit' },
  ]);
  assert.equal(unseal(seal('rt-1')), 'rt-1');
  assert.equal(unseal('tampered.value.here'), null);
});
