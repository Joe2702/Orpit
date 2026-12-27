import express from 'express';
import type { PoolClient } from 'pg';
import { query, one, tx } from './db.js';
import { requireAuth, type AuthedRequest } from './auth.js';
import { rateLimit } from './limits.js';
import { wrapper } from './wrap.js';
import { cleanPage, dayOk } from './journal.js';
import { FRIEND_OF_ME, idOf } from './people.js';

// Shared notes: the box both people open.
//
// A shared note is a copy its owner made, from a page of their journal or
// written straight in the box. Friends it's shared with can read it and reply
// under it; only the owner can change it, so two people never write over each
// other. Because it's a copy, a line added to that day's page later stays
// private until the owner shares it again.
//
// Who can open one is asked on every request: the owner, or someone on its
// list who is still their friend.

export const sharedNotesRouter = express.Router();

const wrap = wrapper('[shared-notes]');
const HOUR = 60 * 60 * 1000;
const TITLE_MAX = 80;
const REPLY_MAX = 1000;
const MAX_NOTES = 500;
const MAX_PEOPLE = 50;
const MAX_REPLIES = 500;

const me = (req: AuthedRequest): number => Number(req.userId);
const MS = (col: string, as = 'ts') => `(EXTRACT(EPOCH FROM ${col}) * 1000)::float8 AS "${as}"`;
const titleOf = (v: unknown): string | null => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX) || null : null);

/** The notes $1 can open: their own, and a friend's that has them on its list. */
const OPEN = `(n.owner_id = $1 OR (EXISTS (SELECT 1 FROM shared_note_people op WHERE op.note_id = n.id AND op.user_id = $1) AND ${FRIEND_OF_ME('n.owner_id')}))`;
/** What's new in a note since they last had it open: a change by its owner, or anyone else's reply. */
const FRESH = `((n.owner_id <> $1 AND n.updated_at > COALESCE(sp.seen_at, 'epoch'))
  OR EXISTS (SELECT 1 FROM shared_note_replies r WHERE r.note_id = n.id AND r.author_id <> $1 AND r.created_at > COALESCE(sp.seen_at, 'epoch')))`;

const LIST = `
  SELECT n.id::text, (n.owner_id = $1) AS mine, u.id::text AS "ownerId", u.name AS "ownerName", u.avatar AS "ownerAvatar",
         to_char(n.day, 'YYYY-MM-DD') AS day, n.title, left(n.body, 240) AS preview, jsonb_array_length(n.strokes) AS marks,
         n.typeface, n.ink, n.paper, ${MS('n.updated_at')}, ${FRESH} AS fresh,
         (SELECT count(*) FROM shared_note_replies r WHERE r.note_id = n.id)::int AS replies,
         -- Who else reads it is the owner's business.
         CASE WHEN n.owner_id = $1 THEN COALESCE((SELECT json_agg(json_build_object('id', q.id::text, 'name', q.name, 'seen', COALESCE(p.seen_at >= n.updated_at, FALSE)) ORDER BY lower(q.name))
              FROM shared_note_people p JOIN users q ON q.id = p.user_id WHERE p.note_id = n.id AND p.user_id <> $1), '[]'::json) END AS people
  FROM shared_notes n JOIN users u ON u.id = n.owner_id
  LEFT JOIN shared_note_people sp ON sp.note_id = n.id AND sp.user_id = $1
  WHERE ${OPEN}`;

const listFor = (uid: number) => query(`${LIST} ORDER BY GREATEST(n.updated_at, COALESCE((SELECT max(r.created_at) FROM shared_note_replies r WHERE r.note_id = n.id), n.updated_at)) DESC, n.id DESC LIMIT 1000`, [uid]);

/** Put exactly these friends on a note's list. Anyone who isn't a friend is left out. */
async function setPeople(c: PoolClient, note: string, uid: number, raw: unknown): Promise<void> {
  const ids = (Array.isArray(raw) ? raw : []).map(idOf).filter((x): x is number => x != null && x !== uid).slice(0, MAX_PEOPLE);
  await c.query('DELETE FROM shared_note_people WHERE note_id = $1 AND user_id <> $2 AND NOT (user_id = ANY($3::bigint[]))', [note, uid, ids]);
  await c.query(
    `INSERT INTO shared_note_people (note_id, user_id, seen_at)
     SELECT $2::bigint, x.id, NULL::timestamptz FROM unnest($3::bigint[]) x(id) WHERE ${FRIEND_OF_ME('x.id')} ON CONFLICT DO NOTHING`,
    [uid, note, ids]
  );
  await c.query('INSERT INTO shared_note_people (note_id, user_id, seen_at) VALUES ($1,$2,now()) ON CONFLICT DO NOTHING', [note, uid]);
}

sharedNotesRouter.get('/api/shared-notes', requireAuth, wrap(async (req, res) => res.json({ notes: await listFor(me(req)) })));

/** One note whole, with its replies. Opening it is seeing it. */
async function noteFor(uid: number, id: number | null) {
  const n =
    id &&
    (await one(
      `SELECT l.*, n.body, n.size, n.strokes FROM (${LIST}) l JOIN shared_notes n ON n.id = l.id::bigint WHERE n.id = $2`,
      [uid, id]
    ));
  if (!n) return null;
  const replies = await query(
    `SELECT r.id::text, (r.author_id = $1) AS mine, u.name, r.body, ${MS('r.created_at')}
     FROM shared_note_replies r JOIN users u ON u.id = r.author_id WHERE r.note_id = $2 ORDER BY r.created_at, r.id`,
    [uid, id]
  );
  await query('UPDATE shared_note_people SET seen_at = now() WHERE note_id = $2 AND user_id = $1', [uid, id]);
  return { ...n, thread: replies };
}

const GONE = 'That note isn’t shared with you any more';

sharedNotesRouter.get(
  '/api/shared-notes/:id',
  requireAuth,
  wrap(async (req, res) => {
    const n = await noteFor(me(req), idOf(req.params.id));
    if (!n) return res.status(404).json({ error: GONE });
    res.json(n);
  })
);

// Share a note. A journal page is shared once: sharing it again updates the
// copy, which is also what makes a repeated request harmless.
sharedNotesRouter.post(
  '/api/shared-notes',
  requireAuth,
  rateLimit('shared-note', 60, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const b = req.body || {};
    const p = cleanPage(b);
    const title = titleOf(b.title);
    const day = dayOk(b.day) ? b.day : null;
    if (!p.body.trim() && !p.strokes.length) return res.status(400).json({ error: 'Write something first' });
    const many = await one<{ n: number }>('SELECT count(*)::int AS n FROM shared_notes WHERE owner_id = $1', [uid]);
    if ((many?.n ?? 0) >= MAX_NOTES) return res.status(400).json({ error: `You can share up to ${MAX_NOTES} notes` });
    const id = await tx(async (c) => {
      const r = await c.query(
        `INSERT INTO shared_notes (owner_id, day, title, body, typeface, size, ink, paper, strokes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (owner_id, day) WHERE day IS NOT NULL DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body, typeface = EXCLUDED.typeface,
           size = EXCLUDED.size, ink = EXCLUDED.ink, paper = EXCLUDED.paper, strokes = EXCLUDED.strokes, updated_at = now()
         RETURNING id::text`,
        [uid, day, title, p.body, p.typeface, p.size, p.ink, p.paper, JSON.stringify(p.strokes)]
      );
      await setPeople(c, r.rows[0].id, uid, b.people);
      return r.rows[0].id as string;
    });
    res.json({ id, notes: await listFor(uid) });
  })
);

// Change it, or who reads it: whichever the request has.
sharedNotesRouter.put(
  '/api/shared-notes/:id',
  requireAuth,
  rateLimit('shared-note-edit', 600, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const id = idOf(req.params.id);
    const own = id && (await one('SELECT 1 FROM shared_notes WHERE id = $1 AND owner_id = $2', [id, uid]));
    if (!own) return res.status(404).json({ error: GONE });
    const b = req.body || {};
    await tx(async (c) => {
      if ('body' in b || 'strokes' in b) {
        const p = cleanPage(b);
        await c.query(
          `UPDATE shared_notes SET title = $3, body = $4, typeface = $5, size = $6, ink = $7, paper = $8, strokes = $9, updated_at = now()
           WHERE id = $1 AND owner_id = $2 AND (title, body, typeface, size, ink, paper, strokes) IS DISTINCT FROM ($3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::jsonb)`,
          [id, uid, titleOf(b.title), p.body, p.typeface, p.size, p.ink, p.paper, JSON.stringify(p.strokes)]
        );
      }
      if (Array.isArray(b.people)) await setPeople(c, String(id), uid, b.people);
    });
    res.json({ id: String(id), notes: await listFor(uid) });
  })
);

/** The owner stops sharing it, which takes it and its replies away for everyone; anyone else just takes it out of their own box. */
sharedNotesRouter.delete(
  '/api/shared-notes/:id',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const id = idOf(req.params.id);
    if (id) {
      const gone = await query('DELETE FROM shared_notes WHERE id = $1 AND owner_id = $2 RETURNING 1', [id, uid]);
      if (!gone.length) await query('DELETE FROM shared_note_people WHERE note_id = $1 AND user_id = $2', [id, uid]);
    }
    res.json({ notes: await listFor(uid) });
  })
);

// ---- Replies ----

sharedNotesRouter.post(
  '/api/shared-notes/:id/replies',
  requireAuth,
  rateLimit('shared-reply', 120, HOUR),
  wrap(async (req, res) => {
    const uid = me(req);
    const id = idOf(req.params.id);
    const body = String(req.body?.body || '').trim().slice(0, REPLY_MAX);
    if (!body) return res.status(400).json({ error: 'Write something first' });
    const may = id && (await one<{ n: number }>(`SELECT (SELECT count(*) FROM shared_note_replies r WHERE r.note_id = n.id)::int AS n FROM shared_notes n WHERE n.id = $2 AND ${OPEN}`, [uid, id]));
    if (!may) return res.status(404).json({ error: GONE });
    if (may.n >= MAX_REPLIES) return res.status(400).json({ error: 'This note has as many replies as it can hold' });
    await query('INSERT INTO shared_note_replies (note_id, author_id, body) VALUES ($1,$2,$3)', [id, uid, body]);
    res.json(await noteFor(uid, id));
  })
);

/** Take back a reply: whoever wrote it, or the note's owner. */
sharedNotesRouter.delete(
  '/api/shared-notes/:id/replies/:reply',
  requireAuth,
  wrap(async (req, res) => {
    const uid = me(req);
    const id = idOf(req.params.id);
    await query(
      `DELETE FROM shared_note_replies r USING shared_notes n
       WHERE n.id = r.note_id AND r.id = $2 AND n.id = $3 AND (r.author_id = $1 OR n.owner_id = $1)`,
      [uid, idOf(req.params.reply), id]
    );
    const n = await noteFor(uid, id);
    if (!n) return res.status(404).json({ error: GONE });
    res.json(n);
  })
);
