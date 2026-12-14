// Routines and My Day (spec 3.10):
//   GET    /children/:childId/today      My Day - Now / Next / Later            (parent)
//   GET    /children/:childId/routines   list routines with their steps         (parent, therapist)
//   POST   /children/:childId/routines   create routine                         (parent, therapist)
//   PATCH  /routines/:routineId          rename / reorder / replace steps        (parent, therapist)
//   DELETE /routines/:routineId          delete routine                         (see rules below)
//
// Rules from the spec:
//   * Parents create family routines freely (origin=family). Setting or changing goal_id (a clinical link)
//     needs a therapist (403 for a parent). A therapist's new routine has origin=clinician.
//   * Parents can delete only family routines they created; routines from the therapist only the therapist.
//     Team decision: a therapist can delete only clinician routines (family routines belong to the family).
//   * Nothing is erased: a deleted routine is hidden (deleted_at) and a removed step is kept (removed_at),
//     so runs and step history stay ("original is preserved").
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { ApiError, asyncRoute, authenticate, parse, requireChildAccess, requireRole } from '../http.js';

// ---------- My Day settings ----------
// The family's time zone and weekend days decide "today" and weekday/weekend.
// Set APP_TIME_ZONE / WEEKEND_DAYS in backend/.env to change them.
const TIME_ZONE = process.env.APP_TIME_ZONE || 'Asia/Jerusalem';
const WEEKEND_DAYS = (process.env.WEEKEND_DAYS || 'fri,sat').toLowerCase().split(',').map((d) => d.trim());

// The date (YYYY-MM-DD) and day type for a moment in the family's time zone.
export function localDay(at = new Date(), timeZone = TIME_ZONE, weekendDays = WEEKEND_DAYS) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(at).toLowerCase();
  return { date, dayType: weekendDays.includes(weekday) ? 'weekend' : 'weekday' };
}

// ---------- validation (matches RoutineCreate / RoutineStep in openapi.yaml) ----------
const optionalText = (max) => z.string().max(max).nullable().optional();

const RoutineStepInput = z
  .object({
    id: z.string().uuid().optional(), // PATCH: keep an existing step
    order: z.number().int().min(1),
    label: z.string().trim().min(1).max(80),
    symbol: optionalText(50),
    image_url: optionalText(500),
    audio_url: optionalText(500),
    timer_seconds: z.number().int().min(1).max(3600).nullable().optional(),
  })
  .strict();

const stepsField = z
  .array(RoutineStepInput)
  .min(1)
  .max(20)
  .superRefine((steps, ctx) => {
    const orders = steps.map((s) => s.order);
    if (new Set(orders).size !== orders.length) ctx.addIssue({ code: 'custom', message: 'each step needs a different order' });
    const ids = steps.map((s) => s.id).filter(Boolean);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', message: 'a step id can appear only once' });
  });

const routineFields = {
  name: z.string().trim().min(1).max(80),
  type: z.enum(['morning', 'school_return', 'evening', 'bedtime', 'custom']),
  day_type: z.enum(['weekday', 'weekend', 'school_holiday', 'low_energy']),
  steps: stepsField,
  goal_id: z.string().uuid().nullable(),
};

const RoutineCreate = z
  .object({
    ...routineFields,
    type: routineFields.type.default('custom'),
    day_type: routineFields.day_type.default('weekday'),
    goal_id: routineFields.goal_id.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.steps.some((s) => s.id)) ctx.addIssue({ code: 'custom', path: ['steps'], message: 'new routines cannot reuse step ids' });
  });

const RoutineUpdate = z
  .object(routineFields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'send at least one field to change' });

const Uuid = z.string().uuid();

// ---------- loading and shaping ----------
async function loadSteps(db, routineIds) {
  if (routineIds.length === 0) return new Map();
  const { rows } = await db.query(
    `SELECT id, routine_id, position, label, symbol, image_url, audio_url, timer_seconds
     FROM routine_steps WHERE routine_id = ANY($1::uuid[]) AND removed_at IS NULL ORDER BY routine_id, position`,
    [routineIds],
  );
  const byRoutine = new Map(routineIds.map((id) => [id, []]));
  for (const s of rows) {
    byRoutine.get(s.routine_id).push({
      id: s.id, order: s.position, label: s.label, symbol: s.symbol,
      image_url: s.image_url, audio_url: s.audio_url, timer_seconds: s.timer_seconds,
    });
  }
  return byRoutine;
}

function toRoutine(row, steps) {
  return {
    id: row.id, child_id: row.child_id, name: row.name, type: row.type, day_type: row.day_type,
    origin: row.origin, goal_id: row.goal_id, steps,
  };
}

async function routineWithSteps(db, routineId) {
  const { rows } = await db.query('SELECT * FROM routines WHERE id = $1', [routineId]);
  const steps = await loadSteps(db, [routineId]);
  return toRoutine(rows[0], steps.get(routineId));
}

// A routine the caller may reach: exists, not deleted, and its child is linked to the caller.
// The same 404 for all three cases, so an unlinked user cannot tell which routine ids exist.
async function loadRoutineForUser(user, routineIdParam) {
  const routineId = parse(Uuid, routineIdParam);
  const { rows } = await query('SELECT * FROM routines WHERE id = $1 AND deleted_at IS NULL', [routineId]);
  const routine = rows[0];
  if (!routine) throw new ApiError(404, 'not_found', 'Routine not found');
  try {
    await requireChildAccess(user, routine.child_id);
  } catch {
    throw new ApiError(404, 'not_found', 'Routine not found');
  }
  return routine;
}

// Positions are saved as 1..n in the order sent, whatever numbers the client used.
function sortedSteps(steps) {
  return [...steps].sort((a, b) => a.order - b.order);
}

async function insertSteps(tx, routineId, steps, startAt = 1) {
  let position = startAt;
  for (const s of steps) {
    await tx.query(
      `INSERT INTO routine_steps (routine_id, position, label, symbol, image_url, audio_url, timer_seconds)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [routineId, position++, s.label, s.symbol ?? null, s.image_url ?? null, s.audio_url ?? null, s.timer_seconds ?? null],
    );
  }
}

// PATCH with steps: the list sent replaces the current one. Steps sent with an id are updated and keep
// their id (and history); steps without an id are new; current steps left out are marked removed.
async function replaceSteps(tx, routineId, steps) {
  const { rows: current } = await tx.query('SELECT id FROM routine_steps WHERE routine_id = $1 AND removed_at IS NULL', [routineId]);
  const currentIds = new Set(current.map((r) => r.id));
  const unknown = steps.filter((s) => s.id && !currentIds.has(s.id));
  if (unknown.length) {
    throw new ApiError(422, 'validation_error', 'Invalid request', {
      errors: [{ loc: ['steps'], message: `step id ${unknown[0].id} is not a step of this routine`, type: 'custom' }],
    });
  }
  const keep = new Set(steps.filter((s) => s.id).map((s) => s.id));
  await tx.query(
    'UPDATE routine_steps SET removed_at = now(), position = NULL WHERE routine_id = $1 AND removed_at IS NULL AND NOT (id = ANY($2::uuid[]))',
    [routineId, [...keep]],
  );
  // positions are checked at COMMIT (deferred constraint), so steps can swap places freely here
  let position = 1;
  for (const s of sortedSteps(steps)) {
    if (s.id) {
      await tx.query(
        `UPDATE routine_steps SET position = $2, label = $3, symbol = $4, image_url = $5, audio_url = $6, timer_seconds = $7
         WHERE id = $1`,
        [s.id, position++, s.label, s.symbol ?? null, s.image_url ?? null, s.audio_url ?? null, s.timer_seconds ?? null],
      );
    } else {
      await insertSteps(tx, routineId, [s], position++);
    }
  }
}

// ---------- My Day ----------
// Until the parent's weekly plan exists (Parent Mode), today's items come from one routine:
// the child's routine for today's day type (weekday / weekend), else a weekday routine, else any routine.
// Morning routines come first. low_energy and school_holiday routines are never picked automatically.
async function buildToday(childId) {
  const { date, dayType } = localDay();
  const { rows: [routine] } = await query(
    `SELECT * FROM routines
     WHERE child_id = $1 AND deleted_at IS NULL AND day_type IN ('weekday', 'weekend')
     ORDER BY (day_type = $2) DESC, (day_type = 'weekday') DESC, (type = 'morning') DESC, created_at
     LIMIT 1`,
    [childId, dayType],
  );
  const profile = (await query('SELECT low_stimulation FROM accessibility_profiles WHERE child_id = $1', [childId])).rows[0];
  const view = {
    child_id: childId,
    date,
    routine_id: routine?.id ?? null,
    run_id: null,
    now: null,
    next: null,
    later: null,
    plan_changed_today: false,
    low_stimulation: profile?.low_stimulation ?? false,
  };
  if (!routine) return view;

  // The plan changed today when the routine was edited today (Child Mode shows "What changed?").
  view.plan_changed_today = localDay(routine.updated_at).date === date && routine.updated_at > routine.created_at;

  // Today's latest run of this routine, and the steps already done or skipped in today's runs.
  const { rows: runs } = await query(
    `SELECT id, status FROM routine_runs
     WHERE routine_id = $1 AND (started_at AT TIME ZONE $2)::date = $3::date
     ORDER BY started_at DESC`,
    [routine.id, TIME_ZONE, date],
  );
  const inProgress = runs.find((r) => r.status === 'in_progress');
  view.run_id = inProgress?.id ?? null;
  const { rows: finished } = await query(
    `SELECT DISTINCT step_id FROM step_events WHERE run_id = ANY($1::uuid[]) AND action IN ('done', 'skip')`,
    [runs.map((r) => r.id)],
  );
  const finishedIds = new Set(finished.map((r) => r.step_id));

  const steps = (await loadSteps({ query }, [routine.id])).get(routine.id).filter((s) => !finishedIds.has(s.id));
  const ref = (s) => (s ? { kind: 'routine_step', id: s.id, label: s.label, symbol: s.symbol, image_url: s.image_url, plan_b: null } : null);
  [view.now, view.next, view.later] = [ref(steps[0]), ref(steps[1]), ref(steps[2])];
  return view;
}

// ---------- routes ----------
export function routineRoutes() {
  const r = Router();

  r.get('/children/:childId/today', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent');
    const childId = parse(Uuid, req.params.childId);
    await requireChildAccess(user, childId);
    res.json(await buildToday(childId));
  }));

  r.get('/children/:childId/routines', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent', 'therapist');
    const childId = parse(Uuid, req.params.childId);
    await requireChildAccess(user, childId);
    const { rows } = await query(
      'SELECT * FROM routines WHERE child_id = $1 AND deleted_at IS NULL ORDER BY created_at, id', [childId],
    );
    const steps = await loadSteps({ query }, rows.map((x) => x.id));
    res.json(rows.map((row) => toRoutine(row, steps.get(row.id))));
  }));

  r.post('/children/:childId/routines', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent', 'therapist');
    const childId = parse(Uuid, req.params.childId);
    await requireChildAccess(user, childId);
    const body = parse(RoutineCreate, req.body ?? {});
    if (user.role === 'parent' && body.goal_id) {
      throw new ApiError(403, 'forbidden', 'Only a therapist can link a routine to a goal');
    }
    const routine = await withTransaction(async (tx) => {
      const { rows: [row] } = await tx.query(
        `INSERT INTO routines (child_id, name, type, day_type, origin, goal_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [childId, body.name, body.type, body.day_type, user.role === 'therapist' ? 'clinician' : 'family',
          body.goal_id ?? null, user.id],
      );
      await insertSteps(tx, row.id, sortedSteps(body.steps));
      return routineWithSteps(tx, row.id);
    });
    res.status(201).json(routine);
  }));

  r.patch('/routines/:routineId', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent', 'therapist');
    const current = await loadRoutineForUser(user, req.params.routineId);
    const body = parse(RoutineUpdate, req.body ?? {});
    if (user.role === 'parent' && 'goal_id' in body && body.goal_id !== current.goal_id) {
      throw new ApiError(403, 'forbidden', 'Only a therapist can add or change the goal link');
    }
    const routine = await withTransaction(async (tx) => {
      // always touch the routine, so updated_at shows the plan changed today (also for step-only edits)
      await tx.query(
        `UPDATE routines SET name = $2, type = $3, day_type = $4, goal_id = $5 WHERE id = $1`,
        [current.id, body.name ?? current.name, body.type ?? current.type, body.day_type ?? current.day_type,
          'goal_id' in body ? body.goal_id : current.goal_id],
      );
      if (body.steps) await replaceSteps(tx, current.id, body.steps);
      return routineWithSteps(tx, current.id);
    });
    res.json(routine);
  }));

  r.delete('/routines/:routineId', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent', 'therapist');
    const routine = await loadRoutineForUser(user, req.params.routineId);
    const allowed = user.role === 'parent'
      ? routine.origin === 'family' && routine.created_by === user.id
      : routine.origin === 'clinician';
    if (!allowed) {
      throw new ApiError(403, 'forbidden', user.role === 'parent'
        ? 'Parents can delete only family routines they created'
        : 'Therapists can delete only routines from the therapist (origin=clinician)');
    }
    await query('UPDATE routines SET deleted_at = now() WHERE id = $1', [routine.id]);
    res.status(204).end();
  }));

  return r;
}

