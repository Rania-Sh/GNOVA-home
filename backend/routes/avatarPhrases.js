// Nova's phrase library, for the therapist (spec 3.11):
//   GET  /avatar-phrases                     list phrases (filters: status, trigger, language; paged)
//   POST /avatar-phrases                     write a new phrase: always starts as a draft
//   POST /avatar-phrases/:phraseId/approve   draft -> approved: only now can it reach a child's phrase pack
//   POST /avatar-phrases/:phraseId/retire    draft or approved -> retired: it leaves every phrase pack
//
// Rules:
//   * Therapists only (403 for parents). Nova says only phrases a person approved: there is no other way in.
//   * The library is shared by all children (it is not linked to one child), so there is no child-link check.
//   * Status only moves forward: draft -> approved -> retired (or draft -> retired). Anything else is 409.
//   * Each phrase has at most 5 answer words (expected_words), each with an action and an optional picture.
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ApiError, asyncRoute, authenticate, parse, requireRole } from '../http.js';

const CATEGORIES = ['greeting', 'step_intro', 'effort_recognition', 'help_offer', 'break_support', 'change_notice', 'closing'];
const TRIGGERS = ['routine_start', 'step_start', 'step_done', 'need_help', 'skip', 'break', 'resume_after_break',
  'plan_changed', 'idle_offer_help', 'routine_finished', 'mission_intro', 'mission_stopped', 'plan_b_offer', 'voice_no_match'];
const LANGUAGES = ['en', 'ar', 'he'];

const Uuid = z.string().uuid();

const ExpectedWord = z
  .object({
    word: z.string().trim().min(1).max(40),
    picture: z.string().trim().min(1).max(200).optional(),
    action: z.enum(['yes', 'not_yet', 'dont_want', 'done', 'help', 'break', 'stop', 'custom']),
  })
  .strict();

const AvatarPhraseCreate = z
  .object({
    category: z.enum(CATEGORIES),
    trigger: z.enum(TRIGGERS),
    language: z.enum(LANGUAGES),
    reading_level: z.enum(['pre_reader', 'basic', 'standard']).optional(),
    text: z.string().trim().min(1).max(300),
    expected_words: z.array(ExpectedWord).max(5).default([])
      .refine((ws) => new Set(ws.map((w) => w.word.toLocaleLowerCase())).size === ws.length, { message: 'each answer word only once' }),
    audio_url: z.string().trim().max(500).optional(),
  })
  .strict();

const ListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
  status: z.enum(['draft', 'approved', 'retired']).optional(),
  trigger: z.enum(TRIGGERS).optional(),
  language: z.enum(LANGUAGES).optional(),
});

const COLUMNS = 'id, category, trigger, language, reading_level, text, expected_words, audio_url, status, version, approved_by, approved_at';

// the cursor is the last item's (created_at, id): newest first, stable while new phrases are added
function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ t: row.created_at.toISOString(), id: row.id })).toString('base64url');
}
function decodeCursor(cursor) {
  try {
    const c = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (z.string().datetime({ offset: true }).safeParse(c.t).success && Uuid.safeParse(c.id).success) return c;
  } catch { /* fall through */ }
  throw new ApiError(422, 'validation_error', 'Invalid request', { errors: [{ loc: ['cursor'], message: 'invalid cursor', type: 'custom' }] });
}

function toPhrase(row) {
  const { created_at: _created, ...phrase } = row;
  return phrase;
}

async function therapist(req) {
  const user = await authenticate(req);
  requireRole(user, 'therapist');
  return user;
}

// Move a phrase from one of `from` to `to`, in one statement (two therapists at once cannot both succeed).
async function changeStatus(req, from, to, setSql) {
  const user = await therapist(req);
  const id = parse(Uuid, req.params.phraseId);
  const params = [id, from, to];
  if (setSql.includes('$4')) params.push(user.id); // only when the change records who made it
  const { rows: [row] } = await query(
    `UPDATE avatar_phrases SET status = $3, ${setSql} WHERE id = $1 AND status = ANY($2::text[]) RETURNING ${COLUMNS}`,
    params,
  );
  if (row) return row;
  const { rows: [current] } = await query('SELECT status FROM avatar_phrases WHERE id = $1', [id]);
  if (!current) throw new ApiError(404, 'not_found', 'Phrase not found');
  throw new ApiError(409, 'invalid_status', `A ${current.status} phrase cannot become ${to}`, { status: current.status });
}

export function avatarPhraseRoutes() {
  const r = Router();

  r.get('/avatar-phrases', asyncRoute(async (req, res) => {
    await therapist(req);
    const q = parse(ListQuery, req.query);
    const after = q.cursor ? decodeCursor(q.cursor) : null;
    const { rows } = await query(
      `SELECT ${COLUMNS}, created_at FROM avatar_phrases
       WHERE ($1::text IS NULL OR status = $1)
         AND ($2::text IS NULL OR trigger = $2)
         AND ($3::text IS NULL OR language = $3)
         AND ($4::timestamptz IS NULL OR (created_at, id) < ($4::timestamptz, $5::uuid))
       ORDER BY created_at DESC, id DESC
       LIMIT $6`,
      [q.status ?? null, q.trigger ?? null, q.language ?? null, after?.t ?? null, after?.id ?? null, q.limit + 1],
    );
    const page = rows.slice(0, q.limit);
    res.json({ items: page.map(toPhrase), next_cursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]) : null });
  }));

  r.post('/avatar-phrases', asyncRoute(async (req, res) => {
    const user = await therapist(req);
    const body = parse(AvatarPhraseCreate, req.body ?? {});
    const { rows: [row] } = await query(
      `INSERT INTO avatar_phrases (category, trigger, language, reading_level, text, expected_words, audio_url, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft', $8) RETURNING ${COLUMNS}`,
      [body.category, body.trigger, body.language, body.reading_level ?? null, body.text,
        JSON.stringify(body.expected_words), body.audio_url ?? null, user.id],
    );
    res.status(201).json(row);
  }));

  r.post('/avatar-phrases/:phraseId/approve', asyncRoute(async (req, res) => {
    res.json(await changeStatus(req, ['draft'], 'approved', 'approved_by = $4, approved_at = now()'));
  }));

  r.post('/avatar-phrases/:phraseId/retire', asyncRoute(async (req, res) => {
    res.json(await changeStatus(req, ['draft', 'approved'], 'retired', 'retired_at = now()'));
  }));

  return r;
}
