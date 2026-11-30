// Routine player (spec 3.10):
//   POST /routines/:routineId/runs                       start a run of a routine           (parent)
//   POST /routine-runs/:runId/steps/:stepId/events       step action: done / need_help / skip (parent)
//
// Child Mode runs inside the parent's session on the family tablet, so both are parent-only (spec 1.2).
// Rules:
//   * need_help and skip are never recorded as failure: they are just actions.
//   * Starting a run stops the routine's other run in progress, so there is one current run per routine.
//   * When every step of the routine has a done or skip in the run, the run is finished automatically.
//   * Step events are idempotent on client_id (offline sync): the same client_id twice -> 409 with existing_id.
//   * An event that arrives late (offline) for a finished or stopped run, or for a step removed meanwhile,
//     is still saved: what the child did is never thrown away.
import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { ApiError, asyncRoute, authenticate, parse, requireChildAccess, requireRole } from '../http.js';

const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // a tablet clock may be a few minutes ahead

const Uuid = z.string().uuid();

const RoutineRunCreate = z
  .object({ mode: z.enum(['child_autonomy', 'family_co_play']) })
  .strict();

const StepEventCreate = z
  .object({
    action: z.enum(['done', 'need_help', 'skip']),
    occurred_at: z.string().datetime({ offset: true }).optional(),
    client_id: z.string().min(1).max(100).optional(),
  })
  .strict()
  .refine((v) => !v.occurred_at || new Date(v.occurred_at).getTime() <= Date.now() + MAX_CLOCK_SKEW_MS, {
    path: ['occurred_at'],
    message: 'occurred_at cannot be in the future',
  });

function toRun(row) {
  return { id: row.id, routine_id: row.routine_id, mode: row.mode, started_at: row.started_at, status: row.status };
}

// Same 404 whether the thing does not exist or belongs to a child the caller is not linked to.
async function assertLinked(user, childId, what) {
  try {
    await requireChildAccess(user, childId);
  } catch {
    throw new ApiError(404, 'not_found', `${what} not found`);
  }
}

export function runRoutes() {
  const r = Router();

  r.post('/routines/:routineId/runs', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent');
    const routineId = parse(Uuid, req.params.routineId);
    const { rows: [routine] } = await query('SELECT id, child_id FROM routines WHERE id = $1 AND deleted_at IS NULL', [routineId]);
    if (!routine) throw new ApiError(404, 'not_found', 'Routine not found');
    await assertLinked(user, routine.child_id, 'Routine');
    const body = parse(RoutineRunCreate, req.body ?? {});

    const run = await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE routine_runs SET status = 'stopped', ended_at = now() WHERE routine_id = $1 AND status = 'in_progress'`,
        [routine.id],
      );
      const { rows: [row] } = await tx.query(
        `INSERT INTO routine_runs (routine_id, child_id, mode, started_by) VALUES ($1, $2, $3, $4) RETURNING *`,
        [routine.id, routine.child_id, body.mode, user.id],
      );
      return row;
    });
    res.status(201).json(toRun(run));
  }));

  r.post('/routine-runs/:runId/steps/:stepId/events', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent');
    const runId = parse(Uuid, req.params.runId);
    const stepId = parse(Uuid, req.params.stepId);

    const { rows: [run] } = await query('SELECT id, routine_id, child_id, status FROM routine_runs WHERE id = $1', [runId]);
    if (!run) throw new ApiError(404, 'not_found', 'Run not found');
    await assertLinked(user, run.child_id, 'Run');
    // the step must belong to the run's routine (a step removed since the run started still counts)
    const { rowCount: stepOk } = await query('SELECT 1 FROM routine_steps WHERE id = $1 AND routine_id = $2', [stepId, run.routine_id]);
    if (!stepOk) throw new ApiError(404, 'not_found', 'Step not found in this run\'s routine');

    const body = parse(StepEventCreate, req.body ?? {});

    await withTransaction(async (tx) => {
      const { rows: [saved] } = await tx.query(
        `INSERT INTO step_events (run_id, step_id, action, occurred_at, client_id)
         VALUES ($1, $2, $3, coalesce($4::timestamptz, now()), $5)
         ON CONFLICT (run_id, client_id) WHERE client_id IS NOT NULL DO NOTHING
         RETURNING id`,
        [run.id, stepId, body.action, body.occurred_at ?? null, body.client_id ?? null],
      );
      if (!saved) {
        const { rows: [existing] } = await tx.query('SELECT id FROM step_events WHERE run_id = $1 AND client_id = $2', [run.id, body.client_id]);
        throw new ApiError(409, 'duplicate_client_id', 'This step event was already received', { existing_id: existing.id });
      }

      // Finish the run when every current step of the routine has a done or skip in it.
      if (run.status === 'in_progress' && body.action !== 'need_help') {
        await tx.query(
          `UPDATE routine_runs SET status = 'finished', ended_at = now()
           WHERE id = $1 AND status = 'in_progress'
             AND NOT EXISTS (
               SELECT 1 FROM routine_steps s
               WHERE s.routine_id = $2 AND s.removed_at IS NULL
                 AND NOT EXISTS (SELECT 1 FROM step_events e WHERE e.run_id = $1 AND e.step_id = s.id AND e.action IN ('done', 'skip')))`,
          [run.id, run.routine_id],
        );
      }
    });
    res.status(204).end();
  }));

  return r;
}

