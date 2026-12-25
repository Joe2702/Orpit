import { readSections } from './sections.js';
import { query, one } from './db.js';
import { NAP_SQL } from './sleepRules.js';

const TS = (col: string) => `(EXTRACT(EPOCH FROM ${col}) * 1000)::float8 AS ts`;

/** A workout's columns, as the apps read it. */
export const WORKOUT_COLS = `id::text, name, category_id::text AS "catId", dur, dist, kcal, intensity, note, sets, source, routine_id::text AS "routineId", ${TS('ts')}`;
/** A routine's. */
const ROUTINE_COLS = `id::text, name, category_id::text AS "catId", dur, intensity, items, plan, days, note`;

// How much raw history the client actually receives.
//
// Every mutation returns the whole bundle, so an unbounded payload meant one
// habit tap re-downloading a user's entire life — fine at fifty entries, a
// megabyte on mobile data after a couple of years. 400 days covers everything
// the UI draws from raw rows (the Year range, the 12-week grid, the 6-month
// net-worth line) with headroom; anything older is folded into the `archive`
// totals below, which is all the remaining features need.
const WINDOW_DAYS = 400;
const CUTOFF = `now() - interval '${WINDOW_DAYS} days'`;

/** Build the full client state bundle for a user. Raw data; the client derives metrics. */
export async function buildState(userId: number) {
  const profileQ = one(
    `SELECT name, email, theme, reminders, haptics, onboarded, currency, avatar, layout,
            reminder_time AS "reminderTime", reminder_tz AS "reminderTz",
            claimed_badges AS "claimedBadgesRaw", intro_done AS "introDone", tour_phone AS "tourPhone", tour_desk AS "tourDesk",
            tips_seen AS "tipsSeen", tips_on AS "tipsOn",
            accent, skin, day_sections AS "sectionsRaw", section_lock AS "sectionLock", modules AS "modulesRaw", text_scale AS "textScale", wind_down AS "windDown", share_usage AS "shareUsage", fitness, sleep,
            email_verified AS "emailVerified",
            (password_hash IS NOT NULL) AS "hasPassword",
            (EXTRACT(EPOCH FROM created_at) * 1000)::float8 AS "createdAt"
     FROM users WHERE id = $1`,
    [userId]
  );

  const habitsQ = query(
    `SELECT id::text, name, color, target, locked, days, paused, archived, why, cue,
            reminder_time AS "reminderTime", auto, goal, slot,
            to_char(COALESCE(since, created_at::date), 'YYYY-MM-DD') AS since
     -- Daily Check-In, then Steps, keep their places (web/src/lib/habitOrder.ts).
     FROM habits WHERE user_id = $1 ORDER BY locked DESC, (auto IS NOT DISTINCT FROM 'steps') DESC, sort, id`,
    [userId]
  );

  const checkinsQ = query(
    `SELECT habit_id::text AS "habitId", to_char(day, 'YYYY-MM-DD') AS day
     FROM habit_checkins WHERE user_id = $1 AND day > (now() - interval '400 days')::date`,
    [userId]
  );

  const wCatsQ = query(
    `SELECT id::text, name, color FROM workout_categories
     WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );

  const workoutsQ = query(
    `SELECT ${WORKOUT_COLS}
     FROM workouts WHERE user_id = $1 AND ts > now() - interval '400 days' ORDER BY ts DESC`,
    [userId]
  );

  const accountsQ = query(
    `SELECT a.id::text, a.name, a.type, a.color, a.opening,
            a.sms_balance AS "smsBalance",
            (EXTRACT(EPOCH FROM a.sms_balance_ts) * 1000)::float8 AS "smsBalanceTs",
            COALESCE((SELECT json_agg(json_build_object('sender', l.sender, 'card', NULLIF(l.card, '')) ORDER BY l.sender, l.card)
                      FROM account_links l WHERE l.acc_id = a.id), '[]'::json) AS "smsLinks"
     FROM accounts a
     WHERE a.user_id = $1 ORDER BY a.sort, a.id`,
    [userId]
  );

  const fcatsQ = query(
    `SELECT id::text, name, icon, color, kind FROM fcats
     WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );

  const budgetsQ = query(
    `SELECT id::text, cat, limit_amt AS "limit", rollover FROM budgets
     WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );

  const goalsQ = query(
    `SELECT id::text, name, target, current, color, acc_id::text AS "accId",
            (EXTRACT(EPOCH FROM due_ts) * 1000)::float8 AS "dueTs"
     FROM goals WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );

  const recurringQ = query(
    `SELECT id::text, name, cat, acc_id::text AS "accId", amount, freq, income,
            (EXTRACT(EPOCH FROM next_ts) * 1000)::float8 AS "nextTs", due_day AS "dueDay"
     FROM recurring WHERE user_id = $1 ORDER BY next_ts, id`,
    [userId]
  );

  const countersQ = query(
    `SELECT id::text, name, unit, color, icon, step FROM counters
     WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );

  const milestonesQ = query(
    // to_char, not the raw DATE: the driver would hand back a JS Date at UTC
    // midnight, which is the previous day for anyone west of Greenwich.
    `SELECT id::text, name, to_char(since, 'YYYY-MM-DD') AS since, color, icon FROM milestones
     WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );

  // To-do lists, every open task, and what was finished in the last 30 days:
  // enough for a list's "Done" section without shipping years of ticked boxes.
  // The newest brief from the person's assistant, if one came in the last 36 hours.
  const assistantQ = one(
    `SELECT title, sections, (EXTRACT(EPOCH FROM created_at) * 1000)::float8 AS ts
     FROM assistant_briefs WHERE user_id = $1 AND created_at > now() - interval '36 hours'
     ORDER BY created_at DESC LIMIT 1`,
    [userId]
  );
  // Steps a day from the phone's health app, for the Steps habit and charts.
  const stepsQ = query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, count, source
     FROM steps WHERE user_id = $1 AND day > (now() - interval '400 days')::date ORDER BY day`,
    [userId]
  );

  // The evening reflection ("Get better tomorrow"), a row for each day one was written.
  const reflectionsQ = query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, summary, body, good, mood, ${TS('updated_at')}
     FROM reflections WHERE user_id = $1 AND day > (now() - interval '400 days')::date ORDER BY day DESC`,
    [userId]
  );
  // Every page of the notes journal, but only what the list of notes needs:
  // its look, how long it is, and its first line. The text in full and the
  // strokes drawn on it come with GET /api/pages/:day. No window: the folders
  // go back to the first year written in.
  const pagesQ = query(
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, typeface, size, ink, paper,
            char_length(body) AS chars,
            CASE WHEN btrim(body) = '' THEN 0 ELSE array_length(regexp_split_to_array(btrim(body), '\\s+'), 1) END AS words,
            left(btrim(body), 90) AS preview,
            jsonb_array_length(strokes) AS marks, ${TS('updated_at')}
     FROM pages WHERE user_id = $1 ORDER BY day DESC`,
    [userId]
  );

  // Fitbit, read from Google (fitbit.ts): whether it's linked, and when it last synced.
  const fitbitQ = one<{ last_sync: number | null; reconnect: boolean }>(
    `SELECT (EXTRACT(EPOCH FROM last_sync_at) * 1000)::float8 AS last_sync, reconnect FROM fitbit_links WHERE user_id = $1`,
    [userId]
  );

  const todoListsQ = query(
    `SELECT id::text, name, color, icon FROM todo_lists WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );
  const todosQ = query(
    `SELECT id::text, list_id::text AS "listId", title, note, to_char(due, 'YYYY-MM-DD') AS due,
            CASE WHEN done_at IS NULL THEN NULL ELSE (EXTRACT(EPOCH FROM done_at) * 1000)::float8 END AS "doneTs",
            sort, ${TS('created_at')}
     FROM todos
     WHERE user_id = $1 AND (done_at IS NULL OR done_at > now() - interval '30 days')
     ORDER BY sort, id`,
    [userId]
  );

  const countLogsQ = query(
    `SELECT id::text, counter_id::text AS "counterId", amount, ${TS('ts')}
     FROM count_logs WHERE user_id = $1 AND ts > now() - interval '400 days' ORDER BY ts DESC`,
    [userId]
  );

  const nightsQ = query(
    // The order a night's stages came in is a page of numbers, and only a
    // night opened to look at draws it: the last month's travel, older ones
    // keep their totals.
    `SELECT id::text, hours, quality, bed_h AS "bedH", wake_h AS "wakeH", note, source, ext_id AS "extId",
            ${NAP_SQL} AS nap, COALESCE(asleep, source IS NOT NULL) AS asleep, COALESCE(rated, source IS NULL) AS rated,
            CASE WHEN ts > now() - interval '30 days' THEN stages ELSE stages - 'segs' END AS stages,
            ${TS('ts')}
     FROM nights WHERE user_id = $1 AND ts > now() - interval '400 days' ORDER BY ts DESC`,
    [userId]
  );

  const txnsQ = query(
    // The receipt image itself stays behind GET /api/txns/:id/photo — the state
    // bundle only carries whether one exists, so it stays small.
    `SELECT t.id::text, t.name, t.cat, t.amount, t.income, t.acc_id::text AS "accId",
            t.to_acc_id::text AS "toAccId", t.adjust, t.note,
            (t.sms_key IS NOT NULL) AS sms, t.sms_key AS "smsKey", t.review, t.auto,
            t.recurring_id::text AS "recurringId", t.dup_of::text AS "dupOf", t.pair_key AS "pairKey",
            (p.txn_id IS NOT NULL) AS photo, ${TS('t.ts')}
     FROM txns t LEFT JOIN txn_photos p ON p.txn_id = t.id
     WHERE t.user_id = $1 AND t.ts > now() - interval '400 days' ORDER BY t.ts DESC`,
    [userId]
  );

  const wTemplatesQ = query(
    `SELECT ${ROUTINE_COLS} FROM workout_templates WHERE user_id = $1 ORDER BY sort, id`,
    [userId]
  );
  // Exercises the person added, and their body weight and measurements. No
  // window on either: a few hundred short rows at most, and the charts of both
  // are of all time.
  const exercisesQ = query('SELECT id, name, muscle, also, equip, kind, note FROM exercises WHERE user_id = $1 ORDER BY lower(name), id', [userId]);
  const bodyQ = query(`SELECT to_char(day, 'YYYY-MM-DD') AS day, m FROM body_logs WHERE user_id = $1 ORDER BY day DESC`, [userId]);

  // Everything older than the window, folded into totals. Badge counts, "days
  // tracked" and account balances must stay exact for a user's whole history,
  // so the numbers survive even though the rows don't travel.
  const archiveRowQ = one<Record<string, any>>(
    `SELECT
       (SELECT count(*) FROM workouts   WHERE user_id = $1 AND ts <= now() - interval '400 days')::int AS workouts,
       (SELECT count(*) FROM nights     WHERE user_id = $1 AND ts <= now() - interval '400 days' AND NOT ${NAP_SQL})::int AS nights,
       (SELECT count(*) FROM txns       WHERE user_id = $1 AND ts <= now() - interval '400 days')::int AS txns,
       (SELECT count(*) FROM count_logs WHERE user_id = $1 AND ts <= now() - interval '400 days')::int AS "countLogs",
       (SELECT count(*) FROM habit_checkins WHERE user_id = $1 AND day <= (now() - interval '400 days')::date)::int AS checkins,
       (SELECT coalesce(sum(amount), 0) FROM txns
         WHERE user_id = $1 AND ts <= now() - interval '400 days' AND to_acc_id IS NULL)::float8 AS "txnSum",
       (SELECT count(DISTINCT d) FROM (
          SELECT date(ts) AS d FROM workouts   WHERE user_id = $1 AND ts <= now() - interval '400 days'
          UNION SELECT date(ts) FROM nights     WHERE user_id = $1 AND ts <= now() - interval '400 days'
          UNION SELECT date(ts) FROM txns       WHERE user_id = $1 AND ts <= now() - interval '400 days'
          UNION SELECT date(ts) FROM count_logs WHERE user_id = $1 AND ts <= now() - interval '400 days'
          UNION SELECT day      FROM habit_checkins WHERE user_id = $1 AND day <= (now() - interval '400 days')::date
       ) x)::int AS "activeDays",
       (SELECT min(t) FROM (
          SELECT min(ts) AS t FROM workouts   WHERE user_id = $1
          UNION SELECT min(ts) FROM nights     WHERE user_id = $1
          UNION SELECT min(ts) FROM txns       WHERE user_id = $1
          UNION SELECT min(ts) FROM count_logs WHERE user_id = $1
       ) y) AS "earliestRaw"`,
    [userId]
  );

  // Pre-window spend per account, so balances and net worth stay correct
  // without shipping years of transactions.
  const accSumRowsQ = query<{ accId: string | null; total: number }>(
    // A transfer moves money out of one account and into another, so it appears
    // on both sides of this union. Summing only acc_id would leave the
    // destination account permanently short once the rows aged out of the
    // window — the balance would look right for 400 days and then quietly drop.
    `SELECT "accId", sum(total)::float8 AS total FROM (
       SELECT acc_id::text AS "accId", sum(amount)::float8 AS total
         FROM txns WHERE user_id = $1 AND ts <= now() - interval '400 days'
         GROUP BY acc_id
       UNION ALL
       SELECT to_acc_id::text AS "accId", sum(abs(amount))::float8 AS total
         FROM txns WHERE user_id = $1 AND ts <= now() - interval '400 days'
           AND to_acc_id IS NOT NULL
         GROUP BY to_acc_id
     ) s GROUP BY "accId"`,
    [userId]
  );

  // Independent queries, so they run side by side rather than one after
  // another: every save waits on this, and eighteen round trips in a row to
  // the database were most of that wait.
  const [
    profile,
    habits,
    checkins,
    wCats,
    workouts,
    accounts,
    fcats,
    budgets,
    goals,
    recurring,
    counters,
    milestones,
    countLogs,
    nights,
    txns,
    wTemplates,
    archiveRow,
    accSumRows,
    todoLists,
    todos,
    assistantBrief,
    steps,
    reflections,
    pages,
    fitbitRow,
    exercises,
    body,
  ] = await Promise.all([
    profileQ,
    habitsQ,
    checkinsQ,
    wCatsQ,
    workoutsQ,
    accountsQ,
    fcatsQ,
    budgetsQ,
    goalsQ,
    recurringQ,
    countersQ,
    milestonesQ,
    countLogsQ,
    nightsQ,
    txnsQ,
    wTemplatesQ,
    archiveRowQ,
    accSumRowsQ,
    todoListsQ,
    todosQ,
    assistantQ,
    stepsQ,
    reflectionsQ,
    pagesQ,
    fitbitQ,
    exercisesQ,
    bodyQ,
  ]);

  // claimed_badges is stored as a JSON string; hand the client a real array.
  if (profile) {
    const p = profile as any;
    let claimed: string[] = [];
    try {
      const parsed = JSON.parse(p.claimedBadgesRaw || '[]');
      if (Array.isArray(parsed)) claimed = parsed.filter((x: unknown) => typeof x === 'string');
    } catch {
      /* corrupt value → treat as none claimed */
    }
    p.claimedBadges = claimed;
    delete p.claimedBadgesRaw;
  }

  const archive = {
    workouts: archiveRow?.workouts ?? 0,
    nights: archiveRow?.nights ?? 0,
    txns: archiveRow?.txns ?? 0,
    countLogs: archiveRow?.countLogs ?? 0,
    checkins: archiveRow?.checkins ?? 0,
    txnSum: archiveRow?.txnSum ?? 0,
    activeDays: archiveRow?.activeDays ?? 0,
    earliestTs: archiveRow?.earliestRaw ? new Date(archiveRow.earliestRaw).getTime() : null,
    accSums: Object.fromEntries(accSumRows.map((r) => [r.accId ?? '', r.total])) as Record<string, number>,
    windowDays: WINDOW_DAYS,
  };

  // modules is a JSON string of the trackers the user chose to see.
  if (profile) {
    const p = profile as any;
    let mods: string[] | null = null;
    try {
      const parsed = JSON.parse(p.modulesRaw || 'null');
      if (Array.isArray(parsed)) mods = parsed.filter((x: unknown) => typeof x === 'string');
    } catch {
      /* corrupt value → show everything */
    }
    p.modules = mods;
    delete p.modulesRaw;
    p.sections = readSections(p.sectionsRaw);
    delete p.sectionsRaw;
  }

  return {
    profile,
    wTemplates,
    exercises,
    body,
    habits,
    checkins,
    wCats,
    workouts,
    nights,
    txns,
    accounts,
    fcats,
    budgets,
    goals,
    recurring,
    counters,
    milestones,
    countLogs,
    todoLists,
    todos,
    assistantBrief: assistantBrief ?? null,
    steps,
    reflections,
    pages,
    // ready: the server has Google's client set up, so Fitbit can be offered at all.
    fitbit: {
      ready: !!(process.env.GOOGLE_HEALTH_CLIENT_ID && process.env.GOOGLE_HEALTH_CLIENT_SECRET),
      linked: !!fitbitRow,
      lastSync: fitbitRow?.last_sync ?? null,
      reconnect: !!fitbitRow?.reconnect,
    },
    archive,
  };
}
