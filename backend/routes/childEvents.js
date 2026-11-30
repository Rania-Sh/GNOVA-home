// The child's voice with Nova, and the garden (spec 3.10):
//   POST /children/:childId/child-events   Maya's answer or action: help, break, stop, yes, dont_want, feelings ... (parent)
//   GET  /children/:childId/child-events   list them, newest first                                          (parent)
//   GET  /children/:childId/achievements   My Progress Garden                                              (parent)
//
// Child Mode runs inside the parent's session on the family tablet, so these use the parent's token (spec 1.2).
// Rules from the spec:
//   * Only the matched word is stored (said_word), never audio. source_type is always 'child'.
//   * help, break and stop are never recorded as failure. dont_want starts the parent's Plan B (the Plan B itself
//     comes with the weekly plan, Parent Mode).
//   * The garden celebrates trying and speaking up. No streaks, scores or rankings. The child can hide it.
//   * Idempotent on client_id (offline sync): the same client_id twice -> 409 with details.existing_id.
//   * Therapists see child events only with the share_child_voice_with_clinician consent. The consent table is
//     not part of Child Mode yet, so for now therapists get 403.
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { ApiError, asyncRoute, authenticate, parse, requireChildAccess, requireRole } from '../http.js';

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // a tablet clock may be a few minutes ahead
// "One flower per kind of moment per day" uses the family's day. Same setting as My Day.
const TIME_ZONE = process.env.APP_TIME_ZONE || 'Asia/Jerusalem';

export const CHILD_EVENT_TYPES = [
  'help', 'break', 'stop', 'done', 'yes', 'not_yet', 'dont_want', 'liked_it', 'okay', 'not_for_me',
  'good', 'tired', 'too_loud', 'need_space',
];

// Which moments grow a flower in the garden (spec Achievement.kind). At most one flower per label per day,
// so the garden stays calm and never turns into a counter. yes / not_yet / okay grow nothing.
export const FLOWER_FOR = Object.freeze({
  help: { kind: 'self_advocacy', label: 'Asked for help' },
  break: { kind: 'self_advocacy', label: 'Asked for a break' },
  stop: { kind: 'self_advocacy', label: 'Said stop' },
  dont_want: { kind: 'self_advocacy', label: 'Said what I want' },
  not_for_me: { kind: 'self_advocacy', label: 'Said what I want' },
  too_loud: { kind: 'self_advocacy', label: 'Said "too loud"' },
  need_space: { kind: 'self_advocacy', label: 'Asked for space' },
  good: { kind: 'self_advocacy', label: 'Told Nova how I feel' },
  tired: { kind: 'self_advocacy', label: 'Told Nova how I feel' },
  liked_it: { kind: 'preferred_activity', label: 'Found something I like' },
  done: { kind: 'participation', label: 'Did a step' },
});

const Uuid = z.string().uuid();
const DateTime = z.string().datetime({ offset: true });

const ChildEventCreate = z
  .object({
    type: z.enum(CHILD_EVENT_TYPES),
    input_method: z.enum(['voice', 'tap']).default('tap'),
    said_word: z.string().trim().min(1).max(100).nullable().optional(), // the matched word only, never audio
    mission_assignment_id: Uuid.nullable().optional(), // missions come with Therapist Mode: not checked yet
    routine_step_id: Uuid.nullable().optional(),
    occurred_at: DateTime.optional(),
    client_id: z.string().min(1).max(100).optional(),
  })
  .strict()
  .refine((v) => !v.occurred_at || new Date(v.occurred_at).getTime() <= Date.now() + MAX_CLOCK_SKEW_MS, {
    path: ['occurred_at'],
    message: 'occurred_at cannot be in the future',
  });

const ListQuery = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().max(200).optional(),
    from: DateTime.optional(),
    to: DateTime.optional(),
  })
  .refine((v) => !v.from || !v.to || new Date(v.from) <= new Date(v.to), { path: ['from'], message: 'from must be before to' });

// ---------- shaping ----------
function toChildEvent(row) {
  return {
    id: row.id,
    child_id: row.child_id,
    type: row.type,
    input_method: row.input_method,
    said_word: row.said_word,
    mission_assignment_id: row.mission_assignment_id,
    routine_step_id: row.routine_step_id,
    source_type: 'child',
    occurred_at: row.occurred_at,
  };
}

function toAchievement(row) {
  return { id: row.id, kind: row.kind, label: row.label, achieved_at: row.achieved_at };
}

// The cursor is the last item's (occurred_at, id), so paging is stable while new events arrive.
function encodeCursor(row) {
  return Buffer.from(JSON.stringify({ t: row.occurred_at.toISOString(), id: row.id })).toString('base64url');
}
function decodeCursor(cursor) {
  try {
    const c = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (DateTime.safeParse(c.t).success && Uuid.safeParse(c.id).success) return c;
  } catch { /* fall through */ }
  throw new ApiError(422, 'validation_error', 'Invalid request', { errors: [{ loc: ['cursor'], message: 'invalid cursor', type: 'custom' }] });
}

async function parentForChild(req) {
  const user = await authenticate(req);
  requireRole(user, 'parent');
  const childId = parse(Uuid, req.params.childId);
  await requireChildAccess(user, childId);
  return { user, childId };
}

// ---------- routes ----------
export function childEventRoutes() {
  const r = Router();

  r.post('/children/:childId/child-events', asyncRoute(async (req, res) => {
    const { user, childId } = await parentForChild(req);
    const body = parse(ChildEventCreate, req.body ?? {});

    if (body.routine_step_id) {
      const { rowCount } = await query(
        'SELECT 1 FROM routine_steps s JOIN routines r ON r.id = s.routine_id WHERE s.id = $1 AND r.child_id = $2',
        [body.routine_step_id, childId],
      );
      if (!rowCount) {
        throw new ApiError(422, 'validation_error', 'Invalid request', {
          errors: [{ loc: ['routine_step_id'], message: "not a step of this child's routines", type: 'custom' }],
        });
      }
    }

    const result = await withTransaction(async (tx) => {
      // one child at a time, so two taps at once cannot grow the same flower twice
      await tx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [childId]);

      const { rows: [event] } = await tx.query(
        `INSERT INTO child_events (child_id, type, input_method, said_word, mission_assignment_id, routine_step_id,
                                   reported_by, occurred_at, client_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()), $9)
         ON CONFLICT (child_id, client_id) WHERE client_id IS NOT NULL DO NOTHING
         RETURNING *`,
        [childId, body.type, body.input_method, body.said_word ?? null, body.mission_assignment_id ?? null,
          body.routine_step_id ?? null, user.id, body.occurred_at ?? null, body.client_id ?? null],
      );
      if (!event) {
        const { rows: [existing] } = await tx.query('SELECT id FROM child_events WHERE child_id = $1 AND client_id = $2', [childId, body.client_id]);
        throw new ApiError(409, 'duplicate_client_id', 'This child event was already received', { existing_id: existing.id });
      }

      // Grow a flower, unless one with the same label already grew that day.
      let flower = null;
      const rule = FLOWER_FOR[event.type];
      if (rule) {
        const { rows } = await tx.query(
          `INSERT INTO achievements (child_id, kind, label, child_event_id, achieved_at)
           SELECT $1, $2, $3, $4, $5
           WHERE NOT EXISTS (
             SELECT 1 FROM achievements
             WHERE child_id = $1 AND label = $3
               AND (achieved_at AT TIME ZONE $6)::date = ($5::timestamptz AT TIME ZONE $6)::date)
           RETURNING *`,
          [childId, rule.kind, rule.label, event.id, event.occurred_at, TIME_ZONE],
        );
        flower = rows[0] ?? null;
      }
      return { event, flower };
    });

    // new_achievement (team addition): the flower that just grew, so Nova can say "a new flower grew".
    res.status(201).json({ ...toChildEvent(result.event), new_achievement: result.flower ? toAchievement(result.flower) : null });
  }));

  r.get('/children/:childId/child-events', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent', 'therapist');
    const childId = parse(Uuid, req.params.childId);
    await requireChildAccess(user, childId);
    if (user.role === 'therapist') {
      // needs the family's share_child_voice_with_clinician consent; the consent table is not built yet
      throw new ApiError(403, 'forbidden', "The family has not shared the child's voice with the therapist");
    }
    const q = parse(ListQuery, req.query);
    const after = q.cursor ? decodeCursor(q.cursor) : null;

    const { rows } = await query(
      `SELECT * FROM child_events
       WHERE child_id = $1
         AND ($2::timestamptz IS NULL OR occurred_at >= $2)
         AND ($3::timestamptz IS NULL OR occurred_at <= $3)
         AND ($4::timestamptz IS NULL OR (occurred_at, id) < ($4::timestamptz, $5::uuid))
       ORDER BY occurred_at DESC, id DESC
       LIMIT $6`,
      [childId, q.from ?? null, q.to ?? null, after?.t ?? null, after?.id ?? null, q.limit + 1],
    );
    const page = rows.slice(0, q.limit);
    res.json({
      items: page.map(toChildEvent),
      next_cursor: rows.length > q.limit ? encodeCursor(page[page.length - 1]) : null,
    });
  }));

  r.get('/children/:childId/achievements', asyncRoute(async (req, res) => {
    const { childId } = await parentForChild(req);
    const { rows: [profile] } = await query('SELECT show_garden FROM accessibility_profiles WHERE child_id = $1', [childId]);
    if (profile && !profile.show_garden) return res.json([]); // the child chose to hide the garden

    // oldest first: the garden grows from left to right
    const { rows } = await query(
      'SELECT id, kind, label, achieved_at FROM achievements WHERE child_id = $1 ORDER BY achieved_at, id', [childId],
    );
    res.json(rows.map(toAchievement));
  }));

  return r;
}
