import express from 'express';
import cors from 'cors';
import compression from 'compression';
import bcrypt from 'bcryptjs';
import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { appendFileSync, existsSync } from 'node:fs';
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import webpush from 'web-push';

import type { PoolClient } from 'pg';
import { DB_ASLEEP, pool, query, one, tx } from './db.js';
import { pickView, isFileRequest } from './view.js';
import { RENEWED, signToken, requireAuth, type AuthedRequest } from './auth.js';
import { clientIp, forget, rateLimit, take, tooMany } from './limits.js';
import { wrapper } from './wrap.js';
import { seedUser, STEP_GOAL } from './seed.js';
import { buildState } from './state.js';
import { backupRouter, readBackup, restoreBackup } from './backup.js';
import { nextDue } from './due.js';
import { cleanPhoto } from './photo.js';
import { fetchRates } from './fx.js';
import { SCHEMA_SQL } from './schema.js';
import { deletionPages, legalPage, legalRouter, pickLang, supportPages } from './legal.js';
import { partnerRouter, listReports } from './partner.js';
import { journalRouter } from './journal.js';
import { fitbitRouter } from './fitbit.js';
import { cleanSections, cleanSlot } from './sections.js';
import { AppleKeys, AppleTokenError, appleClientIds, appleName, verifyAppleToken, type AppleIdentity } from './apple.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
// Always HTTPS. Render ends the secure connection in front of the app and says
// which way a request arrived in X-Forwarded-Proto. A page opened as http:// is
// sent to the same address over https, the browser is told to go straight to
// https from then on (HSTS), and anything a page asks for over http is fetched
// over https instead. A request without the header (local development, the
// tests, Render's own health check) is left alone.
app.use((req, res, next) => {
  const proto = req.headers['x-forwarded-proto'];
  if (proto === 'http' && req.headers.host) return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
  if (proto === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', 'upgrade-insecure-requests');
  }
  next();
});
// Larger limit so small profile photos (data URLs) fit.
// A restored backup is the one request that can be big (years of entries); it
// gets its own, larger limit on its route.
const jsonBody = express.json({ limit: '2mb' });
app.use((req, res, next) => (req.path === '/api/import' ? next() : jsonBody(req, res, next)));
// Origins allowed to call the API. The web dev server plus the origins a
// Capacitor native shell serves the app from (iOS uses capacitor://localhost,
// Android uses http://localhost / https://localhost). Requests with no Origin
// header (e.g. curl, some native WebViews) are allowed through as well.
const allowedOrigins = [
  ...(process.env.CORS_ORIGIN || 'http://localhost:5173').split(','),
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
].map((o) => o.trim());
app.use(
  cors({
    origin: (origin, cb) =>
      cb(null, !origin || allowedOrigins.includes(origin)),
    // The phone apps run on their own address, and a script there can't read an
    // answer's header unless it's named here.
    exposedHeaders: [RENEWED],
  })
);
// Every save answers with the whole account as JSON, which is mostly repeated
// keys and digits: gzip makes it several times smaller, which on mobile data
// is most of the time a save takes to come back.
app.use(compression());

// ---- Database readiness ----
// The schema runs on boot, but the server must NOT wait for it before it starts
// listening. On a free tier the Postgres sleeps too, so a slow or unreachable
// database used to abort startup, Render would restart, and it would fail the
// same way again — a crash loop where nothing ever answers and the app just
// says "waking up" forever. Now we listen immediately, migrate in the
// background with retries, and tell callers plainly while we wait.
let dbReady = false;
let dbError: string | null = null;

app.use('/api', (req, res, next) => {
  if (dbReady || req.path === '/health') return next();
  res.status(503).json({ error: DB_ASLEEP });
});

const wrap = wrapper();

/**
 * Idempotency for mutations replayed from the offline queue.
 *
 * A client that loses the response to a request cannot tell whether it applied,
 * so it replays on reconnect. Without this, a replayed "log workout" duplicates
 * the entry and a replayed habit toggle silently un-checks the day.
 *
 * The key is claimed *before* the handler runs, so two concurrent replays of the
 * same op can't both execute; if the handler then fails, the claim is released
 * so a genuine retry still works. It counts as applied only once the handler has
 * answered: an app that gave up waiting and asks again while the first try is
 * still running is told to come back, not that it's saved, since that try may
 * yet fail. A claim nobody finished (the server was restarted halfway) is taken
 * over after OP_STALE.
 */
const OP_STALE = '2 minutes';
async function idempotency(req: AuthedRequest, res: express.Response, next: express.NextFunction) {
  const opId = req.headers['x-orbit-op-id'];
  if (!dbReady || typeof opId !== 'string' || !opId || opId.length > 64) return next();
  const uid = req.userId!;
  try {
    const claim = await pool.query(
      `INSERT INTO client_ops (op_id, user_id, done) VALUES ($1,$2,FALSE)
       ON CONFLICT (user_id, op_id) DO UPDATE SET created_at = now()
         WHERE NOT client_ops.done AND client_ops.created_at < now() - $3::interval`,
      [opId, uid, OP_STALE]
    );
    if (claim.rowCount === 0) {
      const op = await one<{ done: boolean }>('SELECT done FROM client_ops WHERE op_id = $1 AND user_id = $2', [opId, uid]);
      // Still being saved, or that try has just failed and let go of it.
      if (!op?.done) return res.status(503).json({ error: DB_ASLEEP });
      // Already applied — hand back current state so the client converges.
      return res.json(await buildState(uid));
    }
  } catch {
    return next(); // never let bookkeeping block a real write
  }
  // Mark it applied, or release the claim if the write didn't actually succeed,
  // before the answer goes out: the app may send it again the moment it hears.
  const answer = res.json.bind(res);
  res.json = (body: any) => {
    const sql =
      res.statusCode >= 400
        ? 'DELETE FROM client_ops WHERE op_id = $1 AND user_id = $2'
        : 'UPDATE client_ops SET done = TRUE WHERE op_id = $1 AND user_id = $2';
    query(sql, [opId, uid])
      .catch(() => {})
      .finally(() => answer(body));
    return res;
  };
  next();
}

// One password policy, applied at signup, reset and change alike.
const MIN_PASSWORD = 8;
const PASSWORD_RULE = `Password must be at least ${MIN_PASSWORD} characters`;

const emailOk = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

/** The app's themes (web/src/lib/skins.ts); anything else is ignored. */
const SKINS = new Set(['classic', 'terminal', 'kawaii', 'notebook', 'calm', 'chalk']);

// ---- Web Push (daily reminders) ----
// Public key is safe to ship; only the private key must be a secret env var.
const VAPID_PUBLIC =
  process.env.VAPID_PUBLIC ||
  'BMIgmf32_561c9TFt8EHWPQ4z3sufBEYboGA7rs5xtqx5sp5EACgoIndkpaQi47Ws-fo-5RO7FZ1K_vEBB92YSg';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE || '';
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:youssif_mohammed@aucegypt.edu';
const pushReady = !!VAPID_PRIVATE;
if (pushReady) {
  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);
}

// Warm, rotating reminder copy — a different line each day.
const REMINDER_MESSAGES = [
  'How did today go? Take a moment to log it 🌙',
  'Time to reflect on your day — it only takes about 2 minutes ✨',
  "Before the day's over, jot down how it went 📝",
  'A quick check-in keeps your streak of growth going 🌱',
  "Two minutes now, a clearer picture later. Log today's day 💫",
  'Wind down and capture your day — you’ve got this 🌇',
  'Your future self will thank you. Log today in ~2 minutes 🙌',
];

// ---------------- Auth ----------------

app.post(
  '/api/auth/signup',
  // Per address, and a whole campus or mobile network can share one: enough
  // for a room of people to join at once, not for a script to fill the database.
  rateLimit('signup', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    // The name is optional. Without one the apps greet people without a name
    // ("Welcome to Orpit"), never with a stand-in name that isn't theirs.
    const name = String(req.body.name || '').trim().slice(0, 80);
    // Date of birth, taken at sign-up because it is the only moment everyone
    // passes through. Not required: refusing to create an account over it would
    // cost more real users than the one feature it gates is worth, and anyone
    // who skips it is simply not eligible until they add it.
    const dob = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.dob || '')) ? String(req.body.dob) : null;
    if (!emailOk(email)) return res.status(400).json({ error: 'Enter a valid email' });
    if (password.length < MIN_PASSWORD)
      return res.status(400).json({ error: PASSWORD_RULE });

    const existing = await one('SELECT id FROM users WHERE email = $1', [email]);
    if (existing) return res.status(409).json({ error: 'That email is already registered' });

    const hash = await bcrypt.hash(password, 10);
    const user = await tx(async (c) => {
      const { rows } = await c.query(
        `INSERT INTO users (email, password_hash, name, onboarded, intro_done, dob)
         VALUES ($1,$2,$3,TRUE,FALSE,
                 CASE WHEN $4::date IS NOT NULL
                       AND $4::date <= CURRENT_DATE
                       AND $4::date >= CURRENT_DATE - INTERVAL '120 years'
                      THEN $4::date END)
         RETURNING id`,
        [email, hash, name, dob]
      );
      const id = rows[0].id as number;
      await seedUser(c, id, clientDay(req));
      return id;
    });

    res.json({ token: signToken(user, 0), state: await buildState(user) });
  })
);

const LOGIN_WINDOW = 10 * 60 * 1000;
app.post(
  '/api/auth/login',
  rateLimit('login', 200, LOGIN_WINDOW),
  wrap(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    // Wrong passwords are counted for the account being tried: ten from one
    // place, and a hundred from everywhere together, so guessing from many
    // addresses gets nowhere while a stranger's guesses don't soon lock out the
    // owner. Counted before the password is checked, so a burst sent at once
    // can't slip through, and whether or not the account exists.
    const who = email.slice(0, 200);
    const here = `login:${who}:${clientIp(req)}`;
    const wait = take(here, 10, LOGIN_WINDOW) || take(`login:${who}`, 100, LOGIN_WINDOW);
    if (wait) return tooMany(res, wait);
    const u = await one<{ id: number; password_hash: string | null; token_version: number }>(
      'SELECT id, password_hash, token_version FROM users WHERE email = $1',
      [email]
    );
    if (!u || !u.password_hash || !(await bcrypt.compare(password, u.password_hash)))
      return res.status(401).json({ error: 'Incorrect email or password' });
    forget(here);
    res.json({ token: signToken(u.id, u.token_version ?? 0), state: await buildState(u.id) });
  })
);

// Sign in / sign up with a Google ID token (from Google Identity Services).
// Tests serve Google's answers from this machine: GOOGLE_TOKENINFO_URL is only
// honoured under NODE_ENV=test, so a stray setting can never make production
// trust anyone but Google.
const GOOGLE_TOKENINFO =
  (process.env.NODE_ENV === 'test' && process.env.GOOGLE_TOKENINFO_URL) || 'https://oauth2.googleapis.com/tokeninfo';
/** What Google says a credential (an ID token) is, once it's known to be Google's and issued for our app; or why not. */
async function readGoogleToken(credential: string): Promise<{ payload: any } | { status: number; error: string }> {
  if (!credential) return { status: 400, error: 'Missing Google credential' };
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return { status: 500, error: 'Google sign-in is not configured' };
  let payload: any;
  try {
    const r = await fetch(GOOGLE_TOKENINFO + '?id_token=' + encodeURIComponent(credential));
    payload = await r.json();
  } catch {
    return { status: 401, error: 'Could not verify Google sign-in' };
  }
  const iss = payload?.iss;
  if (payload?.aud !== clientId || !(iss === 'accounts.google.com' || iss === 'https://accounts.google.com')) {
    return { status: 401, error: 'Invalid Google sign-in' };
  }
  return { payload };
}

app.post(
  '/api/auth/google',
  rateLimit('google', 200, 10 * 60 * 1000),
  wrap(async (req, res) => {
    // Verify the ID token with Google and confirm it was issued for our app.
    const token = await readGoogleToken(String(req.body.credential || ''));
    if ('error' in token) return res.status(token.status).json({ error: token.error });
    const { payload } = token;
    const email = String(payload.email || '').trim().toLowerCase();
    const googleId = String(payload.sub || '');
    const name = String(payload.name || email.split('@')[0] || 'Friend');
    if (!email || !googleId) return res.status(401).json({ error: 'Invalid Google account' });
    // Google vouches for the address only when the token says so (tokeninfo
    // sends the string "true"). An address it doesn't vouch for may not be the
    // person's, so it links nothing and makes nothing.
    const emailVerified = payload.email_verified === true || payload.email_verified === 'true';

    // Find by google_id, else link to the account with that email (only when
    // Google vouches for the address), else create and seed.
    let user = await one<{ id: number }>('SELECT id FROM users WHERE google_id = $1', [googleId]);
    if (!user) {
      const byEmail = await one<{ id: number }>('SELECT id FROM users WHERE email = $1', [email]);
      if (byEmail && emailVerified) {
        // As for Apple: linked only if the account holds no other Google ID,
        // since replacing one would strand the person it belongs to. And an
        // address nobody ever confirmed may have been registered ahead of its
        // owner by someone else (pre-account takeover): Google proves who
        // owns it, so that password and its sessions stop working. The owner
        // can set a password from Settings once signed in.
        const linked = await query(
          `UPDATE users SET google_id = $1,
             password_hash = CASE WHEN email_verified THEN password_hash ELSE NULL END,
             token_version = token_version + CASE WHEN email_verified THEN 0 ELSE 1 END,
             email_verified = TRUE
           WHERE id = $2 AND (google_id IS NULL OR google_id = $1) RETURNING id`,
          [googleId, byEmail.id]
        );
        if (!linked.length) return res.status(409).json({ error: 'That email is already registered' });
        user = byEmail;
      } else if (byEmail) {
        // Someone holds that address and Google doesn't vouch for it: taking
        // it over would hand them the account. Sign in the usual way instead.
        return res.status(409).json({ error: 'That email is already registered' });
      } else if (!emailVerified) {
        return res.status(401).json({ error: 'Invalid Google account' });
      } else {
        try {
          const id = await tx(async (c) => {
            const { rows } = await c.query(
              `INSERT INTO users (email, name, google_id, onboarded, intro_done, email_verified)
               VALUES ($1,$2,$3,TRUE,FALSE,TRUE) RETURNING id`,
              [email, name, googleId]
            );
            const uid = rows[0].id as number;
            await seedUser(c, uid, clientDay(req));
            return uid;
          });
          user = { id };
        } catch (e: any) {
          if (e?.code !== '23505') throw e;
          // Two first sign-ins at once (a double tap): the other made it.
          const made = await one<{ id: number }>('SELECT id FROM users WHERE google_id = $1', [googleId]);
          if (!made) return res.status(409).json({ error: 'That email is already registered' });
          user = made;
        }
      }
    }
    const tv = await one<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [user.id]);
    res.json({ token: signToken(user.id, tv?.token_version ?? 0), state: await buildState(user.id) });
  })
);

// Sign in / sign up with Apple: the identity token from Sign in with Apple
// (native on iOS, Apple's JS on the web), checked here against Apple's keys
// (apple.ts). Off until APPLE_CLIENT_IDS is set, so a server deployed without
// it starts as before and answers 503. Setup: APPLE_SIGNIN.md.
// Passkeys would get their own pair of endpoints beside this one (WebAuthn
// registration and assertion); not built yet.
const appleKeys = new AppleKeys();
app.post(
  '/api/auth/apple',
  rateLimit('apple', 200, 10 * 60 * 1000),
  wrap(async (req, res) => {
    const clientIds = appleClientIds();
    if (!clientIds.length) return res.status(503).json({ error: 'Apple sign-in is not configured' });
    const token = String(req.body.identityToken || '');
    if (!token) return res.status(400).json({ error: 'Missing Apple credential' });
    let who: AppleIdentity;
    try {
      who = await verifyAppleToken(token, { clientIds, keys: appleKeys });
    } catch (e) {
      return res.status(401).json({ error: e instanceof AppleTokenError ? 'Invalid Apple sign-in' : 'Could not verify Apple sign-in' });
    }
    // Apple sends the name to the app once, on the first sign-in, and never
    // puts it in the token; the app passes it along when it has it.
    const name = appleName(req.body);

    // Find by apple_id, else link to the account with that email (only when
    // Apple vouches for the address), else create and seed.
    let user = await one<{ id: number; name: string }>('SELECT id, name FROM users WHERE apple_id = $1', [who.sub]);
    if (user) {
      // The first sign-in's name can be lost (it failed after Apple answered).
      if (!user.name && name) await query('UPDATE users SET name = $1 WHERE id = $2', [name, user.id]);
    } else {
      const byEmail = who.email
        ? await one<{ id: number; name: string }>('SELECT id, name FROM users WHERE email = $1', [who.email])
        : null;
      if (byEmail && who.emailVerified) {
        // Linked only if the account holds no other Apple ID: replacing one
        // would strand the person it belongs to (they'd no longer be found).
        // And an address nobody ever confirmed may have been registered ahead
        // of its owner by someone else (pre-account takeover): Apple proves
        // who owns it, so that password and its sessions stop working. The
        // owner can set a password from Settings once signed in (a reset
        // link isn't sent to an account with no password).
        const linked = await query(
          `UPDATE users SET apple_id = $1,
             password_hash = CASE WHEN email_verified THEN password_hash ELSE NULL END,
             token_version = token_version + CASE WHEN email_verified THEN 0 ELSE 1 END,
             email_verified = TRUE,
             name = CASE WHEN name = '' THEN $2 ELSE name END
           WHERE id = $3 AND (apple_id IS NULL OR apple_id = $1) RETURNING id`,
          [who.sub, name, byEmail.id]
        );
        if (!linked.length) return res.status(409).json({ error: 'That email is already registered' });
        user = byEmail;
      } else if (byEmail) {
        // Someone holds that address and Apple doesn't vouch for it: taking it
        // over would hand them the account. Sign in the usual way instead.
        return res.status(409).json({ error: 'That email is already registered' });
      } else if (!who.email || !who.emailVerified) {
        // Apple shares the address (or its Hide My Email relay) on every
        // sign-in once it's been granted, and vouches for it; without one
        // there's nothing to make the account with, and an address Apple
        // doesn't vouch for would hold it against its real owner.
        return res.status(400).json({ error: 'Apple didn’t share an email address' });
      } else {
        // A Hide My Email address is still a real, verified inbox: Apple
        // forwards to the person's own address (once our sending domain is
        // registered with Apple: APPLE_SIGNIN.md).
        const email = who.email;
        try {
          const id = await tx(async (c) => {
            const { rows } = await c.query(
              `INSERT INTO users (email, name, apple_id, onboarded, intro_done, email_verified)
               VALUES ($1,$2,$3,TRUE,FALSE,TRUE) RETURNING id`,
              [email, name, who.sub]
            );
            const uid = rows[0].id as number;
            await seedUser(c, uid, clientDay(req));
            return uid;
          });
          user = { id, name };
        } catch (e: any) {
          if (e?.code !== '23505') throw e;
          // Two first sign-ins at once (a double tap): the other made it.
          const made = await one<{ id: number; name: string }>('SELECT id, name FROM users WHERE apple_id = $1', [who.sub]);
          if (!made) return res.status(409).json({ error: 'That email is already registered' });
          user = made;
        }
      }
    }
    const tv = await one<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [user.id]);
    res.json({ token: signToken(user.id, tv?.token_version ?? 0), state: await buildState(user.id) });
  })
);

// Epoch-millis helper, mirroring state.ts.
const TS = (col: string) => `(EXTRACT(EPOCH FROM ${col}) * 1000)::float8 AS ts`;

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

// Send transactional mail via Brevo (if configured). Returns false if not set up,
// so callers can degrade gracefully rather than fail the whole request.
async function sendMail(tag: string, to: string, subject: string, htmlContent: string): Promise<boolean> {
  // Tests read mail from a file instead of sending it.
  const outbox = process.env.MAIL_OUTBOX;
  if (outbox) {
    appendFileSync(outbox, JSON.stringify({ tag, to, subject, html: htmlContent }) + '\n');
    return true;
  }
  const key = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM;
  if (!key || !from) {
    console.log(`[${tag}] Brevo not configured — missing`, !key ? 'BREVO_API_KEY' : 'MAIL_FROM');
    return false;
  }
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: from, name: 'Orpit' },
        to: [{ email: to }],
        subject,
        htmlContent,
      }),
    });
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      console.log(`[${tag}] Brevo rejected email (HTTP ${r.status}):`, body);
    } else {
      console.log(`[${tag}] Brevo accepted email for`, to);
    }
    return r.ok;
  } catch (e) {
    console.log(`[${tag}] Brevo request threw:`, e instanceof Error ? e.message : e);
    return false;
  }
}

const mailButton = (link: string, label: string, ar = false) =>
  `<p><a href="${link}" style="display:inline-block;background:#5c57c9;color:#fff;padding:12px 22px;border-radius:12px;text-decoration:none;font-weight:600">${label}</a></p>
   <p style="color:#807a70;font-size:13px">${ar ? 'أو الصق هذا الرابط:' : 'Or paste this link:'} <span dir="ltr">${link}</span></p>`;

/** Both apps send their language with each request, so its emails can match it. (Older versions of the app named the header after its old name.) */
const wantsArabic = (req: express.Request) => (req.get('x-orpit-lang') || req.get('x-orbit-lang')) === 'ar';
const mailWrap = (ar: boolean, inner: string) =>
  `<div dir="${ar ? 'rtl' : 'ltr'}" style="font-family:sans-serif;font-size:15px;color:#211f1b">${inner}</div>`;

const sendResetEmail = (to: string, link: string, ar = false) =>
  ar
    ? sendMail(
        'reset',
        to,
        'إعادة تعيين كلمة مرور Orpit',
        mailWrap(
          true,
          `<p>اضغط الزر لتعيين كلمة مرور جديدة. ينتهي هذا الرابط خلال ساعة.</p>
      ${mailButton(link, 'إعادة تعيين كلمة المرور', true)}
      <p style="color:#807a70;font-size:13px">إن لم تطلب ذلك، يمكنك تجاهل هذه الرسالة.</p>`
        )
      )
    : sendMail(
        'reset',
        to,
        'Reset your Orpit password',
        mailWrap(
          false,
          `<p>Tap the button to set a new password. This link expires in 1 hour.</p>
      ${mailButton(link, 'Reset password')}
      <p style="color:#807a70;font-size:13px">If you didn't request this, you can ignore this email.</p>`
        )
      );

// Request a reset link (always responds ok, so it can't be used to probe emails).
app.post(
  '/api/auth/request-reset',
  rateLimit('reset', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (emailOk(email)) {
      // Per inbox, so nobody can be sent a pile of them. Counted for any address, so it doesn't say which have accounts.
      const wait = take(`reset-to:${email.slice(0, 200)}`, 5, 60 * 60 * 1000);
      if (wait) return tooMany(res, wait);
      const u = await one<{ id: number; password_hash: string | null }>(
        'SELECT id, password_hash FROM users WHERE email = $1',
        [email]
      );
      // Only for accounts that actually have a password (not Google-only).
      if (!u) {
        console.log('[reset] no account found for', email);
      } else if (!u.password_hash) {
        console.log('[reset] account', email, 'has no password (Google-only) — no email sent');
      } else {
        const token = randomBytes(32).toString('hex');
        const expires = new Date(Date.now() + 60 * 60 * 1000);
        await query('DELETE FROM password_resets WHERE user_id = $1', [u.id]);
        await query(
          'INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1,$2,$3)',
          [sha256(token), u.id, expires]
        );
        const base = process.env.APP_URL || `https://${req.headers.host}`;
        await sendResetEmail(email, `${base}/reset?token=${token}`, wantsArabic(req));
      }
    } else {
      console.log('[reset] rejected malformed email:', JSON.stringify(req.body.email));
    }
    res.json({ ok: true });
  })
);

// Set a new password from a reset token, and log the user in.
app.post(
  '/api/auth/reset-password',
  rateLimit('reset-pw', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const token = String(req.body.token || '');
    const password = String(req.body.password || '');
    // Reset used to allow 6 while signup demanded 8 — a downgrade path around
    // our own policy. One constant now governs every entry point.
    if (password.length < MIN_PASSWORD) return res.status(400).json({ error: PASSWORD_RULE });
    const row = await one<{ user_id: number; expires_at: string }>(
      'SELECT user_id, expires_at FROM password_resets WHERE token_hash = $1',
      [sha256(token)]
    );
    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'This reset link is invalid or has expired' });
    }
    const hash = await bcrypt.hash(password, 10);
    // Whoever was signed in with the old password is signed out: that's what a
    // reset is for. This device gets a sign-in that matches. Opening the link
    // also proves the inbox is theirs, as the confirmation link does.
    const u = await one<{ token_version: number }>(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1, email_verified = TRUE WHERE id = $2 RETURNING token_version',
      [hash, row.user_id]
    );
    await query('DELETE FROM password_resets WHERE user_id = $1', [row.user_id]);
    res.json({ token: signToken(row.user_id, u?.token_version ?? 0), state: await buildState(row.user_id) });
  })
);

// Full, unwindowed history for "export my data".
//
// The state bundle is capped to a rolling window so routine requests stay
// small — but an export is the one place that must be complete. Users are told
// to export before deleting their account, so a silently truncated file here
// would be the worst possible data loss.
app.get(
  '/api/export',
  requireAuth,
  wrap(async (req, res) => {
    res.json(await readBackup(req.userId!));
  })
);

// ---------------- Email verification ----------------
//
// Deliberately not a gate: an unverified account works exactly like a verified
// one. Verification exists so password reset can reach a real inbox, so the
// app nudges rather than blocks.

app.post(
  '/api/verify/send',
  requireAuth,
  rateLimit('verify-send', 5, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const u = await one<{ email: string; email_verified: boolean }>(
      'SELECT email, email_verified FROM users WHERE id = $1',
      [uid]
    );
    if (!u) return res.status(404).json({ error: 'Not found' });
    if (u.email_verified) return res.json({ ok: true, already: true });

    const token = randomBytes(32).toString('hex');
    await query('DELETE FROM email_verifications WHERE user_id = $1', [uid]);
    await query(
      'INSERT INTO email_verifications (token, user_id, email, expires_at) VALUES ($1,$2,$3,$4)',
      [sha256(token), uid, u.email, new Date(Date.now() + 24 * 60 * 60 * 1000)]
    );
    const base = process.env.APP_URL || `https://${req.headers.host}`;
    const link = `${base}/verify?token=${token}`;
    const ar = wantsArabic(req);
    const sent = await sendMail(
      'verify',
      u.email,
      ar ? 'أكّد بريدك الإلكتروني في Orpit' : 'Confirm your email for Orpit',
      ar
        ? mailWrap(
            true,
            `<p>أكّد هذا العنوان لتتمكن من استعادة حسابك إن نسيت كلمة المرور.</p>
        ${mailButton(link, 'تأكيد البريد', true)}
        <p style="color:#807a70;font-size:13px">ينتهي هذا الرابط خلال 24 ساعة. إن لم تسجّل في Orpit، يمكنك تجاهل هذه الرسالة.</p>`
          )
        : mailWrap(
            false,
            `<p>Confirm this address so you can recover your account if you ever forget your password.</p>
        ${mailButton(link, 'Confirm email')}
        <p style="color:#807a70;font-size:13px">This link expires in 24 hours. If you didn't sign up for Orpit, you can ignore this email.</p>`
          )
    );
    if (!sent) return res.status(503).json({ error: "Email isn't set up on the server yet" });
    res.json({ ok: true });
  })
);

// Public: the link lands here straight from the inbox, with no session.
app.post(
  '/api/verify/confirm',
  rateLimit('verify-confirm', 100, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const row = await one<{ user_id: number; email: string; expires_at: string }>(
      'SELECT user_id, email, expires_at FROM email_verifications WHERE token = $1',
      [sha256(String(req.body.token || ''))]
    );
    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      return res.status(400).json({ error: 'This link is invalid or has expired' });
    }
    // Only confirm the address the link was issued for — if the user changed
    // their email in the meantime, the old link must not verify the new one.
    await query('UPDATE users SET email_verified = TRUE WHERE id = $1 AND email = $2', [row.user_id, row.email]);
    await query('DELETE FROM email_verifications WHERE user_id = $1', [row.user_id]);
    res.json({ ok: true });
  })
);

// Confirm the address with Google instead of a link: the person, already
// signed in here, signs in to the Google account with the same address, and
// Google vouches that it's theirs. The same proof as opening the email, with
// no email to send. It confirms the address and nothing else: Google isn't
// linked as a way to sign in.
app.post(
  '/api/verify/google',
  requireAuth,
  rateLimit('verify-google', 20, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const token = await readGoogleToken(String(req.body.credential || ''));
    if ('error' in token) return res.status(token.status).json({ error: token.error });
    const { payload } = token;
    const vouched = payload.email_verified === true || payload.email_verified === 'true';
    const email = String(payload.email || '').trim().toLowerCase();
    const u = await one<{ email: string }>('SELECT email FROM users WHERE id = $1', [uid]);
    if (!u) return res.status(404).json({ error: 'Not found' });
    if (!vouched || !email || email !== u.email.trim().toLowerCase())
      return res.status(400).json({ error: 'That Google account has a different email' });
    await query('UPDATE users SET email_verified = TRUE WHERE id = $1 AND lower(email) = $2', [uid, email]);
    await query('DELETE FROM email_verifications WHERE user_id = $1', [uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- State ----------------

app.get(
  '/api/state',
  requireAuth,
  wrap(async (req, res) => res.json(await buildState(req.userId!)))
);

app.patch(
  '/api/me',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const fields: Record<string, any> = {};
    if (typeof req.body.name === 'string') fields.name = req.body.name.trim();
    if (typeof req.body.email === 'string') {
      const e = req.body.email.trim().toLowerCase();
      // Never blank: an account with no address can't be signed in to or recovered.
      if (!emailOk(e)) return res.status(400).json({ error: 'Enter a valid email' });
      // The apps send the address along with a new name. Unchanged, it's as
      // proven as it was.
      const now = await one<{ email: string }>('SELECT lower(email) AS email FROM users WHERE id = $1', [uid]);
      if (e !== now?.email) fields.email = e;
    }
    if (['light', 'dark', 'system'].includes(req.body.theme)) fields.theme = req.body.theme;
    if (typeof req.body.reminders === 'boolean') fields.reminders = req.body.reminders;
    if (typeof req.body.haptics === 'boolean') fields.haptics = req.body.haptics;
    // Any ISO 4217 code: the app offers every currency in circulation.
    if (typeof req.body.currency === 'string' && /^[A-Z]{3}$/.test(req.body.currency)) fields.currency = req.body.currency;
    // Profile photo: a data URL to set it, or null to remove it.
    if (req.body.avatar === null) fields.avatar = null;
    else if (typeof req.body.avatar === 'string' && req.body.avatar.startsWith('data:image/')) {
      fields.avatar = req.body.avatar;
    }
    // Dashboard layout (JSON string of per-screen block order).
    if (typeof req.body.layout === 'string') fields.layout = req.body.layout.slice(0, 4000);
    // Daily reminder time (HH:MM) + the device's timezone.
    if (req.body.reminderTime === null) fields.reminder_time = null;
    else if (typeof req.body.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(req.body.reminderTime)) {
      fields.reminder_time = req.body.reminderTime;
    }
    if (typeof req.body.reminderTz === 'string' && req.body.reminderTz.length < 64) {
      fields.reminder_tz = req.body.reminderTz;
    }
    // Claimed achievement badges — synced so reveals follow the account.
    if (Array.isArray(req.body.claimedBadges)) {
      const ids = req.body.claimedBadges.filter((x: unknown) => typeof x === 'string').slice(0, 200);
      fields.claimed_badges = JSON.stringify(ids);
    }
    if (typeof req.body.introDone === 'boolean') fields.intro_done = req.body.introDone;
    if (Number.isFinite(Number(req.body.textScale))) {
      fields.text_scale = Math.min(1.4, Math.max(0.85, Number(req.body.textScale)));
    }
    if (typeof req.body.windDown === 'boolean') fields.wind_down = req.body.windDown;
    if (typeof req.body.shareUsage === 'boolean') {
      fields.share_usage = req.body.shareUsage;
      // Off means off, including what was counted before.
      if (!req.body.shareUsage) await query('DELETE FROM usage_counts WHERE user_id = $1', [uid]);
    }
    // Accent colour (older apps still send it) + which trackers to show.
    if (typeof req.body.accent === 'string' && req.body.accent.length < 20) fields.accent = req.body.accent;
    // The look: one of the app's themes, which replaced the accent colour.
    if (typeof req.body.skin === 'string' && SKINS.has(req.body.skin)) fields.skin = req.body.skin;
    // Times of day for habits, and whether a habit's time passing locks it.
    if (req.body.sections === null) fields.day_sections = null;
    else if (req.body.sections !== undefined) {
      const sections = cleanSections(req.body.sections);
      if (sections) fields.day_sections = JSON.stringify(sections);
    }
    if (typeof req.body.sectionLock === 'boolean') fields.section_lock = req.body.sectionLock;
    if (Array.isArray(req.body.modules)) {
      fields.modules = JSON.stringify(req.body.modules.filter((x: unknown) => typeof x === 'string').slice(0, 20));
    } else if (req.body.modules === null) {
      // Null is "everything on", what the website sends when the last
      // tracker is switched back on. Ignoring it left that switch stuck off.
      fields.modules = null;
    }

    const keys = Object.keys(fields);
    if (keys.length) {
      // A new address hasn't been proven yet: it loses its verified mark, and
      // any link still out goes, so an old one can't confirm the new address
      // (nor reset the password from an inbox that's no longer theirs).
      const sets = [...keys.map((k, i) => `${k} = $${i + 2}`), ...(fields.email ? ['email_verified = FALSE'] : [])].join(', ');
      try {
        await query(`UPDATE users SET ${sets} WHERE id = $1`, [uid, ...keys.map((k) => fields[k])]);
      } catch (e: any) {
        if (e.code === '23505') return res.status(409).json({ error: 'That email is taken' });
        throw e;
      }
      if (fields.email) {
        await query('DELETE FROM email_verifications WHERE user_id = $1', [uid]);
        await query('DELETE FROM password_resets WHERE user_id = $1', [uid]);
        await query('DELETE FROM deletion_requests WHERE user_id = $1', [uid]);
      }
      if (keys.some((k) => k === 'reminders' || k === 'reminder_time' || k === 'reminder_tz')) forgetReminders();
    }
    res.json(await buildState(uid));
  })
);

// ---------------- Habits ----------------

/**
 * The day it is where the person is, as the apps send it with every request:
 * what a new habit starts from. The server's own day is UTC's, and at one in
 * the morning in Cairo that's still yesterday, which the habit then missed.
 * Only a day next to the server's can be real; anything else is left out.
 */
function clientDay(req: AuthedRequest): string | null {
  const day = String(req.headers['x-orpit-day'] || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  return Math.abs(Date.parse(day) - today) <= 86_400_000 ? day : null;
}

app.post(
  '/api/habits',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const steps = req.body.auto === 'steps';
    const name = String(req.body.name || (steps ? 'Steps' : '')).trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const color = String(req.body.color || (steps ? 'emerald' : 'teal'));
    const target = String(req.body.target || 'Daily');
    const days = /^[01]{7}$/.test(req.body.days) ? req.body.days : '1111111';
    const why = req.body.why ? String(req.body.why).slice(0, 300) : null;
    const cue = req.body.cue ? String(req.body.cue).trim().slice(0, 120) || null : null;
    const rt = /^\d{2}:\d{2}$/.test(req.body.reminderTime) ? req.body.reminderTime : null;
    if (steps) {
      // Bringing the Steps habit back (there's only ever one). It starts today.
      await tx(async (c) => {
        const has = await c.query(`SELECT 1 FROM habits WHERE user_id = $1 AND auto = 'steps'`, [uid]);
        if (has.rowCount) return;
        await c.query(
          `INSERT INTO habits (user_id, name, color, target, days, sort, why, reminder_time, cue, auto, goal, since)
           VALUES ($1,$2,$3,$4,$5,-1,$6,$7,$8,'steps',$9,$10)`,
          [uid, name, color, target, days, why, rt, cue, stepGoal(req.body.goal), clientDay(req)]
        );
        await c.query(`UPDATE steps SET ticked = FALSE WHERE user_id = $1 AND day >= CURRENT_DATE - 1`, [uid]);
        await autoTickSteps(c, uid);
      });
      return res.json(await buildState(uid));
    }
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM habits WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO habits (user_id, name, color, target, days, sort, why, reminder_time, cue, slot, since) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [uid, name, color, target, days, max!.m, why, rt, cue, cleanSlot(req.body.slot) ?? null, clientDay(req)]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/habits/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const owned = await one<{ locked: boolean; auto: string | null; goal: number | null }>(
      'SELECT locked, auto, goal FROM habits WHERE id = $1 AND user_id = $2',
      [req.params.id, uid]
    );
    if (!owned) return res.status(404).json({ error: 'Habit not found' });
    if (owned.locked) return res.status(400).json({ error: 'This habit is permanent and can’t be edited' });
    const days = /^[01]{7}$/.test(req.body.days) ? req.body.days : '1111111';
    const why = req.body.why ? String(req.body.why).slice(0, 300) : null;
    const cue = req.body.cue ? String(req.body.cue).trim().slice(0, 120) || null : null;
    const rt = /^\d{2}:\d{2}$/.test(req.body.reminderTime) ? req.body.reminderTime : null;
    const paused = !!req.body.paused;
    const archived = !!req.body.archived;
    // Only the Steps habit has a goal; keep it unless a new one was sent.
    const goal = owned.auto === 'steps' ? (req.body.goal === undefined ? owned.goal : stepGoal(req.body.goal)) : null;
    // The time of day; an app from before times of day doesn't send one, and
    // its edits leave the habit where it was.
    const slot = cleanSlot(req.body.slot);
    await tx(async (c) => {
      await c.query(
        `UPDATE habits SET name = $1, color = $2, target = $3, days = $4, why = $5,
                reminder_time = $6, paused = $7, archived = $8, cue = $9, goal = $10,
                slot = CASE WHEN $13::boolean THEN $14 ELSE slot END
         WHERE id = $11 AND user_id = $12`,
        [name, String(req.body.color || 'teal'), String(req.body.target || 'Daily'), days, why, rt, paused, archived, cue, goal, req.params.id, uid, slot !== undefined, slot ?? null]
      );
      // A lower goal can already be met today.
      if (owned.auto === 'steps') await autoTickSteps(c, uid);
    });
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/habits/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const owned = await one<{ locked: boolean }>(
      'SELECT locked FROM habits WHERE id = $1 AND user_id = $2',
      [req.params.id, uid]
    );
    if (owned?.locked) return res.status(400).json({ error: 'This habit is permanent and can’t be deleted' });
    await query('DELETE FROM habits WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// Toggle a habit's completion for a given day (default: today).
app.post(
  '/api/habits/:id/toggle',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const owned = await one('SELECT id FROM habits WHERE id = $1 AND user_id = $2', [
      req.params.id,
      uid,
    ]);
    if (!owned) return res.status(404).json({ error: 'Habit not found' });
    const day = /^\d{4}-\d{2}-\d{2}$/.test(req.body.day)
      ? req.body.day
      : new Date().toISOString().slice(0, 10);
    // `done` sets the day rather than flipping it: what the iPhone's widgets
    // and Siri send, where the phone's copy may be out of date (ticked on the
    // website since). Without it, a flip, as every older app sends.
    const want = typeof req.body.done === 'boolean' ? req.body.done : null;
    const existing =
      want === null
        ? await one('SELECT 1 FROM habit_checkins WHERE habit_id = $1 AND day = $2', [req.params.id, day])
        : !want;
    if (existing) {
      await query('DELETE FROM habit_checkins WHERE habit_id = $1 AND day = $2', [
        req.params.id,
        day,
      ]);
    } else {
      await query(
        'INSERT INTO habit_checkins (habit_id, user_id, day) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
        [req.params.id, uid, day]
      );
    }
    res.json(await buildState(uid));
  })
);

// ---------------- Steps ----------------
// The phone reads each day's step total from Health Connect (where Google
// Fit, Samsung Health, Fitbit and the rest save them, merged so nothing is
// counted twice) and sends it here. A day that reaches the Steps habit's goal
// ticks the habit, once: a check-in the person takes back stays taken back.

/** A step goal someone could mean: whole steps, 500 to 100,000. */
function stepGoal(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 500 && n <= 100_000 ? n : STEP_GOAL;
}

/**
 * Tick the Steps habit for every day whose steps reached its goal and that
 * hasn't had its chance yet. Only from the day the habit was added: syncing a
 * month of history mustn't rewrite weeks that were already scored.
 */
async function autoTickSteps(c: PoolClient, uid: number): Promise<string[]> {
  const h = (
    await c.query<{ id: string; goal: number | null; days: string; paused: boolean; archived: boolean }>(
      `SELECT id::text, goal, days, paused, archived FROM habits WHERE user_id = $1 AND auto = 'steps' ORDER BY id LIMIT 1`,
      [uid]
    )
  ).rows[0];
  if (!h || h.paused || h.archived || !h.goal) return [];
  const due = (
    await c.query<{ day: string }>(
      `SELECT to_char(s.day, 'YYYY-MM-DD') AS day FROM steps s, habits h
       WHERE s.user_id = $1 AND h.id = $2 AND NOT s.ticked AND s.count >= $3 AND s.day >= COALESCE(h.since, h.created_at::date)`,
      [uid, h.id, h.goal]
    )
  ).rows;
  const ticked: string[] = [];
  for (const { day } of due) {
    // Only on a day the habit is planned for (Sun..Sat mask).
    if (h.days[new Date(`${day}T12:00:00Z`).getUTCDay()] === '1') {
      const r = await c.query('INSERT INTO habit_checkins (habit_id, user_id, day) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [h.id, uid, day]);
      if (r.rowCount) ticked.push(day);
    }
    await c.query('UPDATE steps SET ticked = TRUE WHERE user_id = $1 AND day = $2', [uid, day]);
  }
  return ticked;
}

app.post(
  '/api/steps',
  requireAuth,
  rateLimit('steps', 240, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const rows: any[] = Array.isArray(req.body.days) ? req.body.days.slice(0, 62) : [];
    const days = rows
      .map((r) => ({ day: String(r?.day || ''), count: Math.round(Number(r?.count)), source: r?.source ? String(r.source).slice(0, 40) : null }))
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.day) && Number.isFinite(r.count) && r.count >= 0 && r.count <= 200_000);
    const ticked = await saveSteps(uid, days);
    // The phone's background check only needs to know it landed.
    if (req.query.lean) return res.json({ ok: true, ticked });
    res.json({ ...(await buildState(uid)), ticked });
  })
);

/**
 * Save each day's steps and tick the Steps habit where they reached its goal.
 * A day counted by both the phone and a Fitbit keeps the higher of the two
 * (each misses the steps taken without it), so the two syncs settle on one
 * number instead of overwriting each other; a source correcting its own day
 * always wins.
 */
async function saveSteps(uid: number, days: { day: string; count: number; source: string | null }[]): Promise<string[]> {
  return tx(async (c) => {
    for (const d of days)
      await c.query(
        `INSERT INTO steps (user_id, day, count, source) VALUES ($1,$2,$3,$4)
         ON CONFLICT (user_id, day) DO UPDATE SET
           count = CASE WHEN (steps.source IS NOT DISTINCT FROM 'Fitbit') <> (EXCLUDED.source IS NOT DISTINCT FROM 'Fitbit')
                        THEN GREATEST(steps.count, EXCLUDED.count) ELSE EXCLUDED.count END,
           source = CASE WHEN (steps.source IS NOT DISTINCT FROM 'Fitbit') <> (EXCLUDED.source IS NOT DISTINCT FROM 'Fitbit') AND steps.count > EXCLUDED.count
                         THEN steps.source ELSE COALESCE(EXCLUDED.source, steps.source) END,
           updated_at = now()`,
        [uid, d.day, d.count, d.source]
      );
    return autoTickSteps(c, uid);
  });
}

// Persist a new habit order (drag-to-sort).
app.patch(
  '/api/habits/order',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const ids = Array.isArray(req.body.ids) ? req.body.ids.slice(0, 200) : [];
    await tx(async (c) => {
      for (let i = 0; i < ids.length; i++) {
        await c.query('UPDATE habits SET sort = $1 WHERE id = $2 AND user_id = $3', [i, ids[i], uid]);
      }
    });
    res.json(await buildState(uid));
  })
);

// ---------------- Workout categories ----------------

app.post(
  '/api/categories',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM workout_categories WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO workout_categories (user_id, name, color, sort) VALUES ($1,$2,$3,$4)',
      [uid, name, String(req.body.color || 'coral'), max!.m]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/categories/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    await query(
      'UPDATE workout_categories SET name = $1, color = $2 WHERE id = $3 AND user_id = $4',
      [name, String(req.body.color || 'coral'), req.params.id, uid]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/categories/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const cats = await query<{ id: string }>(
      'SELECT id::text FROM workout_categories WHERE user_id = $1 ORDER BY sort, id',
      [uid]
    );
    if (cats.length <= 1) return res.status(400).json({ error: 'Keep at least one category' });
    const fallback = cats.find((c) => c.id !== req.params.id)!.id;
    await tx(async (c) => {
      await c.query('UPDATE workouts SET category_id = $1 WHERE category_id = $2 AND user_id = $3', [
        fallback,
        req.params.id,
        uid,
      ]);
      await c.query('DELETE FROM workout_categories WHERE id = $1 AND user_id = $2', [
        req.params.id,
        uid,
      ]);
    });
    res.json(await buildState(uid));
  })
);

// ---------------- Workouts ----------------

/**
 * Normalise a strength-set list coming from the client. Sets are stored as
 * JSONB, so this is the only guard against junk reaching the column: cap the
 * count, coerce every field, and drop anything without an exercise name.
 */
function cleanSets(raw: unknown): string | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out = raw
    .slice(0, 100)
    .map((s: any) => ({
      ex: String(s?.ex ?? '').trim().slice(0, 60),
      reps: Math.max(0, Math.min(9999, Math.round(Number(s?.reps) || 0))),
      weight: s?.weight == null || s.weight === '' ? null : Math.max(0, Math.min(9999, Number(s.weight) || 0)),
    }))
    .filter((s) => s.ex);
  return out.length ? JSON.stringify(out) : null;
}

app.post(
  '/api/workouts',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const cat = await one<{ id: string; name: string }>(
      'SELECT id::text, name FROM workout_categories WHERE id = $1 AND user_id = $2',
      [req.body.catId, uid]
    );
    if (!cat) return res.status(400).json({ error: 'Unknown category' });
    const name = String(req.body.name || '').trim() || cat.name;
    // Optional explicit timestamp lets the user log a workout for a past day.
    const ts =
      req.body.ts != null && Number.isFinite(Number(req.body.ts))
        ? new Date(Number(req.body.ts))
        : new Date();
    await query(
      `INSERT INTO workouts (user_id, category_id, name, dur, dist, kcal, intensity, ts, note, sets)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        uid,
        cat.id,
        name,
        Number(req.body.dur) || 0,
        req.body.dist ? String(req.body.dist) : null,
        req.body.kcal ? Number(req.body.kcal) : null,
        req.body.intensity ? String(req.body.intensity) : null,
        ts,
        req.body.note ? String(req.body.note).slice(0, 500) : null,
        cleanSets(req.body.sets),
      ]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/workouts/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query(
      // `sets` is only touched when the client sends the key at all, so edits
      // that don't involve strength logging can't wipe an existing set list.
      `UPDATE workouts SET
         dur = $1,
         category_id = COALESCE($2, category_id),
         dist = $3, kcal = $4,
         sets = CASE WHEN $5::boolean THEN $6::jsonb ELSE sets END
       WHERE id = $7 AND user_id = $8`,
      [
        Number(req.body.dur) || 0,
        req.body.catId || null,
        req.body.dist ? String(req.body.dist) : null,
        req.body.kcal ? Number(req.body.kcal) : null,
        Object.prototype.hasOwnProperty.call(req.body, 'sets'),
        cleanSets(req.body.sets),
        req.params.id,
        uid,
      ]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/workouts/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const gone = await one<{ ext_id: string | null }>('DELETE FROM workouts WHERE id = $1 AND user_id = $2 RETURNING ext_id', [req.params.id, uid]);
    if (gone?.ext_id) await query('INSERT INTO health_ignored (user_id, ext_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, gone.ext_id]);
    res.json(await buildState(uid));
  })
);

// ---------------- Nights ----------------

app.post(
  '/api/nights',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    // Optional explicit timestamp lets the user log a night for a past day.
    const ts =
      req.body.ts != null && Number.isFinite(Number(req.body.ts))
        ? new Date(Number(req.body.ts))
        : new Date();
    const night = [
      uid,
      Number(req.body.hours) || 0,
      Number(req.body.quality) || 0,
      req.body.bedH != null ? Number(req.body.bedH) : null,
      req.body.wakeH != null ? Number(req.body.wakeH) : null,
      ts,
      req.body.note ? String(req.body.note).slice(0, 500) : null,
    ];
    // A night ending within four hours of one that's there is that night
    // again (the rule the health import goes by), so it's put right rather
    // than counted twice. A nap later in the day is its own.
    const same = await one(
      `UPDATE nights SET hours = $2, quality = $3, bed_h = $4, wake_h = $5, ts = $6, note = COALESCE($7, note)
       WHERE id = (SELECT id FROM nights WHERE user_id = $1 AND ts BETWEEN $6::timestamptz - interval '4 hours' AND $6::timestamptz + interval '4 hours'
                   ORDER BY abs(extract(epoch FROM ts - $6::timestamptz)) LIMIT 1)
       RETURNING id`,
      night
    );
    if (!same) await query('INSERT INTO nights (user_id, hours, quality, bed_h, wake_h, ts, note) VALUES ($1,$2,$3,$4,$5,$6,$7)', night);
    res.json(await buildState(uid));
  })
);

// Editing a night changes the one row in place. It used to be a delete and
// then an add: if the add failed the night was simply gone, and a night from
// the health app lost where it came from (and was marked as thrown away).
app.patch(
  '/api/nights/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const b = req.body || {};
    const hours = Number(b.hours);
    const quality = Number(b.quality);
    if (!Number.isFinite(hours) || hours < 0 || hours > 24) return res.status(400).json({ error: 'Hours must be between 0 and 24' });
    if (!Number.isFinite(quality) || quality < 0 || quality > 10) return res.status(400).json({ error: 'Quality must be between 0 and 10' });
    const clock = (v: unknown) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
    const ts = b.ts != null && Number.isFinite(Number(b.ts)) ? new Date(Number(b.ts)) : null;
    const row = await one(
      `UPDATE nights SET hours = $1, quality = $2, bed_h = $3, wake_h = $4, note = $5, ts = COALESCE($6, ts)
       WHERE id = $7 AND user_id = $8 RETURNING id`,
      [hours, Math.round(quality), clock(b.bedH), clock(b.wakeH), b.note ? String(b.note).slice(0, 500) : null, ts, req.params.id, uid]
    );
    if (!row) return res.status(404).json({ error: 'That night is gone' });
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/nights/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const gone = await one<{ ext_id: string | null }>('DELETE FROM nights WHERE id = $1 AND user_id = $2 RETURNING ext_id', [req.params.id, uid]);
    if (gone?.ext_id) await query('INSERT INTO health_ignored (user_id, ext_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, gone.ext_id]);
    res.json(await buildState(uid));
  })
);

// ---------------- Transactions ----------------

/** Attach, replace or clear a transaction's receipt. `undefined` leaves it alone. */
async function saveTxnPhoto(uid: number, txnId: string | number, raw: unknown): Promise<void> {
  if (raw === undefined) return;
  if (raw === null || raw === '') {
    await query('DELETE FROM txn_photos WHERE txn_id = $1 AND user_id = $2', [txnId, uid]);
    return;
  }
  const data = cleanPhoto(raw);
  if (!data) return;
  await query(
    `INSERT INTO txn_photos (txn_id, user_id, data) VALUES ($1,$2,$3)
     ON CONFLICT (txn_id) DO UPDATE SET data = EXCLUDED.data, created_at = now()`,
    [txnId, uid, data]
  );
}

// Fetched on demand when the user actually opens a receipt, so images never
// ride along with the state bundle.
app.get(
  '/api/txns/:id/photo',
  requireAuth,
  wrap(async (req, res) => {
    const row = await one<{ data: string }>(
      'SELECT data FROM txn_photos WHERE txn_id = $1 AND user_id = $2',
      [req.params.id, req.userId!]
    );
    if (!row) return res.status(404).json({ error: 'No receipt' });
    res.json({ photo: row.data });
  })
);

app.put(
  '/api/txns/:id/photo',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const owns = await one('SELECT id FROM txns WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    if (!owns) return res.status(404).json({ error: 'Not found' });
    if (req.body.photo && !cleanPhoto(req.body.photo)) {
      return res.status(413).json({ error: 'That image is too large — try a smaller photo' });
    }
    await saveTxnPhoto(uid, req.params.id, req.body.photo ?? null);
    res.json(await buildState(uid));
  })
);

/**
 * Validate a transfer's destination account.
 *
 * A transfer is a row carrying `to_acc_id`. It must name two different accounts
 * that both belong to this user, or the balances it produces are meaningless —
 * and a destination pointing at someone else's account would be worse than
 * meaningless. Returns the id to store, or throws for the caller to 400 on.
 */
async function transferTarget(uid: number, body: Record<string, unknown>): Promise<string | null> {
  const to = body.toAccId ? String(body.toAccId) : null;
  if (!to) return null;
  const from = body.accId ? String(body.accId) : null;
  if (!from) throw new Error('A transfer needs an account to move money from');
  if (from === to) throw new Error('Pick two different accounts');
  const own = await query<{ id: string }>(
    'SELECT id::text FROM accounts WHERE user_id = $1 AND id = ANY($2::bigint[])',
    [uid, [from, to]]
  );
  if (own.length !== 2) throw new Error('Account not found');
  return to;
}

app.post(
  '/api/txns',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const amt = Number(req.body.amount);
    if (!amt) return res.status(400).json({ error: 'Amount required' });
    let toAccId: string | null;
    try {
      toAccId = await transferTarget(uid, req.body);
    } catch (e) {
      return res.status(400).json({ error: (e as Error).message });
    }
    // A transfer is never income: it always leaves the source account, and the
    // destination side is derived from the sign when balances are computed.
    // A balance correction keeps the sign it was sent with — it can go either
    // way, and which way is the whole content of the entry.
    const adjust = !toAccId && !!req.body.adjust;
    const income = !toAccId && !adjust && !!req.body.income;
    // Money back for a purchase: positive, but not income.
    const refund = !toAccId && !adjust && !income && !!req.body.refund;
    const cat = toAccId ? 'Transfer' : adjust ? 'Adjustment' : String(req.body.cat || 'Other');
    const ts = req.body.ts ? new Date(Number(req.body.ts)) : new Date();
    const row = await one<{ id: string }>(
      `INSERT INTO txns (user_id, name, cat, amount, income, acc_id, to_acc_id, adjust, note, ts)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id::text`,
      [
        uid,
        String(req.body.name || cat),
        cat,
        adjust ? amt : income || refund ? Math.abs(amt) : -Math.abs(amt),
        income,
        req.body.accId || null,
        toAccId,
        adjust,
        req.body.note ? String(req.body.note) : null,
        ts,
      ]
    );
    if (row) await saveTxnPhoto(uid, row.id, req.body.photo);
    res.json(await buildState(uid));
  })
);

// Payments read out of the phone's bank messages.
//
// A batch, because the device catches up on everything since it last looked and
// sending twenty separate requests over a patchy connection is twenty chances
// to half-fail.
//
// The message text is not sent and is not stored. What arrives is what the
// device read out of it (an amount, a name, a date, which bank and card) and a
// hash of the message, which is the only thing that makes a repeat
// recognisable.
//
// The device has already done the reading: categories, currency, which
// messages are the same payment, which pairs are a transfer between the user's
// own accounts. This end does what needs the database: finds or creates the
// account each message belongs to, keeps each account's last reported balance,
// and writes the entries.
//
// Every entry is keyed on (user_id, sms_key). That is the duplicate story, and
// it belongs here rather than on the device: a phone only knows the messages it
// has read itself, so two phones on one account would each import the same
// payment. A key that already exists is rewritten only while the entry is still
// as the import left it (txns.auto), which is how a better reader can fix
// entries an older one got wrong without undoing anything the user changed.

// Categories an import may create when the user has nothing that fits. Mirrors
// CREATABLE in web/src/lib/merchants.ts.
const SMS_CATEGORIES: Record<string, { icon: string; color: string; kind: 'expense' | 'income' }> = {
  Groceries: { icon: 'cart', color: 'emerald', kind: 'expense' },
  'Eating out': { icon: 'food', color: 'coral', kind: 'expense' },
  Coffee: { icon: 'coffee', color: 'amber', kind: 'expense' },
  Fuel: { icon: 'car', color: 'blue', kind: 'expense' },
  Bills: { icon: 'bolt', color: 'amber', kind: 'expense' },
  Subscriptions: { icon: 'repeat', color: 'purple', kind: 'expense' },
  Fitness: { icon: 'heart', color: 'rose', kind: 'expense' },
  Travel: { icon: 'star', color: 'teal', kind: 'expense' },
  Education: { icon: 'laptop', color: 'cyan', kind: 'expense' },
  Cash: { icon: 'cash', color: 'emerald', kind: 'expense' },
  Transfers: { icon: 'repeat', color: 'blue', kind: 'expense' },
  Fees: { icon: 'other', color: 'text2', kind: 'expense' },
  Income: { icon: 'cash', color: 'emerald', kind: 'income' },
};

const ACCOUNT_TYPES = ['Bank', 'Credit card', 'Wallet', 'Cash'];
const ACCOUNT_COLOR: Record<string, string> = { Bank: 'blue', 'Credit card': 'indigo', Wallet: 'rose', Cash: 'emerald' };

interface SmsLinkIn {
  sender: string;
  card: string;
  label: string;
  type: string;
}

function readLink(v: unknown): SmsLinkIn | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const sender = String(o.sender || '').trim().slice(0, 40);
  if (!sender) return null;
  const card = o.card ? String(o.card).replace(/\D/g, '').slice(-4) : '';
  const label = String(o.label || sender).trim().slice(0, 60) || sender;
  const type = ACCOUNT_TYPES.includes(String(o.type)) ? String(o.type) : 'Bank';
  return { sender, card, label, type };
}

/**
 * The account a bank message belongs to, created the first time a sender is
 * seen. The first two steps mirror accountForLink in web/src/lib/ledger.ts.
 */
async function accountForSms(c: PoolClient, uid: number, l: SmsLinkIn, seen: Map<string, string>): Promise<string> {
  const k = `${l.sender.toLowerCase()}|${l.card}`;
  const known = seen.get(k);
  if (known) return known;

  // 1. This sender and card has been seen before.
  let id: string | undefined = (
    await c.query<{ id: string }>(
      'SELECT acc_id::text AS id FROM account_links WHERE user_id = $1 AND lower(sender) = lower($2) AND card = $3',
      [uid, l.sender, l.card]
    )
  ).rows[0]?.id;

  // 2. A new card or account number from a bank the user has one account
  //    with. A debit card and the account behind it are the same money.
  if (!id && l.type !== 'Credit card') {
    const r = await c.query<{ id: string }>(
      `SELECT DISTINCT a.id::text AS id FROM account_links k JOIN accounts a ON a.id = k.acc_id
       WHERE k.user_id = $1 AND lower(k.sender) = lower($2) AND a.type <> 'Credit card'`,
      [uid, l.sender]
    );
    if (r.rows.length === 1) id = r.rows[0].id;
  }

  // 3. An account the user made by hand for this bank before turning
  //    tracking on: "CIB", "CIB current". Cash is never one of them; a
  //    "Vodafone Cash" wallet is not the money in someone's pocket.
  if (!id) {
    const r = await c.query<{ id: string; name: string; type: string }>(
      `SELECT a.id::text AS id, a.name, a.type FROM accounts a
       WHERE a.user_id = $1 AND a.type <> 'Cash'
         AND NOT EXISTS (SELECT 1 FROM account_links k WHERE k.acc_id = a.id)
         AND position(lower($2) in lower(a.name)) > 0
       ORDER BY a.sort, a.id`,
      [uid, l.sender]
    );
    const fit = r.rows.filter((a) => (a.type === 'Credit card') === (l.type === 'Credit card'));
    const best = (l.card && fit.find((a) => a.name.includes(l.card))) || fit[0];
    if (best) id = best.id;
  }

  // 4. A bank the user hasn't told the app about: open an account for it.
  //    It starts at zero and takes its balance from the first message that
  //    reports one.
  if (!id) {
    const max = await c.query<{ m: number }>('SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM accounts WHERE user_id = $1', [uid]);
    id = (
      await c.query<{ id: string }>(
        'INSERT INTO accounts (user_id, name, type, color, opening, sort) VALUES ($1,$2,$3,$4,0,$5) RETURNING id::text AS id',
        [uid, l.label, l.type, ACCOUNT_COLOR[l.type] || 'blue', max.rows[0].m]
      )
    ).rows[0].id;
  }

  await c.query('INSERT INTO account_links (user_id, acc_id, sender, card) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [
    uid,
    id,
    l.sender,
    l.card,
  ]);
  seen.set(k, id);
  return id;
}

/** Keep an account's reported balance, unless a newer one is already held. */
async function anchorBalance(c: PoolClient, uid: number, accId: string, balance: unknown, ts: Date) {
  const b = Number(balance);
  if (balance == null || !isFinite(b) || Math.abs(b) > 1e11) return;
  await c.query(
    `UPDATE accounts SET sms_balance = $1, sms_balance_ts = $2
     WHERE id = $3 AND user_id = $4 AND (sms_balance_ts IS NULL OR sms_balance_ts <= $2)`,
    [b, ts, accId, uid]
  );
}

/**
 * A message that must never become an entry of its own: another copy of a
 * payment already recorded, or the other half of a transfer. If an earlier
 * import wrote it as an entry, that entry goes, unless the user has made it
 * their own.
 */
async function ignoreSms(c: PoolClient, uid: number, key: string) {
  if (!key) return;
  await c.query('INSERT INTO sms_ignored (user_id, sms_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, key]);
  await c.query('DELETE FROM txns WHERE user_id = $1 AND sms_key = $2 AND auto', [uid, key]);
}

interface SmsEntry {
  name: string;
  cat: string;
  amount: number;
  income: boolean;
  accId: string | null;
  toAccId: string | null;
  note: string | null;
  ts: Date;
  key: string;
  review: boolean;
  /** A hand-typed entry this may be the same payment as. */
  dupOf?: string | null;
  /** The other message of a possible transfer between the user's accounts. */
  pairKey?: string | null;
}

async function writeSms(c: PoolClient, uid: number, e: SmsEntry) {
  await c.query(
    `INSERT INTO txns (user_id, name, cat, amount, income, acc_id, to_acc_id, note, ts, sms_key, review, auto, dup_of, pair_key)
     SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,$12,$13
     WHERE NOT EXISTS (SELECT 1 FROM sms_ignored WHERE user_id = $1 AND sms_key = $10)
     ON CONFLICT (user_id, sms_key) WHERE sms_key IS NOT NULL DO UPDATE SET
       name = EXCLUDED.name, cat = EXCLUDED.cat, amount = EXCLUDED.amount, income = EXCLUDED.income,
       acc_id = EXCLUDED.acc_id, to_acc_id = EXCLUDED.to_acc_id, note = EXCLUDED.note, ts = EXCLUDED.ts,
       review = EXCLUDED.review, dup_of = EXCLUDED.dup_of, pair_key = EXCLUDED.pair_key
     WHERE txns.auto`,
    [uid, e.name, e.cat, e.amount, e.income, e.accId, e.toAccId, e.note, e.ts, e.key, e.review, e.dupOf ?? null, e.pairKey ?? null]
  );
  // An entry the user already edited keeps their wording, but one an older
  // import left without an account can still be given the right one.
  if (e.accId) {
    await c.query('UPDATE txns SET acc_id = $1 WHERE user_id = $2 AND sms_key = $3 AND acc_id IS NULL AND NOT auto', [e.accId, uid, e.key]);
  }
}

app.post(
  '/api/txns/sms',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const items = Array.isArray(req.body.items) ? req.body.items.slice(0, 300) : [];
    // Not "now": a first import walks back through old messages, and dating
    // them today would pile a year of spending onto one afternoon.
    const soon = Date.now() + 86400000;
    const str = (v: unknown, n: number) => (v == null ? '' : String(v).trim().slice(0, n));
    const keyOf = (v: unknown) => str(v, 80);

    await tx(async (c) => {
      const seen = new Map<string, string>();

      // Categories first, so every entry below lands in one that exists.
      const have = new Set(
        (await c.query<{ n: string }>('SELECT lower(name) AS n FROM fcats WHERE user_id = $1', [uid])).rows.map((r) => r.n)
      );
      const ensureCat = async (cat: string) => {
        const spec = SMS_CATEGORIES[cat];
        if (!spec || have.has(cat.toLowerCase())) return;
        await c.query(
          `INSERT INTO fcats (user_id, name, icon, color, kind, sort)
           SELECT $1,$2,$3,$4,$5, COALESCE(MAX(sort), -1) + 1 FROM fcats WHERE user_id = $1`,
          [uid, cat, spec.icon, spec.color, spec.kind]
        );
        have.add(cat.toLowerCase());
      };
      for (const it of items) {
        await ensureCat(str(it?.cat, 60));
        if (Number(it?.fee) > 0) await ensureCat(str(it?.feeCat, 60) || 'Fees');
      }

      for (const it of items) {
        const key = keyOf(it?.key);
        if (!key) continue;
        const amt = Math.abs(Number(it.amount));
        if (!isFinite(amt) || amt <= 0 || amt > 1e9) continue;
        const t = Number(it.ts);
        if (!isFinite(t) || t <= 0 || t > soon) continue;
        const ts = new Date(t);
        const link = readLink(it.link);
        const accId = link ? await accountForSms(c, uid, link, seen) : null;
        if (accId) await anchorBalance(c, uid, accId, it.balance, ts);

        const also: string[] = Array.isArray(it.alsoKeys) ? it.alsoKeys.slice(0, 10).map(keyOf).filter(Boolean) : [];
        // A copy the user already edited stands for the payment; this one is the repeat.
        const kept = also.length
          ? await c.query('SELECT 1 FROM txns WHERE user_id = $1 AND sms_key = ANY($2::text[]) AND NOT auto LIMIT 1', [uid, also])
          : { rowCount: 0 };
        if (kept.rowCount) {
          await ignoreSms(c, uid, key);
          for (const k of also) await c.query('INSERT INTO sms_ignored (user_id, sms_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, k]);
          continue;
        }
        for (const k of also) await ignoreSms(c, uid, k);

        // Already recorded from another message.
        if (it.dupOf) {
          await ignoreSms(c, uid, key);
          continue;
        }

        const name = str(it.name, 120) || 'Bank';
        const note = str(it.note, 200) || null;
        const review = !!it.review;
        const fee = Math.abs(Number(it.fee)) || 0;
        const feeCat = str(it.feeCat, 60) || 'Fees';

        // Where the money went, when it stayed the user's own.
        const from: string | null = accId;
        let to: string | null = null;
        let toBalance: unknown = null;
        let pairedAt: Date | null = null;
        const toLink = readLink(it.toLink);
        if (toLink) {
          to = await accountForSms(c, uid, toLink, seen);
          toBalance = it.toBalance;
        } else if (it.toAccId) {
          const own = await c.query<{ id: string }>('SELECT id::text AS id FROM accounts WHERE id = $1 AND user_id = $2', [
            String(it.toAccId),
            uid,
          ]);
          to = own.rows[0]?.id || null;
        } else if (it.pairOf) {
          // The other half arrived in an earlier batch. If it is still as
          // imported, the two become one transfer; otherwise the user has
          // already said what it was, and this one is filed as read.
          const other = await c.query<{ id: string; acc: string; key: string | null; amount: number; ts: Date }>(
            `SELECT id::text AS id, acc_id::text AS acc, sms_key AS key, amount, ts FROM txns
             WHERE id = $1 AND user_id = $2 AND auto AND to_acc_id IS NULL AND acc_id IS NOT NULL`,
            [String(it.pairOf), uid]
          );
          const o = other.rows[0];
          if (o && accId && o.acc !== accId) {
            // Dated at the earlier half. Each side's reported balance already
            // includes the move, and an entry dated at or before a reported
            // balance is not added to it again.
            const when = o.ts < ts ? o.ts : ts;
            if (it.income) {
              // The money-out half is already an entry: it becomes the
              // transfer, keyed by its own message, and this one is the echo.
              // Its amount included any fee; the fee is spending of its own.
              const fee = Math.round((Math.abs(Number(o.amount)) - amt) * 100) / 100;
              await c.query(
                `UPDATE txns SET name = 'Transfer', cat = 'Transfer', amount = $1, income = FALSE, to_acc_id = $2,
                        ts = $3, review = FALSE
                 WHERE id = $4 AND user_id = $5`,
                [-amt, accId, when, o.id, uid]
              );
              if (o.key && fee > 0 && fee < amt * 0.05) {
                await ensureCat(feeCat);
                await writeSms(c, uid, {
                  name: 'Transfer fee',
                  cat: feeCat,
                  amount: -fee,
                  income: false,
                  accId: o.acc,
                  toAccId: null,
                  note: null,
                  ts: when,
                  key: `${o.key}:fee`.slice(0, 90),
                  review: false,
                });
              }
              await ignoreSms(c, uid, key);
              continue;
            }
            // This is the money-out half: it becomes the transfer, and the
            // money-in entry already recorded goes.
            to = o.acc;
            pairedAt = when;
            await c.query('DELETE FROM txns WHERE id = $1 AND user_id = $2', [o.id, uid]);
            if (o.key) await c.query('INSERT INTO sms_ignored (user_id, sms_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, o.key]);
          }
        }
        if (to && to === from) {
          // Both ends are one account (a debit card paying into the account
          // behind it): nothing moved.
          await ignoreSms(c, uid, key);
          continue;
        }
        if (toLink && to) {
          // Each half's balance is anchored at its own message's time, and the
          // transfer is dated at the earlier of the two, so both reported
          // balances already include it and neither adds it again.
          const tt = Number(it.toTs);
          const inAt = isFinite(tt) && tt > 0 && tt <= soon ? new Date(tt) : ts;
          if (toBalance != null) await anchorBalance(c, uid, to, toBalance, inAt);
          pairedAt = inAt < ts ? inAt : ts;
        }

        if (to) {
          await writeSms(c, uid, {
            name: it.toAccId && !toLink ? name : 'Transfer',
            cat: 'Transfer',
            amount: -amt,
            income: false,
            accId: from,
            toAccId: to,
            note,
            ts: pairedAt || ts,
            key,
            review: false,
          });
          if (fee > 0) {
            await writeSms(c, uid, {
              name: it.toAccId && !toLink ? 'ATM fee' : 'Transfer fee',
              cat: feeCat,
              amount: -fee,
              income: false,
              accId: from,
              toAccId: null,
              note: null,
              ts: pairedAt || ts,
              key: `${key}:fee`.slice(0, 90),
              review: false,
            });
          }
          continue;
        }

        // A refund is money back for spending: positive, but not income, so it
        // lowers the month's spending instead of inflating its earnings.
        const income = !!it.income && !it.refund;
        // Only a hand-typed entry of this user's can be the one it may repeat.
        const typed = /^\d+$/.test(String(it.maybeSameAs || ''))
          ? await c.query('SELECT 1 FROM txns WHERE id = $1 AND user_id = $2 AND sms_key IS NULL', [String(it.maybeSameAs), uid])
          : { rowCount: 0 };
        await writeSms(c, uid, {
          name,
          cat: str(it.cat, 60) || (income ? 'Income' : 'Other'),
          amount: income || it.refund ? amt : -amt,
          income,
          accId,
          toAccId: null,
          note,
          ts,
          key,
          review: review || !!typed.rowCount,
          dupOf: typed.rowCount ? String(it.maybeSameAs) : null,
          pairKey: keyOf(it.pairKey) || null,
        });
      }
    });

    // A bill or salary waiting for its bank message may have just got it.
    await runRecurring(uid);

    // A plain state, like every other write. The count of what was actually
    // new is worked out on the device by diffing ids: this response also
    // travels through the offline queue, which replays a failed op later and
    // applies whatever comes back as the app state, so it cannot be a
    // different shape from every other one.
    res.json(await buildState(uid));
  })
);

// "Is this the payment you typed in?" Same: the bank's version stays (it has
// the shop, the account and the minute) and takes what the user gave theirs, a
// category, a note, a receipt; the typed one goes. Different: both stay, and
// the question isn't asked again.
app.post(
  '/api/txns/:id/same',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const id = String(req.params.id);
    const row = await one<{ dup: string | null; note: string | null }>(
      'SELECT dup_of::text AS dup, note FROM txns WHERE id = $1 AND user_id = $2',
      [id, uid]
    );
    if (!row) return res.status(404).json({ error: 'Not found' });
    await tx(async (c) => {
      if (req.body.same && row.dup) {
        const typed = (
          await c.query<{ cat: string; note: string | null; recurring: string | null }>(
            `SELECT cat, note, recurring_id::text AS recurring FROM txns
             WHERE id = $1 AND user_id = $2 AND sms_key IS NULL`,
            [row.dup, uid]
          )
        ).rows[0];
        if (typed) {
          await c.query(
            `UPDATE txns SET cat = CASE WHEN $1 IN ('Other', '') THEN cat ELSE $1 END,
                    note = COALESCE(note, $2), recurring_id = COALESCE(recurring_id, $3::bigint)
             WHERE id = $4 AND user_id = $5`,
            [typed.cat, typed.note, typed.recurring, id, uid]
          );
          // A receipt photo moves to the entry that stays, if it has none.
          await c.query(
            `UPDATE txn_photos SET txn_id = $1 WHERE txn_id = $2
               AND NOT EXISTS (SELECT 1 FROM txn_photos WHERE txn_id = $1)`,
            [id, row.dup]
          );
          await c.query('DELETE FROM txns WHERE id = $1 AND user_id = $2', [row.dup, uid]);
        }
      }
      await c.query('UPDATE txns SET dup_of = NULL, review = FALSE, auto = FALSE WHERE id = $1 AND user_id = $2', [id, uid]);
    });
    res.json(await buildState(uid));
  })
);

// "Yes, that was me moving my own money." Two imported entries, money out of
// one account and the same amount into another, become one transfer: the
// money-out entry turns into it, keyed by its own message, and the money-in
// entry goes. A difference between the two amounts is the fee.
app.post(
  '/api/txns/:id/pair',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const ids = [String(req.params.id), String(req.body.with || '')];
    const rows = await query<{ id: string; acc: string | null; amount: number; ts: Date; key: string | null }>(
      `SELECT id::text, acc_id::text AS acc, amount, ts, sms_key AS key FROM txns
       WHERE user_id = $1 AND id = ANY($2::bigint[]) AND to_acc_id IS NULL AND NOT adjust`,
      [uid, ids.filter((x) => /^\d+$/.test(x))]
    );
    const out = rows.find((r) => r.amount < 0);
    const into = rows.find((r) => r.amount > 0);
    if (rows.length !== 2 || !out || !into || !out.acc || !into.acc || out.acc === into.acc) {
      return res.status(400).json({ error: 'Those two can’t be one transfer' });
    }
    const amt = Math.abs(Number(into.amount));
    const fee = Math.round((Math.abs(Number(out.amount)) - amt) * 100) / 100;
    const when = out.ts < into.ts ? out.ts : into.ts;
    await tx(async (c) => {
      await c.query(
        `UPDATE txns SET name = 'Transfer', cat = 'Transfer', amount = $1, income = FALSE, to_acc_id = $2, ts = $3,
                review = FALSE, auto = FALSE, pair_key = NULL, dup_of = NULL
         WHERE id = $4 AND user_id = $5`,
        [-amt, into.acc, when, out.id, uid]
      );
      if (fee > 0 && fee < amt * 0.05) {
        await c.query(
          `INSERT INTO fcats (user_id, name, icon, color, kind, sort)
           SELECT $1, 'Fees', 'other', 'text2', 'expense', COALESCE(MAX(sort), -1) + 1 FROM fcats WHERE user_id = $1
           HAVING NOT EXISTS (SELECT 1 FROM fcats WHERE user_id = $1 AND lower(name) = 'fees')`,
          [uid]
        );
        await c.query(
          `INSERT INTO txns (user_id, name, cat, amount, income, acc_id, ts, sms_key)
           VALUES ($1, 'Transfer fee', 'Fees', $2, FALSE, $3, $4, $5) ON CONFLICT DO NOTHING`,
          [uid, -fee, out.acc, when, out.key ? `${out.key}:fee`.slice(0, 90) : null]
        );
      }
      await c.query('DELETE FROM txns WHERE id = $1 AND user_id = $2', [into.id, uid]);
      if (into.key) await c.query('INSERT INTO sms_ignored (user_id, sms_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, into.key]);
    });
    res.json(await buildState(uid));
  })
);

// The entries a bulk action is for: every one of them. These used to stop
// quietly at 1,000 or 2,000 while the app said it had done them all; a
// "select all" over a few years of entries is more than that.
const bulkIds = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(String).filter((x) => /^\d{1,18}$/.test(x)))] : []);

// Mark imported entries as looked at.
app.post(
  '/api/txns/reviewed',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const ids = bulkIds(req.body.ids);
    if (ids.length) {
      await query('UPDATE txns SET review = FALSE WHERE user_id = $1 AND id = ANY($2::bigint[])', [uid, ids]);
    }
    res.json(await buildState(uid));
  })
);

// One category for several entries at once: "everything from this shop is
// Groceries". The device picks the entries; this only applies the change.
app.post(
  '/api/txns/recat',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const ids = bulkIds(req.body.ids);
    const cat = String(req.body.cat || '').trim().slice(0, 60);
    if (!cat) return res.status(400).json({ error: 'Category required' });
    if (ids.length) {
      await query(
        `UPDATE txns SET cat = $1, review = FALSE, auto = FALSE
         WHERE user_id = $2 AND id = ANY($3::bigint[]) AND to_acc_id IS NULL AND NOT adjust`,
        [cat, uid, ids]
      );
    }
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/txns/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const amt = Number(req.body.amount);
    if (!amt) return res.status(400).json({ error: 'Amount required' });
    let toAccId: string | null;
    try {
      toAccId = await transferTarget(uid, req.body);
    } catch (e) {
      return res.status(400).json({ error: (e as Error).message });
    }
    const income = !toAccId && !!req.body.income;
    // Money back for a purchase stays positive without counting as income.
    const refund = !toAccId && !income && !!req.body.refund;
    const cat = toAccId ? 'Transfer' : String(req.body.cat || 'Other');
    const ts = req.body.ts ? new Date(Number(req.body.ts)) : new Date();
    await query(
      // Edited by hand: no longer a guess to review, and no later import may
      // overwrite it.
      `UPDATE txns SET name=$1, cat=$2, amount=$3, income=$4, acc_id=$5, to_acc_id=$6, note=$7, ts=$8,
              review=FALSE, auto=FALSE
       WHERE id=$9 AND user_id=$10`,
      [
        String(req.body.name || cat),
        cat,
        income || refund ? Math.abs(amt) : -Math.abs(amt),
        income,
        req.body.accId || null,
        toAccId,
        req.body.note ? String(req.body.note) : null,
        ts,
        req.params.id,
        uid,
      ]
    );
    await saveTxnPhoto(uid, req.params.id, req.body.photo);
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/txns/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const gone = await one<{ k: string | null }>(
      'DELETE FROM txns WHERE id = $1 AND user_id = $2 RETURNING sms_key AS k',
      [req.params.id, uid]
    );
    // An imported payment that gets deleted must stay deleted: the message it
    // came from is still in the phone's inbox and a later re-scan would find it
    // again. See the sms_ignored table.
    if (gone?.k) {
      await query('INSERT INTO sms_ignored (user_id, sms_key) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, gone.k]);
    }
    res.json(await buildState(uid));
  })
);

// Several entries deleted at once, from the website's table. The same rules as
// deleting one: an imported payment stays deleted, however many go together.
app.post(
  '/api/txns/delete',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const ids = bulkIds(req.body.ids);
    if (ids.length) {
      await tx(async (c) => {
        const gone = await c.query<{ k: string | null }>('DELETE FROM txns WHERE user_id = $1 AND id = ANY($2::bigint[]) RETURNING sms_key AS k', [uid, ids]);
        const keys = gone.rows.map((r) => r.k).filter((k): k is string => !!k);
        if (keys.length) {
          await c.query('INSERT INTO sms_ignored (user_id, sms_key) SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING', [uid, keys]);
        }
      });
    }
    res.json(await buildState(uid));
  })
);

// ---------------- Accounts ----------------

app.post(
  '/api/accounts',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM accounts WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO accounts (user_id, name, type, color, opening, sort) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid, name, String(req.body.type || 'Bank'), String(req.body.color || 'blue'), Number(req.body.opening) || 0, max!.m]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/accounts/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    await query(
      'UPDATE accounts SET name=$1, type=$2, color=$3, opening=$4 WHERE id=$5 AND user_id=$6',
      [name, String(req.body.type || 'Bank'), String(req.body.color || 'blue'), Number(req.body.opening) || 0, req.params.id, uid]
    );
    // "It's 12,400 right now": the same kind of fact a bank message reports,
    // so it is kept the same way, and whatever is logged afterwards adds to it.
    if (req.body.balanceNow != null && isFinite(Number(req.body.balanceNow))) {
      await query('UPDATE accounts SET sms_balance = $1, sms_balance_ts = now() WHERE id = $2 AND user_id = $3', [
        Number(req.body.balanceNow),
        req.params.id,
        uid,
      ]);
    }
    res.json(await buildState(uid));
  })
);

// Stop filing a sender's messages here. The next one from it finds or opens
// another account.
app.post(
  '/api/accounts/:id/unlink',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM account_links WHERE user_id = $1 AND acc_id = $2 AND lower(sender) = lower($3) AND card = $4', [
      uid,
      req.params.id,
      String(req.body.sender || ''),
      req.body.card ? String(req.body.card) : '',
    ]);
    res.json(await buildState(uid));
  })
);

// Two accounts that are really one: the debit card the app met before the
// account behind it, or a bank account made by hand before tracking began.
// Everything moves into the second, including where future messages go.
app.post(
  '/api/accounts/:id/merge',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const from = String(req.params.id);
    const into = String(req.body.into || '');
    if (!into || into === from) return res.status(400).json({ error: 'Pick another account' });
    const both = await query<{ id: string; opening: number; b: number | null; bts: Date | null }>(
      `SELECT id::text AS id, opening, sms_balance AS b, sms_balance_ts AS bts FROM accounts
       WHERE user_id = $1 AND id = ANY($2::bigint[])`,
      [uid, [from, into]]
    );
    if (both.length !== 2) return res.status(404).json({ error: 'Account not found' });
    const src = both.find((a) => a.id === from)!;
    const dst = both.find((a) => a.id === into)!;
    // Both reported a balance: they were one bank account seen through two
    // numbers, and the newer report is the truth. Only one: that one.
    const anchor = !src.bts ? dst : !dst.bts ? src : src.bts > dst.bts ? src : dst;
    await tx(async (c) => {
      // A transfer between the two is a move from an account to itself.
      await c.query(
        'DELETE FROM txns WHERE user_id = $1 AND ((acc_id = $2 AND to_acc_id = $3) OR (acc_id = $3 AND to_acc_id = $2))',
        [uid, from, into]
      );
      await c.query('UPDATE txns SET acc_id = $3 WHERE user_id = $1 AND acc_id = $2', [uid, from, into]);
      await c.query('UPDATE txns SET to_acc_id = $3 WHERE user_id = $1 AND to_acc_id = $2', [uid, from, into]);
      await c.query('UPDATE recurring SET acc_id = $3 WHERE user_id = $1 AND acc_id = $2', [uid, from, into]);
      await c.query('UPDATE goals SET acc_id = $3 WHERE user_id = $1 AND acc_id = $2', [uid, from, into]);
      await c.query('UPDATE account_links SET acc_id = $3 WHERE user_id = $1 AND acc_id = $2', [uid, from, into]);
      await c.query('UPDATE accounts SET opening = $1, sms_balance = $2, sms_balance_ts = $3 WHERE id = $4 AND user_id = $5', [
        (Number(src.opening) || 0) + (Number(dst.opening) || 0),
        anchor.b,
        anchor.bts,
        into,
        uid,
      ]);
      await c.query('DELETE FROM accounts WHERE id = $1 AND user_id = $2', [from, uid]);
    });
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/accounts/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await tx(async (c) => {
      // A transfer names both ends. With one of them gone the row describes a
      // move to or from nowhere, and keeping it would be worse than dropping it:
      // clearing the destination turns it into an ordinary expense, silently
      // inflating spending for a month the user may already have reviewed.
      // Ordinary transactions keep their history and merely lose the link.
      await c.query(
        'DELETE FROM txns WHERE user_id = $1 AND to_acc_id IS NOT NULL AND (acc_id = $2 OR to_acc_id = $2)',
        [uid, req.params.id]
      );
      await c.query('UPDATE txns SET acc_id = NULL WHERE acc_id = $1 AND user_id = $2', [req.params.id, uid]);
      await c.query('UPDATE recurring SET acc_id = NULL WHERE acc_id = $1 AND user_id = $2', [req.params.id, uid]);
      await c.query('UPDATE goals SET acc_id = NULL WHERE acc_id = $1 AND user_id = $2', [req.params.id, uid]);
      await c.query('DELETE FROM accounts WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    });
    res.json(await buildState(uid));
  })
);

// ---------------- Exchange rates ----------------

// What a foreign-currency payment is worth in the user's own currency. A card
// used abroad or a dollar subscription arrives in dollars; a ledger kept in
// pounds that adds 30 where 1,450 belongs is wrong by the whole exchange rate.
// Fetched from a free daily feed (fx.ts) and held for half a day: entries
// need the day's rate, not the minute's.
const fxCache = new Map<string, { at: number; rates: Record<string, number> }>();
const FX_TTL = 12 * 3600_000;

app.get(
  '/api/fx',
  requireAuth,
  wrap(async (req, res) => {
    const base = String(req.query.base || 'EGP').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
    if (base.length !== 3) return res.status(400).json({ error: 'Currency required' });
    const hit = fxCache.get(base);
    if (hit && Date.now() - hit.at < FX_TTL) return res.json({ base, rates: hit.rates, at: hit.at });
    const rates = await fetchRates(base);
    if (rates) {
      fxCache.set(base, { at: Date.now(), rates });
      return res.json({ base, rates, at: Date.now() });
    }
    // A stale rate beats none; no rate at all, and the device falls back to
    // its own rough table and flags the entries for a look.
    if (hit) return res.json({ base, rates: hit.rates, at: hit.at });
    res.status(503).json({ error: 'Rates unavailable' });
  })
);

// ---------------- Finance categories ----------------

const fcatKind = (v: unknown) => (v === 'income' ? 'income' : 'expense');
/** Another category of this kind already called that, whatever the capitals. */
const fcatNamed = (uid: number, name: string, kind: string, butNot: string = '0') =>
  one('SELECT 1 FROM fcats WHERE user_id = $1 AND lower(name) = lower($2) AND kind = $3 AND id <> $4 LIMIT 1', [uid, name, kind, butNot]);

app.post(
  '/api/fcats',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    if (await fcatNamed(uid, name, fcatKind(req.body.kind))) return res.status(400).json({ error: 'You already have a category with that name' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM fcats WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO fcats (user_id, name, icon, color, kind, sort) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid, name, String(req.body.icon || 'other'), String(req.body.color || 'coral'), req.body.kind === 'income' ? 'income' : 'expense', max!.m]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/fcats/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const kind = fcatKind(req.body.kind);
    const was = await one<{ name: string; kind: string }>('SELECT name, kind FROM fcats WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    if (!was) return res.status(404).json({ error: 'Not found' });
    // Two of one kind with the same name would be one category in every total.
    if ((name !== was.name || kind !== was.kind) && (await fcatNamed(uid, name, kind, req.params.id)))
      return res.status(400).json({ error: 'You already have a category with that name' });
    await tx(async (c) => {
      await c.query('UPDATE fcats SET name=$1, icon=$2, color=$3, kind=$4 WHERE id=$5 AND user_id=$6', [
        name, String(req.body.icon || 'other'), String(req.body.color || 'coral'), kind, req.params.id, uid,
      ]);
      if (name === was.name) return;
      // Entries, budgets and bills hold the category's name, so they take the
      // new one along. When the other kind has one called the same ("Other"
      // for spending and for income), only this kind's follow.
      const twin = (await c.query('SELECT 1 FROM fcats WHERE user_id = $1 AND name = $2 LIMIT 1', [uid, was.name])).rowCount;
      const mine = twin ? `AND income = ${was.kind === 'income' ? 'TRUE' : 'FALSE'}` : '';
      await c.query(`UPDATE txns SET cat = $1 WHERE user_id = $2 AND cat = $3 AND to_acc_id IS NULL AND NOT adjust ${mine}`, [name, uid, was.name]);
      await c.query(`UPDATE recurring SET cat = $1 WHERE user_id = $2 AND cat = $3 ${mine}`, [name, uid, was.name]);
      if (!twin || was.kind !== 'income') await c.query('UPDATE budgets SET cat = $1 WHERE user_id = $2 AND cat = $3', [name, uid, was.name]);
    });
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/fcats/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM fcats WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- Budgets ----------------

app.post(
  '/api/budgets',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const cat = String(req.body.cat || '').trim();
    if (!cat) return res.status(400).json({ error: 'Category required' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM budgets WHERE user_id = $1',
      [uid]
    );
    await query('INSERT INTO budgets (user_id, cat, limit_amt, sort, rollover) VALUES ($1,$2,$3,$4,$5)', [
      uid,
      cat,
      Number(req.body.limit) || 0,
      max!.m,
      !!req.body.rollover,
    ]);
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/budgets/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('UPDATE budgets SET cat=$1, limit_amt=$2, rollover=$5 WHERE id=$3 AND user_id=$4', [
      String(req.body.cat || '').trim(),
      Number(req.body.limit) || 0,
      req.params.id,
      uid,
      !!req.body.rollover,
    ]);
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/budgets/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM budgets WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- Goals ----------------

app.post(
  '/api/goals',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM goals WHERE user_id = $1',
      [uid]
    );
    await query(
      `INSERT INTO goals (user_id, name, target, current, color, due_ts, sort, acc_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT id FROM accounts WHERE id = $8 AND user_id = $1))`,
      [uid, name, Number(req.body.target) || 0, Number(req.body.current) || 0, String(req.body.color || 'indigo'), req.body.dueTs ? new Date(Number(req.body.dueTs)) : null, max!.m, /^\d+$/.test(String(req.body.accId || '')) ? String(req.body.accId) : null]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/goals/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    await query(
      `UPDATE goals SET name=$1, target=$2, current=$3, color=$4, due_ts=$5,
              acc_id=(SELECT id FROM accounts WHERE id = $8 AND user_id = $7)
       WHERE id=$6 AND user_id=$7`,
      [name, Number(req.body.target) || 0, Number(req.body.current) || 0, String(req.body.color || 'indigo'), req.body.dueTs ? new Date(Number(req.body.dueTs)) : null, req.params.id, uid, /^\d+$/.test(String(req.body.accId || '')) ? String(req.body.accId) : null]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/goals/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM goals WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- Recurring ----------------

/**
 * A due date someone picked: null when none was sent, undefined when it can't
 * be one. Not further back than a month: each period since would be written
 * into their money the next time bills are posted.
 */
function dueDate(v: unknown): Date | null | undefined {
  if (v == null || v === '') return null;
  const ms = Number(v);
  const day = 86_400_000;
  return Number.isFinite(ms) && ms > Date.now() - 32 * day && ms < Date.now() + 5 * 366 * day ? new Date(ms) : undefined;
}

app.post(
  '/api/recurring',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const next = dueDate(req.body.nextTs);
    if (next === undefined) return res.status(400).json({ error: 'Pick a date' });
    await query(
      'INSERT INTO recurring (user_id, name, cat, acc_id, amount, freq, next_ts, income, due_day) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [uid, name, String(req.body.cat || 'Other'), req.body.accId || null, Number(req.body.amount) || 0, String(req.body.freq || 'Monthly'), next ?? new Date(Date.now() + 30 * 86400000), !!req.body.income, next?.getUTCDate() ?? null]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/recurring/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    // Sent only when the person moved the date. The day they picked is what
    // next month aims for, so a bill on the 31st isn't stuck on the 28th
    // after February; an edit that leaves the date alone leaves that too.
    const next = dueDate(req.body.nextTs);
    if (next === undefined) return res.status(400).json({ error: 'Pick a date' });
    await query(
      `UPDATE recurring SET name=$1, cat=$2, acc_id=$3, amount=$4, freq=$5, income=$8,
              next_ts=COALESCE($9, next_ts),
              due_day=CASE WHEN $9::timestamptz IS NOT NULL THEN $10::smallint WHEN freq = $5 THEN due_day END
       WHERE id=$6 AND user_id=$7`,
      [name, String(req.body.cat || 'Other'), req.body.accId || null, Number(req.body.amount) || 0, String(req.body.freq || 'Monthly'), req.params.id, uid, !!req.body.income, next, next?.getUTCDate() ?? null]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/recurring/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM recurring WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- Counters ----------------

// ---------------- Milestones ----------------
// A date counted forward from. Stored as a bare DATE, and validated as one:
// anything else reaching a DATE column is a 400 rather than a crash.

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

app.post(
  '/api/milestones',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const since = String(req.body.since || '');
    if (!DATE_ONLY.test(since)) return res.status(400).json({ error: 'Pick a date' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM milestones WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO milestones (user_id, name, since, color, icon, sort) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid, name.slice(0, 60), since, String(req.body.color || 'indigo'), String(req.body.icon || 'star'), max!.m]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/milestones/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const since = String(req.body.since || '');
    if (!DATE_ONLY.test(since)) return res.status(400).json({ error: 'Pick a date' });
    await query(
      'UPDATE milestones SET name=$1, since=$2, color=$3, icon=$4 WHERE id=$5 AND user_id=$6',
      [name.slice(0, 60), since, String(req.body.color || 'indigo'), String(req.body.icon || 'star'), req.params.id, uid]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/milestones/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM milestones WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- A brief from an assistant ----------------
// Someone's scheduled assistant (Claude, running their morning brief) posts
// the finished brief here, and Orpit shows it at the top of its own brief.
// The assistant proves who it's for with a key the person made in Orpit:
// shown once, kept only as a hash, replaced or revoked from Profile.

const keyInfo = (uid: number) =>
  one<{ createdAt: number; lastUsedAt: number | null }>(
    `SELECT (EXTRACT(EPOCH FROM created_at) * 1000)::float8 AS "createdAt",
            CASE WHEN last_used_at IS NULL THEN NULL ELSE (EXTRACT(EPOCH FROM last_used_at) * 1000)::float8 END AS "lastUsedAt"
     FROM assistant_keys WHERE user_id = $1`,
    [uid]
  );

app.get(
  '/api/assistant/key',
  requireAuth,
  wrap(async (req, res) => {
    const k = await keyInfo(req.userId!);
    res.json(k ? { exists: true, ...k } : { exists: false });
  })
);

// Make a key, replacing any before it. The only time it's ever shown.
app.post(
  '/api/assistant/key',
  requireAuth,
  rateLimit('assistant-key', 10, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const key = `orb_${randomBytes(24).toString('hex')}`;
    await query(
      `INSERT INTO assistant_keys (user_id, key_hash) VALUES ($1,$2)
       ON CONFLICT (user_id) DO UPDATE SET key_hash = EXCLUDED.key_hash, created_at = now(), last_used_at = NULL`,
      [uid, sha256(key)]
    );
    res.json({ key, ...(await keyInfo(uid)) });
  })
);

app.delete(
  '/api/assistant/key',
  requireAuth,
  wrap(async (req, res) => {
    await query('DELETE FROM assistant_keys WHERE user_id = $1', [req.userId!]);
    res.json({ exists: false });
  })
);

app.post(
  '/api/assistant/brief',
  rateLimit('assistant-brief', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const auth = String(req.headers['x-orbit-key'] || '').trim() || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    if (!/^orb_[0-9a-f]{48}$/.test(auth)) return res.status(401).json({ error: 'Missing or malformed key' });
    const owner = await one<{ user_id: number }>('SELECT user_id FROM assistant_keys WHERE key_hash = $1', [sha256(auth)]);
    if (!owner) return res.status(401).json({ error: 'Unknown key' });
    const uid = Number(owner.user_id);

    const raw = Array.isArray(req.body?.sections) ? req.body.sections : [];
    const sections = raw
      .slice(0, 12)
      .map((x: any) => ({ heading: String(x?.heading || '').trim().slice(0, 80), body: String(x?.body || '').trim().slice(0, 8000) }))
      .filter((x: { heading: string; body: string }) => x.heading && x.body);
    if (!sections.length) return res.status(400).json({ error: 'Send at least one section with a heading and a body' });
    const title = String(req.body?.title || 'Morning brief').trim().slice(0, 120) || 'Morning brief';

    const today = await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM assistant_briefs WHERE user_id = $1 AND created_at > now() - interval '1 day'", [uid]);
    if (today!.n >= 30) return res.status(429).json({ error: 'That is enough briefs for one day' });

    await query('INSERT INTO assistant_briefs (user_id, title, sections) VALUES ($1,$2,$3)', [uid, title, JSON.stringify(sections)]);
    await query(
      `DELETE FROM assistant_briefs WHERE user_id = $1 AND id NOT IN
         (SELECT id FROM assistant_briefs WHERE user_id = $1 ORDER BY created_at DESC LIMIT 14)`,
      [uid]
    );
    await query('UPDATE assistant_keys SET last_used_at = now() WHERE user_id = $1', [uid]);
    res.json({ ok: true, sections: sections.length });
  })
);

// ---------------- Sleep and workouts from Health Connect ----------------
// The phone reads what Fitbit (or another app) saved to Health Connect and
// sends it here, already shaped as Orpit entries. Each keeps its Health
// Connect id, so syncing the same week again adds nothing. What someone
// logged by hand for the same night or the same hour wins over an import,
// and an import they deleted stays deleted.

const extOk = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 200;
const at = (ms: number) => new Date(ms).toISOString();

app.post(
  '/api/health/import',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const nights: any[] = Array.isArray(req.body.nights) ? req.body.nights.slice(0, 400) : [];
    const workouts: any[] = Array.isArray(req.body.workouts) ? req.body.workouts.slice(0, 400) : [];
    const out = await importHealth(uid, nights, workouts);
    res.json({ ...(await buildState(uid)), imported: out });
  })
);

/** Save imported nights and workouts (from the phone, or from Fitbit by way of Google), each once. */
async function importHealth(uid: number, nights: any[], workouts: any[]): Promise<{ nights: number; workouts: number; skipped: number }> {
    const ignored = new Set((await query<{ ext_id: string }>('SELECT ext_id FROM health_ignored WHERE user_id = $1', [uid])).map((r) => r.ext_id));
    const cats = new Set((await query<{ id: string }>('SELECT id::text FROM workout_categories WHERE user_id = $1', [uid])).map((r) => r.id));
    const out = { nights: 0, workouts: 0, skipped: 0 };
    const source = (s: unknown) => String(s || 'Health Connect').slice(0, 40);

    for (const n of nights) {
      const ts = Number(n.ts);
      const hours = Number(n.hours);
      const quality = Math.round(Number(n.quality));
      const hour = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : ((Number(v) % 24) + 24) % 24);
      if (!extOk(n.extId) || ignored.has(n.extId) || !Number.isFinite(ts) || !(hours > 0 && hours < 24) || !(quality >= 1 && quality <= 10)) {
        out.skipped++;
        continue;
      }
      // Any other night ending within four hours of this one is the same night.
      const clash = await one(
        `SELECT id FROM nights WHERE user_id = $1 AND ext_id IS DISTINCT FROM $2
           AND ts BETWEEN $3::timestamptz - interval '4 hours' AND $3::timestamptz + interval '4 hours'`,
        [uid, n.extId, at(ts)]
      );
      if (clash) {
        out.skipped++;
        continue;
      }
      const r = await pool.query(
        `INSERT INTO nights (user_id, hours, quality, bed_h, wake_h, ts, source, ext_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (user_id, ext_id) WHERE ext_id IS NOT NULL DO NOTHING`,
        [uid, Math.round(hours * 100) / 100, quality, hour(n.bedH), hour(n.wakeH), at(ts), source(n.source), n.extId]
      );
      out.nights += r.rowCount || 0;
    }

    for (const w of workouts) {
      const ts = Number(w.ts);
      const dur = Math.round(Number(w.dur));
      const name = String(w.name || '').trim().slice(0, 60);
      if (!extOk(w.extId) || ignored.has(w.extId) || !Number.isFinite(ts) || !(dur >= 1 && dur <= 1440) || !name) {
        out.skipped++;
        continue;
      }
      // A workout logged by hand around the same time is the same session.
      const clash = await one(
        `SELECT id FROM workouts WHERE user_id = $1 AND ext_id IS DISTINCT FROM $2
           AND ts BETWEEN $3::timestamptz - interval '45 minutes' AND $3::timestamptz + make_interval(mins => $4 + 45)`,
        [uid, w.extId, at(ts), dur]
      );
      if (clash) {
        out.skipped++;
        continue;
      }
      const kcal = w.kcal == null || !Number.isFinite(Number(w.kcal)) ? null : Math.max(0, Math.min(20000, Math.round(Number(w.kcal))));
      const dist = w.dist ? String(w.dist).slice(0, 20) : null;
      const catId = w.catId != null && cats.has(String(w.catId)) ? String(w.catId) : null;
      const r = await pool.query(
        `INSERT INTO workouts (user_id, category_id, name, dur, dist, kcal, ts, source, ext_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (user_id, ext_id) WHERE ext_id IS NOT NULL DO NOTHING`,
        [uid, catId, name, dur, dist, kcal, at(ts), source(w.source), w.extId]
      );
      out.workouts += r.rowCount || 0;
    }

    return out;
}

// ---------------- To-do lists ----------------
// Lists ("Uni", "Training") and the tasks in them. Adding, ticking, editing
// and deleting a task are idempotent like any log, so they can wait in the
// offline queue and replay safely; setting up lists needs a connection.

const MAX_LISTS = 50;
const MAX_TODOS = 5000;
const idList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter((x) => /^\d+$/.test(x)).slice(0, 2000) : []);
const listBody = (b: any) => ({
  name: String(b.name || '').trim().slice(0, 40),
  color: String(b.color || 'indigo').slice(0, 20),
  icon: String(b.icon || 'check').slice(0, 20),
});
const ownsList = (uid: number, id: unknown) =>
  /^\d+$/.test(String(id)) ? one('SELECT id FROM todo_lists WHERE id = $1 AND user_id = $2', [String(id), uid]) : Promise.resolve(null);

app.post(
  '/api/todo-lists',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const b = listBody(req.body);
    if (!b.name) return res.status(400).json({ error: 'Name the list' });
    const n = await one<{ n: number; m: number }>(
      'SELECT COUNT(*)::int AS n, COALESCE(MAX(sort), -1) + 1 AS m FROM todo_lists WHERE user_id = $1',
      [uid]
    );
    if (n!.n >= MAX_LISTS) return res.status(400).json({ error: 'That’s as many lists as Orpit keeps' });
    await query('INSERT INTO todo_lists (user_id, name, color, icon, sort) VALUES ($1,$2,$3,$4,$5)', [uid, b.name, b.color, b.icon, n!.m]);
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/todo-lists/order',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const order = idList(req.body.ids);
    await tx(async (c) => {
      for (let i = 0; i < order.length; i++) {
        await c.query('UPDATE todo_lists SET sort = $1 WHERE id = $2 AND user_id = $3', [i, order[i], uid]);
      }
    });
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/todo-lists/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const b = listBody(req.body);
    if (!b.name) return res.status(400).json({ error: 'Name the list' });
    await query('UPDATE todo_lists SET name=$1, color=$2, icon=$3 WHERE id=$4 AND user_id=$5', [b.name, b.color, b.icon, req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// Clear a list's finished tasks.
app.delete(
  '/api/todo-lists/:id/done',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM todos WHERE list_id = $1 AND user_id = $2 AND done_at IS NOT NULL', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/todo-lists/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM todo_lists WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

app.post(
  '/api/todos',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const title = String(req.body.title || '').trim().slice(0, 200);
    if (!title) return res.status(400).json({ error: 'Write the task' });
    if (!(await ownsList(uid, req.body.listId))) return res.status(404).json({ error: 'List not found' });
    const due = req.body.due == null || req.body.due === '' ? null : String(req.body.due);
    if (due && !DATE_ONLY.test(due)) return res.status(400).json({ error: 'Pick a date' });
    const note = req.body.note ? String(req.body.note).trim().slice(0, 1000) || null : null;
    const n = await one<{ n: number; m: number }>(
      `SELECT (SELECT COUNT(*)::int FROM todos WHERE user_id = $1) AS n,
              (SELECT COALESCE(MAX(sort), -1) + 1 FROM todos WHERE list_id = $2) AS m`,
      [uid, String(req.body.listId)]
    );
    if (n!.n >= MAX_TODOS) return res.status(400).json({ error: 'Clear some finished tasks first' });
    await query('INSERT INTO todos (user_id, list_id, title, note, due, sort) VALUES ($1,$2,$3,$4,$5,$6)', [
      uid,
      String(req.body.listId),
      title,
      note,
      due,
      n!.m,
    ]);
    res.json(await buildState(uid));
  })
);

// Drag to reorder a list's tasks.
app.patch(
  '/api/todos/order',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const order = idList(req.body.ids);
    await tx(async (c) => {
      for (let i = 0; i < order.length; i++) {
        await c.query('UPDATE todos SET sort = $1 WHERE id = $2 AND user_id = $3', [i, order[i], uid]);
      }
    });
    res.json(await buildState(uid));
  })
);

// Edit a task: only the fields sent change. Moving it to another list puts it
// at the end of that list.
app.patch(
  '/api/todos/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const cur = await one<{ list_id: string }>('SELECT list_id::text FROM todos WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    if (!cur) return res.status(404).json({ error: 'Task not found' });
    const sets: string[] = [];
    const vals: unknown[] = [];
    const set = (col: string, v: unknown) => {
      vals.push(v);
      sets.push(`${col} = $${vals.length}`);
    };
    if ('title' in req.body) {
      const title = String(req.body.title || '').trim().slice(0, 200);
      if (!title) return res.status(400).json({ error: 'Write the task' });
      set('title', title);
    }
    if ('note' in req.body) set('note', req.body.note ? String(req.body.note).trim().slice(0, 1000) || null : null);
    if ('due' in req.body) {
      const due = req.body.due == null || req.body.due === '' ? null : String(req.body.due);
      if (due && !DATE_ONLY.test(due)) return res.status(400).json({ error: 'Pick a date' });
      set('due', due);
    }
    if ('listId' in req.body && String(req.body.listId) !== cur.list_id) {
      if (!(await ownsList(uid, req.body.listId))) return res.status(404).json({ error: 'List not found' });
      set('list_id', String(req.body.listId));
      const m = await one<{ m: number }>('SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM todos WHERE list_id = $1', [String(req.body.listId)]);
      set('sort', m!.m);
    }
    if (sets.length) {
      vals.push(req.params.id, uid);
      await query(`UPDATE todos SET ${sets.join(', ')} WHERE id = $${vals.length - 1} AND user_id = $${vals.length}`, vals);
    }
    res.json(await buildState(uid));
  })
);

// Done or not, said outright rather than flipped, so a replay can't undo it.
app.post(
  '/api/todos/:id/done',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const done = req.body.done !== false;
    const r = await pool.query(
      `UPDATE todos SET done_at = CASE WHEN $1 THEN COALESCE(done_at, now()) ELSE NULL END WHERE id = $2 AND user_id = $3`,
      [done, req.params.id, uid]
    );
    if (!r.rowCount) return res.status(404).json({ error: 'Task not found' });
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/todos/:id',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM todos WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

app.post(
  '/api/counters',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM counters WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO counters (user_id, name, unit, color, icon, step, sort) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [uid, name, String(req.body.unit || 'count'), String(req.body.color || 'indigo'), String(req.body.icon || 'tally'), Number(req.body.step) || 1, max!.m]
    );
    res.json(await buildState(uid));
  })
);

app.patch(
  '/api/counters/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    await query(
      'UPDATE counters SET name=$1, unit=$2, color=$3, icon=$4, step=$5 WHERE id=$6 AND user_id=$7',
      [name, String(req.body.unit || 'count'), String(req.body.color || 'indigo'), String(req.body.icon || 'tally'), Number(req.body.step) || 1, req.params.id, uid]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/counters/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM counters WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// Log an amount against a counter.
app.post(
  '/api/counters/:id/log',
  requireAuth,
  idempotency,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const amt = Number(req.body.amount);
    // Negative amounts are allowed so a user can correct an over-count.
    if (!Number.isFinite(amt) || amt === 0) return res.status(400).json({ error: 'Add an amount' });
    const owned = await one('SELECT id FROM counters WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    if (!owned) return res.status(404).json({ error: 'Counter not found' });
    // Honour the client's timestamp when it sends one: an entry replayed from
    // the offline queue must keep the day it was logged, not the day it synced.
    const ts = req.body.ts != null && Number.isFinite(Number(req.body.ts)) ? new Date(Number(req.body.ts)) : new Date();
    await query('INSERT INTO count_logs (user_id, counter_id, amount, ts) VALUES ($1,$2,$3,$4)', [
      uid,
      req.params.id,
      amt,
      ts,
    ]);
    res.json(await buildState(uid));
  })
);

// ---------------- Reset ----------------

app.post(
  '/api/reset',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await tx(async (c) => {
      // Children cascade from habits/categories/counters; clear leaf tables explicitly too.
      await c.query('DELETE FROM habits WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM workout_categories WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM workouts WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM nights WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM txns WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM sms_ignored WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM milestones WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM todos WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM health_ignored WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM assistant_briefs WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM reflections WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM pages WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM todo_lists WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM habit_checkins WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM count_logs WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM counters WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM recurring WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM budgets WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM goals WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM fcats WHERE user_id = $1', [uid]);
      await c.query('DELETE FROM accounts WHERE user_id = $1', [uid]);
      // The health app still has them; the next sync brings recent days back.
      await c.query('DELETE FROM steps WHERE user_id = $1', [uid]);
      await seedUser(c, uid, clientDay(req));
    });
    res.json(await buildState(uid));
  })
);

// Permanently delete the account and everything in it. Required by the app
// stores, and the honest counterpart to "your data is yours".
app.delete(
  '/api/me',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    // Re-authenticate before an irreversible, total delete: a stolen unlocked
    // phone shouldn't be able to wipe the account in two taps.
    const u = await one<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id = $1', [uid]);
    if (!u) return res.status(404).json({ error: 'Not found' });
    if (u.password_hash) {
      const password = String(req.body?.password || '');
      if (!password) return res.status(400).json({ error: 'Enter your password to confirm' });
      if (!(await bcrypt.compare(password, u.password_hash))) {
        return res.status(401).json({ error: 'That password is incorrect' });
      }
    }
    // Google-only accounts have no password to check; the signed-in session is
    // the only proof available, so the typed confirmation in the UI stands in.

    // Every table references users(id) ON DELETE CASCADE, so one delete is enough.
    await query('DELETE FROM users WHERE id = $1', [uid]);
    res.json({ ok: true });
  })
);

// Change the password from inside the app (without the email round-trip).
app.post(
  '/api/me/password',
  requireAuth,
  rateLimit('change-pw', 10, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const current = String(req.body.current || '');
    const next = String(req.body.next || '');
    if (next.length < MIN_PASSWORD) return res.status(400).json({ error: `New password must be at least ${MIN_PASSWORD} characters` });
    const u = await one<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id = $1', [uid]);
    // Google-only accounts have no password yet — let them set one.
    if (u?.password_hash && !(await bcrypt.compare(current, u.password_hash))) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
    // Every other device is signed out, and this one is handed a sign-in that
    // still works. `ok` is what versions of the app from before that read.
    const row = await one<{ token_version: number }>(
      'UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE id = $2 RETURNING token_version',
      [await bcrypt.hash(next, 10), uid]
    );
    await query('DELETE FROM password_resets WHERE user_id = $1', [uid]);
    res.json({ ok: true, token: signToken(uid, row?.token_version ?? 0) });
  })
);

// Invalidate every other device's token by bumping the account's token version.
app.post(
  '/api/me/signout-others',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const row = await one<{ token_version: number }>(
      'UPDATE users SET token_version = token_version + 1 WHERE id = $1 RETURNING token_version',
      [uid]
    );
    // Hand back a fresh token so THIS device stays signed in.
    res.json({ token: signToken(uid, row?.token_version ?? 0) });
  })
);

// ---------------- Workout templates ----------------

app.post(
  '/api/wtemplates',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Name required' });
    const max = await one<{ m: number }>(
      'SELECT COALESCE(MAX(sort), -1) + 1 AS m FROM workout_templates WHERE user_id = $1',
      [uid]
    );
    await query(
      'INSERT INTO workout_templates (user_id, name, category_id, dur, intensity, sort) VALUES ($1,$2,$3,$4,$5,$6)',
      [uid, name, req.body.catId || null, Number(req.body.dur) || 30, req.body.intensity ? String(req.body.intensity) : null, max!.m]
    );
    res.json(await buildState(uid));
  })
);

app.delete(
  '/api/wtemplates/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    await query('DELETE FROM workout_templates WHERE id = $1 AND user_id = $2', [req.params.id, uid]);
    res.json(await buildState(uid));
  })
);

// ---------------- Import ----------------
// Restore a previously exported JSON file (see backup.ts). Additive: it never
// deletes what's already there, so an import can't destroy live data, and an
// entry that's already here isn't added twice.
app.post(
  '/api/import',
  requireAuth,
  // Receipts come in several requests after the rest (web/src/lib/backupFile.ts).
  rateLimit('import', 60, 60 * 60 * 1000),
  express.json({ limit: '60mb' }),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const d = req.body?.data;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return res.status(400).json({ error: 'That file does not look like an Orpit export' });
    const report = await tx((c) => restoreBackup(c, uid, d));
    res.json({ ...report, state: await buildState(uid) });
  })
);

// ---------------- Client error reports ----------------
// A tiny built-in crash reporter: the app posts unhandled errors here so they
// show up in the feedback inbox instead of vanishing on a tester's phone.
app.post(
  '/api/client-error',
  // Open to anyone, so an app that breaks before sign-in can say so; limited so nobody can fill the database with it.
  rateLimit('client-error', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const message = String(req.body.message || '').slice(0, 500);
    if (!message) return res.json({ ok: true });
    const stack = String(req.body.stack || '').slice(0, 2000);
    const build = String(req.body.build || '').slice(0, 40);
    const platform = String(req.body.platform || '').slice(0, 120);
    // Attach the user when the request happens to carry a valid token.
    let uid: number | null = null;
    try {
      const hdr = req.headers.authorization || '';
      if (hdr.startsWith('Bearer ')) {
        const jwt = (await import('jsonwebtoken')).default;
        const payload = jwt.verify(hdr.slice(7), process.env.JWT_SECRET || 'dev-secret-change-me') as { uid: number };
        uid = payload.uid;
      }
    } catch {
      /* anonymous report */
    }
    await query(
      'INSERT INTO client_errors (user_id, message, stack, build, platform) VALUES ($1,$2,$3,$4,$5)',
      [uid, message, stack, build, platform]
    );
    res.json({ ok: true });
  })
);

// ---------------- Push notifications ----------------

// The browser needs the public key to create a subscription.
app.get('/api/push/key', (_req, res) => res.json({ key: VAPID_PUBLIC }));

app.post(
  '/api/push/subscribe',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    const sub = req.body.sub;
    if (!sub || typeof sub.endpoint !== 'string') return res.status(400).json({ error: 'Bad subscription' });
    await query(
      `INSERT INTO push_subs (endpoint, user_id, sub) VALUES ($1,$2,$3)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, sub = EXCLUDED.sub, last_sent = NULL`,
      [sub.endpoint, uid, JSON.stringify(sub)]
    );
    forgetReminders();
    res.json({ ok: true });
  })
);

// Drop every web-push subscription for this user. The native app calls this
// when it schedules on-device reminders, so the server's push scheduler and the
// local notification can't both fire and double-notify.
app.post(
  '/api/push/unsubscribe-all',
  requireAuth,
  wrap(async (req, res) => {
    await query('DELETE FROM push_subs WHERE user_id = $1', [req.userId!]);
    forgetReminders();
    res.json({ ok: true });
  })
);

// Fire a one-off notification so the user can confirm it works.
app.post(
  '/api/push/test',
  requireAuth,
  wrap(async (req, res) => {
    const uid = req.userId!;
    if (!pushReady) return res.status(400).json({ error: 'Push not configured on the server yet' });
    const subs = await query<{ endpoint: string; sub: string }>(
      'SELECT endpoint, sub FROM push_subs WHERE user_id = $1',
      [uid]
    );
    if (!subs.length) return res.status(400).json({ error: 'No device is subscribed yet' });
    let sent = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(
          JSON.parse(s.sub),
          JSON.stringify({ title: 'Orpit', body: 'Reminders are on 🎉 This is a test.', url: '/' })
        );
        sent++;
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await query('DELETE FROM push_subs WHERE endpoint = $1', [s.endpoint]);
        }
      }
    }
    res.json({ ok: true, sent });
  })
);

// ---------------- Feedback ----------------

app.post(
  '/api/feedback',
  requireAuth,
  rateLimit('feedback', 20, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const kind = ['suggestion', 'bug', 'complaint', 'other'].includes(req.body.kind)
      ? req.body.kind
      : 'suggestion';
    const message = String(req.body.message || '').trim().slice(0, 4000);
    if (!message) return res.status(400).json({ error: 'Write a message first' });
    await query('INSERT INTO feedback (user_id, kind, message) VALUES ($1,$2,$3)', [uid, kind, message]);
    const u = await one<{ email: string; name: string }>('SELECT email, name FROM users WHERE id = $1', [uid]);
    mailFeedback(kind, message, u?.email, u?.name);
    res.json({ ok: true });
  })
);

/** A message for the app's owner, by email too, reusing the password-reset mail setup. Answering it answers the person. */
function mailFeedback(kind: string, message: string, email?: string, name?: string) {
  const to = process.env.MAIL_FROM;
  const key = process.env.BREVO_API_KEY;
  if (!to || !key) return;
  fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: to, name: 'Orpit' },
      to: [{ email: to }],
      replyTo: email ? { email } : undefined,
      subject: `Orpit ${kind} from ${name || 'a user'}`,
      textContent: `From: ${name || 'user'} <${email || 'unknown'}>\nType: ${kind}\n\n${message}`,
    }),
  }).catch(() => {});
}

// ---- Password-protected owner inbox ----
// The password MUST come from the ADMIN_PASSWORD env var. There is deliberately
// no fallback: this repo is public, so a hardcoded default would be no
// protection at all. If it isn't set, the endpoints stay closed.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
if (!ADMIN_PASSWORD) {
  console.warn('[admin] ADMIN_PASSWORD is not set — the feedback/error inbox is disabled.');
}

// ---------------- Bank message formats ----------------
//
// The phone masks the text before sending (web/src/lib/smsParse maskMessage)
// and shows the user exactly what goes. This end refuses anything that still
// has a digit in it, in case an older or altered build didn't mask.
app.post(
  '/api/sms-samples',
  requireAuth,
  rateLimit('sms-sample', 30, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const text = String(req.body.text || '').slice(0, 600);
    const sender = String(req.body.sender || '').trim().slice(0, 40);
    if (!text.trim() || !sender) return res.status(400).json({ error: 'Nothing to send' });
    if (/[0-8\u0660-\u0668\u06F0-\u06F8]/.test(text)) return res.status(400).json({ error: 'Numbers must be masked' });
    await query('INSERT INTO sms_samples (user_id, sender, text, reason) VALUES ($1,$2,$3,$4)', [
      req.userId!,
      sender,
      text,
      String(req.body.reason || '').slice(0, 20),
    ]);
    res.json({ ok: true });
  })
);

app.get(
  '/api/admin/sms-samples',
  requireAuth,
  rateLimit('admin', 20, 15 * 60 * 1000, 'address'),
  wrap(async (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Inbox not configured on the server' });
    if (!adminOk(req)) return res.status(403).json({ error: 'Wrong password' });
    const items = await query(
      `SELECT id::text, sender, text, reason, created_at AS "createdAt" FROM sms_samples ORDER BY created_at DESC LIMIT 200`
    );
    res.json({ items });
  })
);

// ---------------- Usage counts ----------------
//
// Which features get used, as counts per day. The names are fixed here, so
// nothing else can be smuggled in under one.
const USAGE_NAMES = new Set([
  'open',
  'habit_check',
  'workout_add',
  'sleep_add',
  'txn_add',
  'sms_import',
  'review_answer',
  'week_review',
  'bank_on',
  'budget_alert',
  'report_view',
  'partner_open',
  // Sent by Orpit before the morning brief was taken out; kept so their counts still land.
  'brief_open',
  'reflect_add',
  'page_write',
  'recap_share',
]);

app.post(
  '/api/usage',
  requireAuth,
  rateLimit('usage', 60, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const uid = req.userId!;
    const ok = await one<{ share: boolean }>('SELECT share_usage AS share FROM users WHERE id = $1', [uid]);
    if (!ok?.share) return res.json({ ok: true });
    const day = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body.day)) ? String(req.body.day) : null;
    const counts = req.body.counts && typeof req.body.counts === 'object' ? req.body.counts : {};
    if (day) {
      for (const [name, v] of Object.entries(counts)) {
        const n = Math.min(500, Math.max(0, Math.floor(Number(v)) || 0));
        if (!n || !USAGE_NAMES.has(name)) continue;
        await query(
          `INSERT INTO usage_counts (user_id, day, name, n) VALUES ($1,$2,$3,$4)
           ON CONFLICT (user_id, day, name) DO UPDATE SET n = LEAST(usage_counts.n + EXCLUDED.n, 5000)`,
          [uid, day, name, n]
        );
      }
    }
    res.json({ ok: true });
  })
);

function adminOk(req: AuthedRequest): boolean {
  if (!ADMIN_PASSWORD) return false;
  const given = String(req.headers['x-admin-password'] || '');
  // Constant-time compare so the response time can't leak how much of the
  // password is right. Lengths must match first — timingSafeEqual throws
  // otherwise — which is fine, length isn't the secret.
  const a = Buffer.from(given);
  const b = Buffer.from(ADMIN_PASSWORD);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Abuse reports from accountability partners, unhandled first. Same gate as the
// rest of the inbox: a report names two accounts, so it is not readable by an
// ordinary signed-in user.
app.get(
  '/api/admin/partner-reports',
  requireAuth,
  rateLimit('admin', 20, 15 * 60 * 1000, 'address'),
  wrap(async (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Inbox not configured on the server' });
    if (!adminOk(req)) return res.status(403).json({ error: 'Wrong password' });
    res.json({ reports: await listReports() });
  })
);

app.post(
  '/api/admin/partner-reports/:id/handled',
  requireAuth,
  rateLimit('admin', 60, 15 * 60 * 1000, 'address'),
  wrap(async (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Inbox not configured on the server' });
    if (!adminOk(req)) return res.status(403).json({ error: 'Wrong password' });
    await query('UPDATE partner_reports SET handled = TRUE WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  })
);

// Whether people come back, and what they use. Counts only.
//   active: distinct users who opened the app in the last 1, 7 and 30 days;
//   cohorts: for each of the last 8 signup weeks, the share of those users
//     seen again on their day 1, in their week 1 (days 7-13) and around day 30
//     (days 28-34), counted only once that much time has passed;
//   features: over the last 30 days, how many people used each and how often.
app.get(
  '/api/admin/metrics',
  requireAuth,
  rateLimit('admin', 20, 15 * 60 * 1000, 'address'),
  wrap(async (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Inbox not configured on the server' });
    if (!adminOk(req)) return res.status(403).json({ error: 'Wrong password' });
    const active = await one<{ d1: number; d7: number; d30: number; users: number }>(
      `SELECT
         (SELECT count(DISTINCT user_id) FROM usage_counts WHERE name = 'open' AND day >= CURRENT_DATE)::int AS d1,
         (SELECT count(DISTINCT user_id) FROM usage_counts WHERE name = 'open' AND day > CURRENT_DATE - 7)::int AS d7,
         (SELECT count(DISTINCT user_id) FROM usage_counts WHERE name = 'open' AND day > CURRENT_DATE - 30)::int AS d30,
         (SELECT count(*) FROM users)::int AS users`
    );
    const cohorts = await query<{ week: string; users: number; d1: number | null; w1: number | null; d30: number | null }>(
      `WITH c AS (
         SELECT id, created_at::date AS joined, date_trunc('week', created_at)::date AS week
         FROM users WHERE created_at > now() - interval '8 weeks'
       ), seen AS (
         SELECT c.id, c.week, c.joined, u.day FROM c JOIN usage_counts u ON u.user_id = c.id AND u.name = 'open'
       )
       SELECT to_char(c.week, 'YYYY-MM-DD') AS week, count(DISTINCT c.id)::int AS users,
         CASE WHEN max(c.joined) + 1 < CURRENT_DATE THEN
           round(100.0 * count(DISTINCT s1.id) / count(DISTINCT c.id)) END::int AS d1,
         CASE WHEN max(c.joined) + 13 < CURRENT_DATE THEN
           round(100.0 * count(DISTINCT s7.id) / count(DISTINCT c.id)) END::int AS w1,
         CASE WHEN max(c.joined) + 34 < CURRENT_DATE THEN
           round(100.0 * count(DISTINCT s30.id) / count(DISTINCT c.id)) END::int AS d30
       FROM c
       LEFT JOIN seen s1 ON s1.id = c.id AND s1.day = c.joined + 1
       LEFT JOIN seen s7 ON s7.id = c.id AND s7.day BETWEEN c.joined + 7 AND c.joined + 13
       LEFT JOIN seen s30 ON s30.id = c.id AND s30.day BETWEEN c.joined + 28 AND c.joined + 34
       GROUP BY c.week ORDER BY c.week DESC`
    );
    const features = await query<{ name: string; users: number; total: number }>(
      `SELECT name, count(DISTINCT user_id)::int AS users, sum(n)::int AS total
       FROM usage_counts WHERE day > CURRENT_DATE - 30 GROUP BY name ORDER BY users DESC, total DESC`
    );
    // Day by day for the last 30 days, every day present even when nothing
    // happened: people who opened Orpit, how many times it was opened (a
    // launch, or coming back to it after a while), and new accounts.
    const daily = await query<{ day: string; people: number; opens: number; signups: number }>(
      `SELECT to_char(d, 'YYYY-MM-DD') AS day,
         (SELECT count(DISTINCT user_id) FROM usage_counts WHERE name = 'open' AND day = d)::int AS people,
         (SELECT coalesce(sum(n), 0) FROM usage_counts WHERE name = 'open' AND day = d)::int AS opens,
         (SELECT count(*) FROM users WHERE created_at::date = d)::int AS signups
       FROM generate_series(CURRENT_DATE - 29, CURRENT_DATE, interval '1 day') AS g(d)
       ORDER BY d`
    );
    res.json({ active, cohorts, features, daily });
  })
);

// Recent client crash reports, newest first.
app.get(
  '/api/admin/errors',
  requireAuth,
  rateLimit('admin', 20, 15 * 60 * 1000, 'address'),
  wrap(async (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Inbox not configured on the server' });
    if (!adminOk(req)) return res.status(403).json({ error: 'Wrong password' });
    const rows = await query<{
      id: string;
      message: string;
      stack: string | null;
      build: string | null;
      platform: string | null;
      created_at: string;
      email: string | null;
    }>(
      `SELECT e.id, e.message, e.stack, e.build, e.platform, e.created_at, u.email
         FROM client_errors e LEFT JOIN users u ON u.id = e.user_id
        ORDER BY e.created_at DESC
        LIMIT 200`
    );
    res.json({
      items: rows.map((r) => ({
        id: String(r.id),
        message: r.message,
        stack: r.stack || '',
        build: r.build || '',
        platform: r.platform || '',
        createdAt: new Date(r.created_at).getTime(),
        email: r.email || 'anonymous',
      })),
    });
  })
);

app.get(
  '/api/admin/feedback',
  requireAuth,
  rateLimit('admin', 20, 15 * 60 * 1000, 'address'),
  wrap(async (req, res) => {
    if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Inbox not configured on the server' });
    if (!adminOk(req)) return res.status(403).json({ error: 'Wrong password' });
    const rows = await query<{
      id: string;
      kind: string;
      message: string;
      created_at: string;
      name: string;
      email: string;
    }>(
      // From the app, or from the support page, which needs no account.
      `SELECT f.id, f.kind, f.message, f.created_at, COALESCE(u.name, 'Support page') AS name, COALESCE(u.email, f.email, '') AS email
         FROM feedback f LEFT JOIN users u ON u.id = f.user_id
        ORDER BY f.created_at DESC
        LIMIT 500`
    );
    res.json({
      items: rows.map((r) => ({
        id: String(r.id),
        kind: r.kind,
        message: r.message,
        createdAt: new Date(r.created_at).getTime(),
        name: r.name,
        email: r.email,
      })),
    });
  })
);

/**
 * Liveness, and — only when asked — a database check.
 *
 * This endpoint used to run `SELECT 1` on every call so that an uptime pinger
 * would keep the Postgres warm as well as the web service. That was a mistake,
 * and an expensive one: a managed Postgres on a metered plan bills for the time
 * its compute is awake, so a ping every few minutes holds the database open
 * around the clock and burns a monthly allowance in days. It did exactly that
 * here, and the whole app went down with a quota error until the allowance
 * reset.
 *
 * So the default answer touches nothing. A pinger aimed at this URL now keeps
 * the *web service* warm — which is what it was wanted for — and lets the
 * database sleep, which is what the database's own pricing wants. The first
 * request after idle pays a second or two to wake Postgres, and that is a far
 * better trade than paying for 24 hours of compute to avoid it.
 *
 * `?db=1` still does the real check, for diagnosing a stuck deploy by hand.
 * `schema` and any boot error are reported either way: both are already known
 * from the migration loop and cost nothing to read.
 */
app.get('/api/health', async (req, res) => {
  const base = { ok: true, schema: dbReady, ...(dbError ? { error: dbError } : {}) };
  if (req.query.db !== '1') return res.json(base);
  try {
    await pool.query('SELECT 1');
    res.json({ ...base, db: true });
  } catch (e) {
    res.json({
      ...base,
      db: false,
      error: dbError || (e instanceof Error ? e.message : 'database unreachable'),
    });
  }
});

// Digital Asset Links — lets the installed Android app (TWA/APK) verify it owns
// this site, so it opens full-screen with no browser address bar.
app.get('/.well-known/assetlinks.json', (_req, res) => {
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.onrender.orbit_x3z7.twa',
        sha256_cert_fingerprints: [
          'D8:9F:A8:C8:A6:86:AD:8F:B4:4B:41:E9:D6:C4:E0:38:E2:B1:37:99:38:36:F6:ED:41:3F:49:20:8D:40:D8:76',
        ],
      },
    },
  ]);
});

// ---------------- Public legal pages ----------------
app.use(partnerRouter);
// The evening reflection and the notes journal (journal.ts).
app.use(journalRouter);
app.use(backupRouter);
app.use(fitbitRouter({ importHealth, saveSteps, rateLimit }));

// Ahead of the SPA, so /privacy and /delete-account are real documents a Play
// reviewer can read with no account, no sign-in and no JavaScript. Play requires
// both to be reachable that way; the in-app privacy screen sits behind auth and
// does not qualify.
app.use(legalRouter);

const formBody = express.urlencoded({ extended: false, limit: '20kb' });

// ---------------- Support without an account ----------------
// The form on /support (legal.ts), the address both stores ask for. What it
// sends lands in the same inbox as feedback from the app.
app.post(
  '/support/send',
  rateLimit('support', 10, 60 * 60 * 1000),
  formBody,
  wrap(async (req, res) => {
    const lang = pickLang(req);
    const pages = supportPages(lang);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 200);
    const message = String(req.body?.message || '').trim().slice(0, 4000);
    res.set('Cache-Control', 'no-store');
    if (!emailOk(email) || !message) return res.status(400).type('html').send(legalPage(lang, pages.title, pages.incomplete));
    // A field people never see: only a script fills it in. It gets the same answer.
    if (!req.body?.website) {
      await query('INSERT INTO feedback (user_id, email, kind, message) VALUES (NULL,$1,$2,$3)', [email, 'support', message]);
      mailFeedback('support', message, email);
    }
    res.type('html').send(legalPage(lang, pages.title, pages.sent));
  })
);

// ---------------- Deleting an account without the app ----------------
// Play wants a way to delete an account that works for someone who has already
// uninstalled the app. Proving the account is theirs works like a password
// reset: a link sent to its email. The link opens a page with a button rather
// than deleting on arrival, because mail scanners follow links.
const DELETION_TTL = 60 * 60 * 1000;

const sendDeletionEmail = (to: string, link: string, ar: boolean) =>
  sendMail(
    'delete',
    to,
    ar ? 'تأكيد حذف حسابك في Orpit' : 'Confirm deleting your Orpit account',
    mailWrap(
      ar,
      ar
        ? `<p>طلب أحدهم حذف حساب Orpit المرتبط بهذا البريد. إن كنت أنت، اضغط الزر وأكّد. ينتهي الرابط خلال ساعة.</p>
      ${mailButton(link, 'تأكيد حذف الحساب', true)}
      <p style="color:#807a70;font-size:13px">إن لم تطلب ذلك، تجاهل هذه الرسالة وسيبقى حسابك كما هو.</p>`
        : `<p>Someone asked to delete the Orpit account for this address. If it was you, tap the button and confirm. The link expires in 1 hour.</p>
      ${mailButton(link, 'Delete my account')}
      <p style="color:#807a70;font-size:13px">If you didn't ask for this, ignore this email and your account stays as it is.</p>`
    )
  );

/** The user a deletion link belongs to, while it's still valid. */
async function deletionFor(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return one<{ user_id: number; email: string }>(
    `SELECT d.user_id, u.email FROM deletion_requests d JOIN users u ON u.id = d.user_id
     WHERE d.token_hash = $1 AND d.expires_at > now()`,
    [sha256(token)]
  );
}

const deletionTitle = (lang: 'en' | 'ar') => (lang === 'ar' ? 'حذف حسابك' : 'Delete your account');

app.post(
  '/delete-account/request',
  rateLimit('delete-request', 30, 60 * 60 * 1000),
  formBody,
  wrap(async (req, res) => {
    const lang = pickLang(req);
    const email = String(req.body?.email || '').trim().toLowerCase();
    // Five an hour to one inbox; past that the page answers the same and nothing more is sent.
    if (emailOk(email) && !take(`delete-to:${email.slice(0, 200)}`, 5, 60 * 60 * 1000)) {
      const u = await one<{ id: number }>('SELECT id FROM users WHERE email = $1', [email]);
      if (u) {
        const token = randomBytes(32).toString('hex');
        await query('DELETE FROM deletion_requests WHERE user_id = $1', [u.id]);
        await query('INSERT INTO deletion_requests (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [
          sha256(token),
          u.id,
          new Date(Date.now() + DELETION_TTL),
        ]);
        const base = process.env.APP_URL || `https://${req.headers.host}`;
        await sendDeletionEmail(email, `${base}/delete-account/confirm?token=${token}${lang === 'ar' ? '&lang=ar' : ''}`, lang === 'ar');
      }
    }
    // The same answer either way, so the page can't be used to find out who has an account.
    res.type('html').send(legalPage(lang, deletionTitle(lang), deletionPages(lang).sent));
  })
);

app.get(
  '/delete-account/confirm',
  rateLimit('delete-confirm', 30, 60 * 60 * 1000),
  wrap(async (req, res) => {
    const lang = pickLang(req);
    const token = String(req.query.token || '');
    const row = await deletionFor(token);
    res.set('Cache-Control', 'no-store');
    res
      .type('html')
      .send(legalPage(lang, deletionTitle(lang), row ? deletionPages(lang).confirm(row.email, token) : deletionPages(lang).invalid));
  })
);

app.post(
  '/delete-account/confirm',
  rateLimit('delete-confirm', 30, 60 * 60 * 1000),
  formBody,
  wrap(async (req, res) => {
    const lang = pickLang(req);
    const row = await deletionFor(String(req.body?.token || ''));
    if (!row) return res.status(400).type('html').send(legalPage(lang, deletionTitle(lang), deletionPages(lang).invalid));
    // Every table references users(id) ON DELETE CASCADE, the request included.
    await query('DELETE FROM users WHERE id = $1', [row.user_id]);
    console.log('[delete] account deleted from the web');
    res.set('Cache-Control', 'no-store');
    res.type('html').send(legalPage(lang, deletionTitle(lang), deletionPages(lang).done));
  })
);

// ---------------- Serve the built frontends (production) ----------------
// Two apps share this address. Phones get the phone app (web/dist), the same
// one the Android app bundles. Computers get the desktop website (site/dist),
// built for a big screen. Each has a switch to the other, kept in a cookie.
// The website's files live under /d/, so neither app's files hide the other's.
const webDist = join(__dirname, '../../web/dist');
const siteDist = join(__dirname, '../../site/dist');
const hasSite = existsSync(join(siteDist, 'index.html'));
if (hasSite) app.use('/d', express.static(join(siteDist, 'd'), { immutable: true, maxAge: '365d' }));
if (existsSync(webDist)) {
  // index: false, so "/" falls through to the choice below.
  app.use(express.static(webDist, { index: false }));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    // A file that isn't there (an old version's script, say) is a 404, never the page.
    if (isFileRequest(req.path)) return res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('Not found');
    const view = hasSite ? pickView({ cookie: req.headers.cookie, ua: req.headers['user-agent'], chMobile: req.headers['sec-ch-ua-mobile'] as string | undefined }) : 'phone';
    res.setHeader('Vary', 'User-Agent, Sec-CH-UA-Mobile, Cookie');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(join(view === 'desktop' ? siteDist : webDist, 'index.html'));
  });
}

const PORT = Number(process.env.PORT) || 4000;

// Every minute, fire due daily reminders (each at the user's local time).
//
// The schedule is kept in memory, not read from the database every minute: a
// managed Postgres bills for the time it's awake, and a query a minute would
// hold it awake around the clock whenever this server is up. It's read again
// when someone changes their reminder or subscribes a device (forgetReminders),
// and every few hours regardless. A reminder that comes due is checked against
// the database before it's sent, so a stale copy can never send one that was
// turned off or belongs to a deleted account.
type ReminderRow = { reminder_time: string; reminder_tz: string | null; endpoint: string; sub: string; last_sent: string | null };
const REMINDER_SQL = `SELECT u.reminder_time, u.reminder_tz, p.endpoint, p.sub, p.last_sent
       FROM users u JOIN push_subs p ON p.user_id = u.id
       WHERE u.reminders = TRUE AND u.reminder_time IS NOT NULL`;
let reminderCache: { rows: ReminderRow[]; at: number } | null = null;
const REMINDER_REFRESH = 6 * 60 * 60 * 1000;
/** Someone's reminder settings or devices changed: read the schedule again next minute. */
function forgetReminders() {
  reminderCache = null;
}

async function runReminders() {
  if (!pushReady || !dbReady) return;
  try {
    if (!reminderCache || Date.now() - reminderCache.at > REMINDER_REFRESH) {
      reminderCache = { rows: await query<ReminderRow>(REMINDER_SQL), at: Date.now() };
    }
    const rows = reminderCache.rows;
    if (!rows.length) return;
    const now = new Date();
    for (const cached of rows) {
      const tz = cached.reminder_tz || 'UTC';
      let localHM: string;
      let localDay: string;
      try {
        localHM = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
        localDay = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);
      } catch {
        continue; // bad timezone string
      }
      if (localHM !== cached.reminder_time) continue;
      if (cached.last_sent === localDay) continue;
      cached.last_sent = localDay;
      // Due by the copy; the database has the final say.
      const r = await one<ReminderRow>(`${REMINDER_SQL} AND p.endpoint = $1`, [cached.endpoint]);
      if (!r || r.reminder_time !== cached.reminder_time || r.last_sent === localDay) continue;
      const body = REMINDER_MESSAGES[dayOfYear(now) % REMINDER_MESSAGES.length];
      try {
        await webpush.sendNotification(JSON.parse(r.sub), JSON.stringify({ title: 'Orpit', body, url: '/' }));
      } catch (e: any) {
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await query('DELETE FROM push_subs WHERE endpoint = $1', [r.endpoint]);
          continue;
        }
      }
      await query('UPDATE push_subs SET last_sent = $1 WHERE endpoint = $2', [localDay, r.endpoint]);
    }
  } catch (e) {
    console.error('[reminders]', e);
  }
}
function dayOfYear(d: Date): number {
  return Math.floor((d.getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 86400000);
}

/**
 * Turn due recurring entries into real transactions. Runs periodically; catches
 * up if the server was asleep (loops until the next date is in the future).
 */
const DAY_MS = 86400000;
/** How far either side of its due date a bank payment can pay a recurring item. */
const RECURRING_WINDOW = 5 * DAY_MS;

/**
 * A payment already in the ledger that is this occurrence of a recurring item:
 * same direction, an amount within 10%, within five days of the due date, and
 * either the same name (as letters and digits) or the same category. Never one
 * that already paid something else.
 */
async function recurringMatch(r: { id: string; user_id: number; name: string; cat: string; amount: number; income: boolean }, due: Date) {
  const amt = Math.abs(Number(r.amount)) || 0;
  return one<{ id: string }>(
    `SELECT id::text FROM txns
      WHERE user_id = $1 AND to_acc_id IS NULL AND NOT adjust AND recurring_id IS NULL
        AND income = $2 AND abs(amount) BETWEEN $3 * 0.9 AND $3 * 1.1
        AND ts BETWEEN $4 AND $5
        AND (cat = $6
             OR position(regexp_replace(lower($7), '[^[:alnum:]]', '', 'g') in regexp_replace(lower(name), '[^[:alnum:]]', '', 'g')) > 0
             OR position(regexp_replace(lower(name), '[^[:alnum:]]', '', 'g') in regexp_replace(lower($7), '[^[:alnum:]]', '', 'g')) > 0)
      ORDER BY abs(extract(epoch FROM ts - $8::timestamptz)) LIMIT 1`,
    [r.user_id, !!r.income, amt, new Date(due.getTime() - RECURRING_WINDOW), new Date(due.getTime() + RECURRING_WINDOW), r.cat, r.name, due]
  );
}

/**
 * Recurring items are expected payments, not entries of their own.
 *
 * Before bank messages, the schedule was the only way a salary or the rent got
 * into the ledger, so it wrote an entry on the due date. Now the bank's own
 * message usually brings it in, and writing it as well counted it twice. So:
 * when a payment that matches is already there (from the bank or typed in),
 * the occurrence is marked paid by it. When none is, a user whose money is
 * tracked from bank messages gets a few days' grace for the message to
 * arrive; only then, or straight away for cash and untracked accounts, is the
 * entry written from the schedule.
 */
let recurringBusy = false;
async function runRecurring(onlyUser?: number) {
  // Runs hourly, at boot, and after an import; never twice at once, or two
  // runs could both write the same occurrence.
  if (!dbReady || recurringBusy) return;
  recurringBusy = true;
  try {
    const due = await query<{
      id: string;
      user_id: number;
      name: string;
      cat: string;
      acc_id: string | null;
      amount: number;
      freq: string;
      income: boolean;
      next_ts: string;
      due_day: number | null;
      tracked: boolean;
    }>(
      `SELECT r.id::text, r.user_id, r.name, r.cat, r.acc_id::text, r.amount, r.freq, r.income, r.next_ts, r.due_day,
              (EXISTS (SELECT 1 FROM account_links k WHERE k.user_id = r.user_id)
               AND COALESCE((SELECT a.type FROM accounts a WHERE a.id = r.acc_id), 'Bank') <> 'Cash') AS tracked
         FROM recurring r
        WHERE r.next_ts IS NOT NULL AND r.next_ts <= now() AND ($1::bigint IS NULL OR r.user_id = $1)`,
      [onlyUser ?? null]
    );
    for (const r of due) {
      let next = new Date(r.next_ts);
      let guard = 0;
      // One occurrence at a time, oldest first (bounded so a very old date
      // can't spin forever). Stops at the first one still waiting for its
      // bank message, so the schedule never runs ahead of what's settled.
      while (next.getTime() <= Date.now() && guard++ < 60) {
        const paid = await recurringMatch(r, next);
        if (paid) {
          await query('UPDATE txns SET recurring_id = $1 WHERE id = $2', [r.id, paid.id]);
        } else if (r.tracked && Date.now() < next.getTime() + RECURRING_WINDOW) {
          break;
        } else {
          // Amounts are stored positive; sign them by kind, matching POST /api/txns.
          await query(
            `INSERT INTO txns (user_id, name, cat, amount, income, acc_id, note, ts, recurring_id)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              r.user_id,
              r.name,
              r.cat,
              r.income ? Math.abs(r.amount) : -Math.abs(r.amount),
              !!r.income,
              r.acc_id,
              'Recurring',
              next,
              r.id,
            ]
          );
        }
        // From before the day was kept, the date it stands on is the day it's due.
        r.due_day ??= next.getUTCDate();
        next = nextDue(next, r.freq, r.due_day);
      }
      if (next.getTime() !== new Date(r.next_ts).getTime()) {
        await query('UPDATE recurring SET next_ts = $1, due_day = $2 WHERE id = $3', [next, r.due_day, r.id]);
      }
    }
  } catch (e) {
    console.error('[recurring]', e);
  } finally {
    recurringBusy = false;
  }
}

/**
 * Create/upgrade tables (idempotent) — no separate migrate step in the cloud.
 * Retries with backoff instead of exiting: a sleeping or briefly unreachable
 * database is a normal condition on a free tier, not a fatal one.
 */
async function migrate(attempt = 1): Promise<void> {
  try {
    // Longer than any request gets: a change to a big table may take minutes.
    // (The driver reads query_timeout off the query; its types leave it out.)
    await pool.query({ text: SCHEMA_SQL, query_timeout: 600_000 } as { text: string });
    // Ensure every existing account has the permanent "Daily Check-In" habit.
    await pool.query(
      `INSERT INTO habits (user_id, name, color, target, days, locked, sort)
       SELECT u.id, 'Daily Check-In', 'indigo', 'Daily', '1111111', TRUE, -1 FROM users u
       WHERE NOT EXISTS (SELECT 1 FROM habits h WHERE h.user_id = u.id AND h.locked = TRUE)`
    );
    // And the Steps habit, once per account: removing it is a choice that sticks.
    await pool.query(
      `WITH added AS (
         UPDATE users SET steps_habit_added = TRUE WHERE steps_habit_added = FALSE RETURNING id
       )
       INSERT INTO habits (user_id, name, color, target, days, sort, auto, goal)
       SELECT a.id, 'Steps', 'emerald', 'Daily', '1111111', -1, 'steps', $1 FROM added a
       WHERE NOT EXISTS (SELECT 1 FROM habits h WHERE h.user_id = a.id AND h.auto = 'steps')`,
      [STEP_GOAL]
    );
    dbReady = true;
    dbError = null;
    console.log('[boot] schema ready — serving requests');
    // Whatever came due while the server was asleep. Here and not in start():
    // there the database isn't ready yet, and nothing would be written.
    void runRecurring();
  } catch (e) {
    dbError = e instanceof Error ? e.message : String(e);
    const wait = Math.min(30_000, 2_000 * attempt);
    console.error(
      `[boot] schema attempt ${attempt} failed: ${dbError}\n` +
        `[boot] retrying in ${wait / 1000}s. Is DATABASE_URL set and reachable?`
    );
    setTimeout(() => migrate(attempt + 1), wait).unref?.();
  }
}

function start() {
  // Listen first, always. Even with the database down the health endpoint
  // answers, so the problem is visible instead of looking like a hang.
  app.listen(PORT, () => console.log(`Orpit API listening on port ${PORT}`));
  console.log(pushReady ? 'Daily reminders: ON' : 'Daily reminders: OFF (set VAPID_PRIVATE to enable)');
  migrate();
  setInterval(runReminders, 60 * 1000);
  // Prune spent idempotency keys — they only need to outlive a device that has
  // been offline for a while: as long as the phone keeps an entry waiting.
  // Crash reports go after three months, or past the newest 5,000.
  const prune = () => {
    query("DELETE FROM client_ops WHERE created_at < now() - interval '90 days'").catch(() => {});
    query(
      `DELETE FROM client_errors WHERE created_at < now() - interval '90 days'
          OR id <= (SELECT id FROM client_errors ORDER BY id DESC OFFSET 5000 LIMIT 1)`
    ).catch(() => {});
  };
  setInterval(() => dbReady && prune(), 6 * 60 * 60 * 1000);
  // Post due recurring transactions once the database is ready (migrate), then
  // every six hours. Due dates are days, not hours, so this is soon enough, and
  // the database (billed for the time it's awake) is woken four times a day
  // rather than twenty-four. An import of bank messages runs it straight away
  // for that person anyway.
  setInterval(() => runRecurring(), 6 * 60 * 60 * 1000);
}

start();
