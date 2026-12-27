// AUTO-GENERATED from schema.sql — the app runs this on startup to create tables.
export const SCHEMA_SQL = `
-- Orpit schema. Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS users (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT 'Alex Rivera',
  theme         TEXT NOT NULL DEFAULT 'dark',
  reminders     BOOLEAN NOT NULL DEFAULT TRUE,
  haptics       BOOLEAN NOT NULL DEFAULT TRUE,
  onboarded     BOOLEAN NOT NULL DEFAULT FALSE,
  currency      TEXT NOT NULL DEFAULT 'EGP',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarded BOOLEAN NOT NULL DEFAULT FALSE;
-- New accounts start dark; anyone already here keeps what they have.
ALTER TABLE users ALTER COLUMN theme SET DEFAULT 'dark';
ALTER TABLE users ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EGP';
-- Google sign-in users have no password; password reset needs a tokens table.
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
-- Optional profile photo, stored as a small data URL.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT;
-- Per-screen widget order (JSON), so the customized dashboard syncs across devices.
ALTER TABLE users ADD COLUMN IF NOT EXISTS layout TEXT;
-- Daily reminder: local time (HH:MM) + IANA timezone to fire it correctly.
ALTER TABLE users ADD COLUMN IF NOT EXISTS reminder_time TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reminder_tz TEXT;

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Deleting an account from the web, for someone without the app: proven like a
-- password reset, by a link sent to the account's email.
CREATE TABLE IF NOT EXISTS deletion_requests (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS habits (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT 'teal',
  target     TEXT NOT NULL DEFAULT 'Daily',
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- locked = the permanent "Daily Check-In" habit (can't be edited/deleted).
ALTER TABLE habits ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT FALSE;
-- days = 7-char mask, Sun..Sat, '1' = tracked that weekday.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS days TEXT NOT NULL DEFAULT '1111111';

-- One row per habit per day it was completed. Powers streaks + heatmap from real data.
CREATE TABLE IF NOT EXISTS habit_checkins (
  habit_id BIGINT NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      DATE NOT NULL,
  PRIMARY KEY (habit_id, day)
);
CREATE INDEX IF NOT EXISTS habit_checkins_user_day ON habit_checkins(user_id, day);

CREATE TABLE IF NOT EXISTS workout_categories (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT 'coral',
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS workouts (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id BIGINT REFERENCES workout_categories(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  dur         INT NOT NULL DEFAULT 0,
  dist        TEXT,
  kcal        INT,
  intensity   TEXT,
  ts          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workouts_user_ts ON workouts(user_id, ts);

CREATE TABLE IF NOT EXISTS nights (
  id      BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hours   DOUBLE PRECISION NOT NULL,
  quality INT NOT NULL,
  bed_h   DOUBLE PRECISION,
  wake_h  DOUBLE PRECISION,
  ts      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nights_user_ts ON nights(user_id, ts);

CREATE TABLE IF NOT EXISTS txns (
  id      BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name    TEXT NOT NULL,
  cat     TEXT NOT NULL,
  amount  DOUBLE PRECISION NOT NULL,
  income  BOOLEAN NOT NULL DEFAULT FALSE,
  acc_id  BIGINT,
  note    TEXT,
  ts      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS txns_user_ts ON txns(user_id, ts);
ALTER TABLE txns ADD COLUMN IF NOT EXISTS acc_id BIGINT;
ALTER TABLE txns ADD COLUMN IF NOT EXISTS note TEXT;
-- Transfers. A row with to_acc_id set moves money from acc_id to to_acc_id: it
-- changes two balances and is neither income nor spending. Modelled as one row
-- rather than a matched pair, so a half-deleted transfer cannot exist.
ALTER TABLE txns ADD COLUMN IF NOT EXISTS to_acc_id BIGINT;
-- Balance corrections. When the app's figure drifts from the bank's, the gap is
-- recorded as a dated row rather than by rewriting the opening balance: the
-- correction belongs to the day it was noticed, and history stays as it was.
-- It changes net worth (the money is real) but is neither income nor spending.
ALTER TABLE txns ADD COLUMN IF NOT EXISTS adjust BOOLEAN NOT NULL DEFAULT FALSE;
-- Where an entry came from. Set when it was read out of a bank SMS rather than
-- typed, so the app can mark it as unchecked and the user knows which figures
-- came from a machine reading a message.
--
-- \`sms_key\` is a hash of the message, and the unique index on it is what makes
-- importing safe to repeat: re-scanning the inbox, reinstalling the app, or
-- adding a second phone all re-offer the same messages, and every one of them
-- has to land on the row that already exists rather than beside it. Enforcing
-- that here rather than on the device is the point — a device only knows what
-- it has seen itself.
ALTER TABLE txns ADD COLUMN IF NOT EXISTS sms_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS txns_sms_key ON txns(user_id, sms_key) WHERE sms_key IS NOT NULL;

-- Imported payments the user threw away.
--
-- Deleting the transaction is not enough on its own: the message it came from
-- is still sitting in the phone's inbox, so a later re-scan would import it
-- again and the user would have to delete the same thing twice. Remembering the
-- key is what makes "delete" mean deleted.
CREATE TABLE IF NOT EXISTS sms_ignored (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sms_key TEXT NOT NULL,
  PRIMARY KEY (user_id, sms_key)
);

-- ===== v2: accounts, finance categories, budgets, goals, recurring, counters =====

CREATE TABLE IF NOT EXISTS accounts (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL DEFAULT 'Bank',
  color      TEXT NOT NULL DEFAULT 'blue',
  opening    DOUBLE PRECISION NOT NULL DEFAULT 0,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fcats (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  icon       TEXT NOT NULL DEFAULT 'other',
  color      TEXT NOT NULL DEFAULT 'coral',
  kind       TEXT NOT NULL DEFAULT 'expense',
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS budgets (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cat        TEXT NOT NULL,
  limit_amt  DOUBLE PRECISION NOT NULL DEFAULT 0,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS goals (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  target     DOUBLE PRECISION NOT NULL DEFAULT 0,
  current    DOUBLE PRECISION NOT NULL DEFAULT 0,
  color      TEXT NOT NULL DEFAULT 'indigo',
  due_ts     TIMESTAMPTZ,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recurring (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  cat        TEXT NOT NULL,
  acc_id     BIGINT,
  amount     DOUBLE PRECISION NOT NULL DEFAULT 0,
  freq       TEXT NOT NULL DEFAULT 'Monthly',
  next_ts    TIMESTAMPTZ,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS counters (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  unit       TEXT NOT NULL DEFAULT 'count',
  color      TEXT NOT NULL DEFAULT 'indigo',
  icon       TEXT NOT NULL DEFAULT 'tally',
  step       DOUBLE PRECISION NOT NULL DEFAULT 1,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS count_logs (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  counter_id BIGINT NOT NULL REFERENCES counters(id) ON DELETE CASCADE,
  amount     DOUBLE PRECISION NOT NULL DEFAULT 0,
  ts         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS count_logs_user_ts ON count_logs(user_id, ts);

-- Web-push subscriptions (one per installed device). last_sent = the tz-local
-- date (YYYY-MM-DD) we last fired a reminder, so we never double-send in a day.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint   TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sub        TEXT NOT NULL,
  last_sent  TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subs_user ON push_subs(user_id);

CREATE TABLE IF NOT EXISTS feedback (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL DEFAULT 'suggestion',
  message    TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A message from the support page comes from someone who may have no account.
ALTER TABLE feedback ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE feedback ADD COLUMN IF NOT EXISTS email TEXT;

-- Achievement badges the user has claimed (JSON array of ids), so the reveal
-- state follows the account across devices instead of living in localStorage.
ALTER TABLE users ADD COLUMN IF NOT EXISTS claimed_badges TEXT;
-- Whether the user finished the first-run intro. Defaults TRUE so existing
-- accounts aren't shown the tour; signup explicitly sets it FALSE.
ALTER TABLE users ADD COLUMN IF NOT EXISTS intro_done BOOLEAN NOT NULL DEFAULT TRUE;
-- Whether they've had the quick tour that points things out: the phone app's
-- and the website's are different, so each is remembered. Everyone gets each once.
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_phone BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS tour_desk BOOLEAN NOT NULL DEFAULT FALSE;
-- The pages whose own tips they've had ('finances', or 'd:money' on the
-- website), and whether they want tips at all.
ALTER TABLE users ADD COLUMN IF NOT EXISTS tips_seen TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE users ADD COLUMN IF NOT EXISTS tips_on BOOLEAN NOT NULL DEFAULT TRUE;

-- Built-in crash reporting: unhandled client errors, so a tester's crash is
-- visible to the owner instead of disappearing on their phone.
CREATE TABLE IF NOT EXISTS client_errors (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  message    TEXT NOT NULL,
  stack      TEXT,
  build      TEXT,
  platform   TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_errors_created ON client_errors(created_at DESC);

-- ===== v3: retention, insights, personalisation =====

-- Habits: pause (travel/illness) without losing the run, archive instead of
-- destroying history, a personal "why", and an optional per-habit reminder.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS paused BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE habits ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE habits ADD COLUMN IF NOT EXISTS why TEXT;
ALTER TABLE habits ADD COLUMN IF NOT EXISTS reminder_time TEXT;
-- When and where the habit happens ("after my morning coffee, at the desk").
-- Writing that plan down is one of the best-evidenced ways to follow through:
-- Gollwitzer & Sheeran's meta-analysis of 94 tests found d = 0.65.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS cue TEXT;

-- Automatic tracking from bank messages.
-- Which sender (and card) an account's messages come from, so each payment is
-- filed against the account it actually came out of. Several rows can point at
-- one account: a debit card and the account behind it are one pot of money,
-- and merging two accounts keeps both links. card is '' when the message
-- named no card, so the unique index can treat "no card" as a value.
CREATE TABLE IF NOT EXISTS account_links (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  acc_id  BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  sender  TEXT NOT NULL,
  card    TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS account_links_key ON account_links(user_id, lower(sender), card);
-- The last balance a message reported, and when. It keeps the app's balance
-- equal to the bank's however many payments were missed or typed in between.
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS sms_balance DOUBLE PRECISION;
ALTER TABLE accounts ADD COLUMN IF NOT EXISTS sms_balance_ts TIMESTAMPTZ;
-- An imported entry whose category or amount was a best guess, until looked at.
ALTER TABLE txns ADD COLUMN IF NOT EXISTS review BOOLEAN NOT NULL DEFAULT FALSE;
-- Bank message formats the reader couldn't read, sent by users who chose to
-- help, with every digit and name already masked on the phone. Kept so the
-- reader can be taught the format; nothing in them identifies anyone.
CREATE TABLE IF NOT EXISTS sms_samples (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  sender     TEXT NOT NULL,
  text       TEXT NOT NULL,
  reason     TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- How much each feature is used: per user, per day, a name and a count.
-- Never content (no amounts, names, messages or entries), only that the app
-- was opened or a habit was checked. It answers whether people come back and
-- what brings them back. Users can turn it off (users.share_usage).
CREATE TABLE IF NOT EXISTS usage_counts (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day     DATE NOT NULL,
  name    TEXT NOT NULL,
  n       INT NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day, name)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS share_usage BOOLEAN NOT NULL DEFAULT TRUE;
-- A savings goal can follow an account: its progress is that account's
-- balance, so it moves when money does instead of waiting to be typed in.
ALTER TABLE goals ADD COLUMN IF NOT EXISTS acc_id BIGINT;
-- Which recurring item an entry paid: posted by the schedule, or a bank
-- payment matched to it. One payment pays one occurrence, never two.
ALTER TABLE txns ADD COLUMN IF NOT EXISTS recurring_id BIGINT;
-- An imported payment that may be the same one the user typed in by hand.
-- Set by the import, cleared when the user answers in "To review".
ALTER TABLE txns ADD COLUMN IF NOT EXISTS dup_of BIGINT;
-- The other message of what might be a transfer between the user's own
-- accounts, when the import wasn't sure enough to pair them itself.
ALTER TABLE txns ADD COLUMN IF NOT EXISTS pair_key TEXT;
-- Still exactly as the import wrote it. A later, better reading of the same
-- message may replace it; once the user has edited it, it is theirs.
-- Entries imported before the column existed were all written by the old
-- reader, so they start out marked, once, when the column is added.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'txns' AND column_name = 'auto') THEN
    ALTER TABLE txns ADD COLUMN auto BOOLEAN NOT NULL DEFAULT FALSE;
    UPDATE txns SET auto = TRUE WHERE sms_key IS NOT NULL;
  END IF;
END $$;

-- Free-text notes turn entries into a diary ("knee hurt", "kid woke me twice").
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE nights   ADD COLUMN IF NOT EXISTS note TEXT;

-- Recurring entries can be income (salary), not just expenses.
ALTER TABLE recurring ADD COLUMN IF NOT EXISTS income BOOLEAN NOT NULL DEFAULT FALSE;

-- Saved workout presets ("Push day · 45 min · Hard").
CREATE TABLE IF NOT EXISTS workout_templates (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  category_id BIGINT REFERENCES workout_categories(id) ON DELETE CASCADE,
  dur         INT NOT NULL DEFAULT 30,
  intensity   TEXT,
  sort        INT NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Personalisation: accent colour and which trackers the user wants to see.
ALTER TABLE users ADD COLUMN IF NOT EXISTS accent TEXT NOT NULL DEFAULT 'indigo';
-- The look the person picked: Classic, Terminal, Kawaii, Notebook, Calm or Chalkboard.
ALTER TABLE users ADD COLUMN IF NOT EXISTS skin TEXT NOT NULL DEFAULT 'classic';
-- Times of day for habits: the person's sections (JSON list of id, name and
-- start), and whether a habit's time passing stops it being ticked.
ALTER TABLE users ADD COLUMN IF NOT EXISTS day_sections TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS section_lock BOOLEAN NOT NULL DEFAULT FALSE;
-- Which of those sections a habit belongs to; null is All day.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS slot TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS modules TEXT;
-- Bumped to invalidate tokens on other devices ("sign out everywhere else").
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;

-- ===== v3.1: quick wins =====
-- Unused budget can carry into next month.
ALTER TABLE budgets ADD COLUMN IF NOT EXISTS rollover BOOLEAN NOT NULL DEFAULT FALSE;
-- In-app text size multiplier (0.9 / 1 / 1.1 / 1.2).
ALTER TABLE users ADD COLUMN IF NOT EXISTS text_scale REAL NOT NULL DEFAULT 1;
-- New accounts start at the smallest size; anyone already here keeps what they have.
ALTER TABLE users ALTER COLUMN text_scale SET DEFAULT 0.9;
-- Optional "start winding down" nudge before the usual bedtime.
ALTER TABLE users ADD COLUMN IF NOT EXISTS wind_down BOOLEAN NOT NULL DEFAULT FALSE;

-- ===== v3.2: medium features =====
-- Strength logging. Sets live as JSONB on the workout rather than in their own
-- table: they're always read and written together with the workout, and nothing
-- ever queries across them.
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS sets JSONB;

-- Receipt photos, kept out of the workouts/txns rows and out of the state
-- bundle so a few hundred KB of image never rides along with every app open.
CREATE TABLE IF NOT EXISTS txn_photos (
  txn_id     BIGINT PRIMARY KEY REFERENCES txns(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  data       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS txn_photos_user ON txn_photos(user_id);

-- Email verification: a single-use token per request, expiring after a day.
CREATE TABLE IF NOT EXISTS email_verifications (
  token      TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verifications_user ON email_verifications(user_id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;

-- ===== v3.3: offline logging =====
-- Idempotency keys for queued offline mutations. A client that loses the
-- response to a request cannot know whether it applied, so it replays; this
-- table makes the replay a no-op instead of a duplicate entry (or, for a habit
-- toggle, a silent un-toggle). Rows are pruned after a week.
-- Keyed per user: a key is only ever meaningful to the account that minted it,
-- and a global primary key would let one account's id silently swallow
-- another's write.
CREATE TABLE IF NOT EXISTS client_ops (
  op_id      TEXT NOT NULL,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, op_id)
);
CREATE INDEX IF NOT EXISTS client_ops_created ON client_ops(created_at);
-- False while the write it stands for is still running. Rows from before this
-- column were only kept once their write had gone through.
ALTER TABLE client_ops ADD COLUMN IF NOT EXISTS done BOOLEAN NOT NULL DEFAULT TRUE;

-- ===== v3: milestones ("2 months vegan", "since born") =====
-- A date you count forward from, rather than an entry you log. \`since\` is a
-- DATE, not a timestamp: nobody counts a relationship from 14:32, and a bare
-- date has no timezone to shift it across a boundary.
CREATE TABLE IF NOT EXISTS milestones (
  id      BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name    TEXT NOT NULL,
  since   DATE NOT NULL,
  color   TEXT NOT NULL DEFAULT 'indigo',
  icon    TEXT NOT NULL DEFAULT 'star',
  sort    INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS milestones_user ON milestones(user_id);

-- ===== Accountability partners =====
--
-- Two people, matched at random, who can see enough of each other's tracking to
-- keep each other honest. Everything here is built around one rule: **nothing is
-- shared until its owner turns it on, and turning it off takes effect at once.**
-- The share level is per tracker and per direction, so what I show you has
-- nothing to do with what you show me.
--
-- Date of birth rather than an age: an age is right for one year and wrong
-- afterwards, and this gates an adults-only feature, so it has to keep being
-- true. Storing the date means the gate opens by itself on the user's birthday.
ALTER TABLE users ADD COLUMN IF NOT EXISTS dob DATE;
-- Self-declared, and used only so other people's matching preference can be
-- honoured. Never shown as a label on anyone's profile.
ALTER TABLE users ADD COLUMN IF NOT EXISTS gender TEXT;

CREATE TABLE IF NOT EXISTS partner_prefs (
  user_id   BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- Who they would like to be matched with: 'male', 'female' or 'any'.
  want      TEXT NOT NULL DEFAULT 'any',
  -- Non-null means "waiting in the queue, since this moment". Nullable rather
  -- than a boolean so the oldest waiter can be served first.
  queued_at TIMESTAMPTZ
);

-- One row per pair, for its whole life. \`a_id < b_id\` is enforced so that a
-- given pair can only ever be written one way round — without it the same two
-- people could hold two partnerships, one in each direction.
CREATE TABLE IF NOT EXISTS partnerships (
  id         BIGSERIAL PRIMARY KEY,
  a_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ,
  ended_by   BIGINT,
  CHECK (a_id < b_id)
);
-- At most one *live* partnership per pair; ended ones stay for history.
CREATE UNIQUE INDEX IF NOT EXISTS partnerships_live ON partnerships(a_id, b_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS partnerships_a ON partnerships(a_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS partnerships_b ON partnerships(b_id) WHERE ended_at IS NULL;

-- How much of one tracker one person shows their partner.
--   0 off · 1 whether they tracked it · 2 the numbers too · 3 and you may comment
-- Absent row means 0. Nothing is shared by default, ever.
CREATE TABLE IF NOT EXISTS partner_shares (
  pship_id BIGINT NOT NULL REFERENCES partnerships(id) ON DELETE CASCADE,
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module   TEXT NOT NULL,
  level    SMALLINT NOT NULL DEFAULT 0,
  PRIMARY KEY (pship_id, user_id, module)
);

-- One row per person per partnership, for the things that are about the pairing
-- rather than about a tracker.
CREATE TABLE IF NOT EXISTS partner_sides (
  pship_id BIGINT NOT NULL REFERENCES partnerships(id) ON DELETE CASCADE,
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- Chat opens only when BOTH sides have said yes. A one-sided switch would let
  -- one person open a channel into someone who never agreed to one.
  chat_ok  BOOLEAN NOT NULL DEFAULT FALSE,
  -- Watermark for the unread count.
  seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (pship_id, user_id)
);

-- Comments on a tracker and chat messages are the same thing with a different
-- address: a null module means it was sent to the person rather than about a
-- tracker. One table keeps ordering, unread counts and moderation in one place.
CREATE TABLE IF NOT EXISTS partner_notes (
  id         BIGSERIAL PRIMARY KEY,
  pship_id   BIGINT NOT NULL REFERENCES partnerships(id) ON DELETE CASCADE,
  author_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module     TEXT,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS partner_notes_pship ON partner_notes(pship_id, created_at);

-- Two people who must never be matched again. Written whenever a partnership is
-- ended by a person, not only on a report: "find me someone else" has to mean
-- someone else, and a random matcher that can hand back the person you just
-- walked away from is worse than no matcher.
CREATE TABLE IF NOT EXISTS partner_blocks (
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, other_id)
);

CREATE TABLE IF NOT EXISTS partner_reports (
  id          BIGSERIAL PRIMARY KEY,
  pship_id    BIGINT REFERENCES partnerships(id) ON DELETE SET NULL,
  reporter_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  accused_id  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL,
  detail      TEXT,
  -- A copy of what was said, taken at report time. The accused can delete their
  -- account, and the evidence has to outlive that or a report is unreviewable.
  transcript  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  handled     BOOLEAN NOT NULL DEFAULT FALSE
);

-- ===== To-do lists =====
-- Lists for different parts of life ("Uni", "Training"), each holding tasks.
-- A task is done when done_at is set, so "done" and "when" are one fact. \`due\`
-- is a bare DATE like a milestone's: a task is due on a day, not at an instant
-- that a timezone could shift. Deleting a list deletes its tasks.
CREATE TABLE IF NOT EXISTS todo_lists (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  color      TEXT NOT NULL DEFAULT 'indigo',
  icon       TEXT NOT NULL DEFAULT 'check',
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS todo_lists_user ON todo_lists(user_id);
CREATE TABLE IF NOT EXISTS todos (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list_id    BIGINT NOT NULL REFERENCES todo_lists(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  note       TEXT,
  due        DATE,
  done_at    TIMESTAMPTZ,
  sort       INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS todos_user ON todos(user_id);
CREATE INDEX IF NOT EXISTS todos_list ON todos(list_id);

-- ===== Sleep and workouts from Health Connect (Fitbit and others) =====
-- An imported entry keeps where it came from and the record's own id there,
-- so a re-sync never adds it twice. Deleting one leaves its id behind in
-- health_ignored, so the next sync doesn't bring it straight back.
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS ext_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS workouts_ext ON workouts(user_id, ext_id) WHERE ext_id IS NOT NULL;
ALTER TABLE nights ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE nights ADD COLUMN IF NOT EXISTS ext_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS nights_ext ON nights(user_id, ext_id) WHERE ext_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS health_ignored (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ext_id  TEXT NOT NULL,
  PRIMARY KEY (user_id, ext_id)
);

-- ===== A brief written by an assistant (Claude), delivered into Orpit =====
-- A scheduled assistant posts its morning brief here with a key the person
-- made in the app. Only the key's hash is kept, one key per person; the
-- newest fourteen briefs are kept and older ones dropped.
CREATE TABLE IF NOT EXISTS assistant_keys (
  user_id      BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  key_hash     TEXT NOT NULL UNIQUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS assistant_briefs (
  id         BIGSERIAL PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  sections   JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_briefs_user ON assistant_briefs(user_id, created_at DESC);

-- Steps, from the phone's health app (Google Fit, Samsung Health, Fitbit…
-- through Health Connect). The phone sends each day's total; Health Connect
-- has already merged the apps so nothing is counted twice.
CREATE TABLE IF NOT EXISTS steps (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  count      INT NOT NULL,
  source     TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);
-- An earlier Orpit made a steps table with the day's total in a column named
-- "steps" and nothing else, and CREATE TABLE IF NOT EXISTS leaves a table
-- like that as it is. Bring it to today's shape: the total keeps its numbers
-- under its new name, and the newer columns are added.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'steps' AND column_name = 'steps')
     AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'steps' AND column_name = 'count') THEN
    ALTER TABLE steps RENAME COLUMN steps TO count;
  END IF;
END $$;
ALTER TABLE steps ADD COLUMN IF NOT EXISTS source TEXT;
ALTER TABLE steps ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
-- Set once the day has had its chance to tick the Steps habit, so a check-in
-- the person takes back stays taken back on the next sync.
ALTER TABLE steps ADD COLUMN IF NOT EXISTS ticked BOOLEAN NOT NULL DEFAULT FALSE;
-- A habit Orpit ticks itself: auto = 'steps' is done the day the step count
-- reaches goal. Like Daily Check-In it's added for everyone, but it can be
-- removed, and steps_habit_added keeps a removed one from coming back.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS auto TEXT;
ALTER TABLE habits ADD COLUMN IF NOT EXISTS goal INT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS steps_habit_added BOOLEAN NOT NULL DEFAULT FALSE;
-- Sign in with Apple: Apple's stable id for the person (the token's sub).
-- One account per Apple id; NULL for everyone who signs in another way.
ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_apple_id ON users(apple_id) WHERE apple_id IS NOT NULL;
-- One account per Google id too (the token's sub), as for Apple. Made only
-- when no two accounts already share one, so a start never fails on old data;
-- sign-in itself only ever links an account with no Google id or the same one.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM users WHERE google_id IS NOT NULL GROUP BY google_id HAVING count(*) > 1) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS users_google_id ON users(google_id) WHERE google_id IS NOT NULL;
  ELSE
    RAISE NOTICE 'users_google_id not made: some accounts share a google_id';
  END IF;
END $$;

-- ===== Get better tomorrow: a few lines at the end of each day =====
-- One row for each day the person wrote one: a line that sums the day up,
-- a few sentences on what would make tomorrow better, or both. A day with no
-- row is a day skipped, and the monthly recap counts those. day is a bare
-- DATE, the person's own calendar day, like a habit check-in's.
CREATE TABLE IF NOT EXISTS reflections (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  summary    TEXT,
  body       TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);
-- What went well, and how the day felt (1 rough to 5 great): asked since the
-- journal got a page of its own.
ALTER TABLE reflections ADD COLUMN IF NOT EXISTS good TEXT;
ALTER TABLE reflections ADD COLUMN IF NOT EXISTS mood SMALLINT;

-- ===== Notes: a page for every day =====
-- Free writing on paper, in the person's own font and colours, with what they
-- drew on it by hand (highlighter and pencil) kept as vector strokes (JSON).
-- One page per day. The state bundle carries only what the notes list needs
-- (the page's look, its length and its first line); the text in full and the
-- strokes come with GET /api/pages/:day, so a drawing never rides along with
-- every save.
CREATE TABLE IF NOT EXISTS pages (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  body       TEXT NOT NULL DEFAULT '',
  typeface   TEXT NOT NULL DEFAULT 'serif',
  size       TEXT NOT NULL DEFAULT 'md',
  ink        TEXT NOT NULL DEFAULT 'ink',
  paper      TEXT NOT NULL DEFAULT 'white',
  strokes    JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

-- ===== Fitbit, read from Google (server/src/fitbit.ts) =====
-- One link a person: the Google sign-in their Fitbit lives in, as tokens
-- sealed with the server's key. reconnect is set when Google stops honouring
-- the refresh token, so the app can ask for a new sign-in.
CREATE TABLE IF NOT EXISTS fitbit_links (
  user_id        BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  refresh_token  TEXT,
  access_token   TEXT,
  access_expires TIMESTAMPTZ,
  scopes         TEXT NOT NULL DEFAULT '',
  reconnect      BOOLEAN NOT NULL DEFAULT FALSE,
  linked_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sync_at   TIMESTAMPTZ
);

-- ===== Dates that must not drift =====
-- The day of the month a bill falls on. Without it, one due on the 31st moved to
-- the 28th in February and stayed there (or, before that, slid to the 3rd).
-- Null on bills from before: the day they're on now is taken as theirs.
ALTER TABLE recurring ADD COLUMN IF NOT EXISTS due_day SMALLINT;
-- The day a habit was started, on the person's own calendar. created_at is a
-- moment in UTC, which is still yesterday for someone adding one just after
-- midnight in Cairo. Null on habits from before: created_at stands in.
ALTER TABLE habits ADD COLUMN IF NOT EXISTS since DATE;

-- ===== Workouts: routines, own exercises, body log =====
-- A preset with exercises in it is a routine: items is the plan for each
-- exercise (its sets, the rest between them), plan groups the routines of one
-- programme, days is the weekdays it's for ('0100100', Sunday first).
ALTER TABLE workout_templates ADD COLUMN IF NOT EXISTS items JSONB;
ALTER TABLE workout_templates ADD COLUMN IF NOT EXISTS plan TEXT;
ALTER TABLE workout_templates ADD COLUMN IF NOT EXISTS days TEXT;
ALTER TABLE workout_templates ADD COLUMN IF NOT EXISTS note TEXT;
-- The routine a workout was done from. Deleting the routine keeps the workout.
ALTER TABLE workouts ADD COLUMN IF NOT EXISTS routine_id BIGINT REFERENCES workout_templates(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS workouts_routine ON workouts(routine_id) WHERE routine_id IS NOT NULL;
-- Exercises the person added. The id is made on the phone, so one can be added
-- and used in a workout with no signal, and saving it twice is saving it once.
CREATE TABLE IF NOT EXISTS exercises (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  id         TEXT NOT NULL,
  name       TEXT NOT NULL,
  muscle     TEXT NOT NULL,
  also       JSONB NOT NULL DEFAULT '[]',
  equip      TEXT NOT NULL DEFAULT 'other',
  kind       TEXT NOT NULL DEFAULT 'weight',
  note       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, id)
);
-- Body weight and measurements, one row a day: kilograms, per cent and
-- centimetres, whatever units the person reads them in.
CREATE TABLE IF NOT EXISTS body_logs (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  m          JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);
-- How they train: units, weekly goal, rest timer (web/src/lib/gym.ts).
ALTER TABLE users ADD COLUMN IF NOT EXISTS fitness JSONB;

-- ===== Sleep: naps, stages, a goal and the habit it ticks (sleep.ts) =====
-- NULL means nobody said, as on every night from before these: nap goes by
-- the length and the hour, asleep and rated by whether a device logged it.
ALTER TABLE nights ADD COLUMN IF NOT EXISTS nap BOOLEAN;
-- Whether the hours are sleep a device measured, rather than time in bed.
ALTER TABLE nights ADD COLUMN IF NOT EXISTS asleep BOOLEAN;
-- Whether the quality is the person's own word for it, not an estimate.
ALTER TABLE nights ADD COLUMN IF NOT EXISTS rated BOOLEAN;
-- Minutes deep, REM, light and awake, and the order they came in.
ALTER TABLE nights ADD COLUMN IF NOT EXISTS stages JSONB;
-- Whether its times were put right by hand, so a sync leaves them alone.
ALTER TABLE nights ADD COLUMN IF NOT EXISTS edited BOOLEAN;
-- Set once the night has had its chance to tick the Sleep habit.
ALTER TABLE nights ADD COLUMN IF NOT EXISTS ticked BOOLEAN NOT NULL DEFAULT FALSE;
-- Sleep goal, bedtime, wind-down and the morning message (web/src/lib/nights.ts).
ALTER TABLE users ADD COLUMN IF NOT EXISTS sleep JSONB;

-- ===== Friends (friends.ts) =====
-- People who know each other, connected by an invite link, a code or a phone
-- number, and always by both of them saying yes. What friends see is one
-- choice for all of them (friend_prefs.shows) and never includes money.
-- The code in someone's invite link. They can change it, which ends the old one.
ALTER TABLE users ADD COLUMN IF NOT EXISTS friend_code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_friend_code ON users(friend_code) WHERE friend_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS friend_prefs (
  user_id    BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- Whether they've been asked what friends may see. Until then: nothing.
  started    BOOLEAN NOT NULL DEFAULT FALSE,
  shows      TEXT[] NOT NULL DEFAULT '{}',
  -- Whether someone who has their email address or number can find them.
  find_email BOOLEAN NOT NULL DEFAULT FALSE,
  -- The number itself is never kept: a keyed fingerprint to match with, and
  -- its last digits, so they can see which one they gave.
  phone_key  TEXT,
  phone_hint TEXT,
  -- Up to when they've seen cheers and accepted requests.
  seen_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS friend_prefs_phone ON friend_prefs(phone_key) WHERE phone_key IS NOT NULL;

-- One row a pair, from the asking on. a_id < b_id, so a pair is only ever
-- written one way round.
CREATE TABLE IF NOT EXISTS friendships (
  a_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  b_id        BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  asked_by    BIGINT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  -- Said no: kept, so asking again doesn't bring the request back.
  declined_at TIMESTAMPTZ,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);
CREATE INDEX IF NOT EXISTS friendships_b ON friendships(b_id);

-- user_id never wants to hear from other_id again.
CREATE TABLE IF NOT EXISTS friend_blocks (
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, other_id)
);

-- A cheer: one to each friend a day.
CREATE TABLE IF NOT EXISTS friend_cheers (
  from_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (from_id, to_id, day)
);
CREATE INDEX IF NOT EXISTS friend_cheers_to ON friend_cheers(to_id, created_at);

-- A friend asked to be an accountability partner, with what the asker offers
-- to show ({"habits": 3}), which counts only once they say yes.
CREATE TABLE IF NOT EXISTS partner_asks (
  from_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shares     JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (from_id, to_id)
);
CREATE INDEX IF NOT EXISTS partner_asks_to ON partner_asks(to_id);

-- ===== Shared notes (sharedNotes.ts) =====
-- A note its owner lets friends read. It's a copy, not the journal's own page:
-- a line added to that day later stays private until they share it again.
CREATE TABLE IF NOT EXISTS shared_notes (
  id         BIGSERIAL PRIMARY KEY,
  owner_id   BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- The journal page it was copied from, if it was.
  day        DATE,
  title      TEXT,
  body       TEXT NOT NULL DEFAULT '',
  typeface   TEXT NOT NULL DEFAULT 'serif',
  size       TEXT NOT NULL DEFAULT 'md',
  ink        TEXT NOT NULL DEFAULT 'ink',
  paper      TEXT NOT NULL DEFAULT 'white',
  strokes    JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A day's page is shared once, however many people read it.
CREATE UNIQUE INDEX IF NOT EXISTS shared_notes_day ON shared_notes(owner_id, day) WHERE day IS NOT NULL;
CREATE INDEX IF NOT EXISTS shared_notes_owner ON shared_notes(owner_id);

CREATE TABLE IF NOT EXISTS shared_note_people (
  note_id  BIGINT NOT NULL REFERENCES shared_notes(id) ON DELETE CASCADE,
  -- The owner has a row too, for what they've seen of the replies.
  user_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at  TIMESTAMPTZ,
  PRIMARY KEY (note_id, user_id)
);
CREATE INDEX IF NOT EXISTS shared_note_people_user ON shared_note_people(user_id);

CREATE TABLE IF NOT EXISTS shared_note_replies (
  id         BIGSERIAL PRIMARY KEY,
  note_id    BIGINT NOT NULL REFERENCES shared_notes(id) ON DELETE CASCADE,
  author_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shared_note_replies_note ON shared_note_replies(note_id, created_at);
`;
