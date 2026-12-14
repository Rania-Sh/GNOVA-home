// Tests for the routine player (spec 3.10): starting runs and step events. Run on the Neon test branch (npm test).
// Uses its own test child, so it never touches Maya's data or the other test files.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { pool, query } from './db.js';
import { DEMO_IDS } from './http.js';
import { createApp } from './server.js';

const app = createApp();
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };
const OTHER_PARENT = { Authorization: 'Bearer demo-other-parent-token' };

const CHILD = '11111111-1111-4111-8111-0000000000dd';
const OTHER_ROUTINE_STEP = 'aaaaaaaa-0000-4000-8000-000000000101'; // Maya's Breakfast: not in this child's routine

const startRun = (routineId, body = { mode: 'child_autonomy' }, headers = PARENT) =>
  request(app).post(`/api/v1/routines/${routineId}/runs`).set(headers).send(body);
const stepEvent = (runId, stepId, body, headers = PARENT) =>
  request(app).post(`/api/v1/routine-runs/${runId}/steps/${stepId}/events`).set(headers).send(body);
const today = async () => (await request(app).get(`/api/v1/children/${CHILD}/today`).set(PARENT)).body;
const runStatus = async (runId) => (await query('SELECT status, ended_at FROM routine_runs WHERE id = $1', [runId])).rows[0];

// A fresh morning routine with three steps; it is the test child's only routine, so My Day uses it.
async function newRoutine(labels = ['Wake up', 'Teeth', 'Dress']) {
  await query('DELETE FROM routines WHERE child_id = $1', [CHILD]); // test data only (cascades to runs)
  const r = await request(app).post(`/api/v1/children/${CHILD}/routines`).set(PARENT)
    .send({ name: 'Test morning', type: 'morning', steps: labels.map((label, i) => ({ order: i + 1, label })) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

before(async () => {
  await query('DELETE FROM children WHERE id = $1', [CHILD]);
  await query("INSERT INTO children (id, display_name) VALUES ($1, 'Test child')", [CHILD]);
  await query(
    `INSERT INTO child_links (child_id, user_id, relationship) VALUES ($1, $2, 'primary_guardian'), ($1, $3, 'therapist')`,
    [CHILD, DEMO_IDS.parent, DEMO_IDS.therapist],
  );
});

after(async () => {
  await query('DELETE FROM children WHERE id = $1', [CHILD]); // cascades to routines, runs and step events
  await pool.end();
});

// ---------- POST /routines/:routineId/runs ----------

test('start a run: 201 with the run; parents only', async () => {
  const routine = await newRoutine();
  const r = await startRun(routine.id, { mode: 'family_co_play' });
  assert.equal(r.status, 201);
  assert.equal(r.body.routine_id, routine.id);
  assert.equal(r.body.mode, 'family_co_play');
  assert.equal(r.body.status, 'in_progress');
  assert.ok(r.body.id && r.body.started_at);
  const { rows } = await query('SELECT child_id, started_by FROM routine_runs WHERE id = $1', [r.body.id]);
  assert.deepEqual(rows[0], { child_id: CHILD, started_by: DEMO_IDS.parent });
});

test('start a run: 401 / 403 / 404 / 422', async () => {
  const routine = await newRoutine();
  assert.equal((await request(app).post(`/api/v1/routines/${routine.id}/runs`).send({ mode: 'child_autonomy' })).status, 401);
  assert.equal((await startRun(routine.id, undefined, THERAPIST)).status, 403);
  assert.equal((await startRun(routine.id, undefined, OTHER_PARENT)).status, 404);
  assert.equal((await startRun('99999999-9999-4999-8999-999999999999')).status, 404);
  assert.equal((await startRun('nope')).status, 422);
  assert.equal((await startRun(routine.id, {})).status, 422);
  assert.equal((await startRun(routine.id, { mode: 'speedrun' })).status, 422);
  assert.equal((await startRun(routine.id, { mode: 'child_autonomy', score: 1 })).status, 422);
});

test('an unlinked parent gets the same 404 as for a routine that does not exist', async () => {
  const routine = await newRoutine();
  const unlinked = await startRun(routine.id, undefined, OTHER_PARENT);
  const unknown = await startRun('99999999-9999-4999-8999-999999999999', undefined, OTHER_PARENT);
  assert.deepEqual(unlinked.body, unknown.body);
});

test('a deleted routine cannot be started (404)', async () => {
  const routine = await newRoutine();
  await request(app).delete(`/api/v1/routines/${routine.id}`).set(PARENT);
  assert.equal((await startRun(routine.id)).status, 404);
});

test('starting again stops the routine\'s run in progress: one current run per routine', async () => {
  const routine = await newRoutine();
  const first = (await startRun(routine.id)).body;
  const second = (await startRun(routine.id)).body;
  assert.equal((await runStatus(first.id)).status, 'stopped');
  assert.ok((await runStatus(first.id)).ended_at);
  assert.equal((await runStatus(second.id)).status, 'in_progress');
});

// ---------- POST /routine-runs/:runId/steps/:stepId/events ----------

test('step events move My Day on; need_help keeps the child on the same step', async () => {
  const routine = await newRoutine();
  const [wake, teeth] = routine.steps;
  const run = (await startRun(routine.id)).body;
  assert.equal((await today()).run_id, run.id);

  assert.equal((await stepEvent(run.id, wake.id, { action: 'done' })).status, 204);
  assert.equal((await today()).now.label, 'Teeth');

  assert.equal((await stepEvent(run.id, teeth.id, { action: 'need_help' })).status, 204); // never a failure
  assert.equal((await today()).now.label, 'Teeth');

  assert.equal((await stepEvent(run.id, teeth.id, { action: 'skip' })).status, 204);
  assert.equal((await today()).now.label, 'Dress');

  const { rows } = await query('SELECT action FROM step_events WHERE run_id = $1 ORDER BY created_at, id', [run.id]);
  assert.deepEqual(rows.map((x) => x.action), ['done', 'need_help', 'skip']);
});

test('when every step is done or skipped the run is finished', async () => {
  const routine = await newRoutine(['One', 'Two']);
  const [one, two] = routine.steps;
  const run = (await startRun(routine.id)).body;
  await stepEvent(run.id, one.id, { action: 'skip' });
  assert.equal((await runStatus(run.id)).status, 'in_progress');
  await stepEvent(run.id, two.id, { action: 'done' });
  assert.equal((await runStatus(run.id)).status, 'finished');

  const day = await today();
  assert.equal(day.run_id, null); // nothing in progress
  assert.equal(day.now, null); // all done for today
});

test('a late event (offline) on a finished run is still saved and the run stays finished', async () => {
  const routine = await newRoutine(['Only']);
  const run = (await startRun(routine.id)).body;
  await stepEvent(run.id, routine.steps[0].id, { action: 'done' });
  assert.equal((await runStatus(run.id)).status, 'finished');
  assert.equal((await stepEvent(run.id, routine.steps[0].id, { action: 'need_help' })).status, 204);
  assert.equal((await runStatus(run.id)).status, 'finished');
});

test('an event for a step removed since the run started is still saved', async () => {
  const routine = await newRoutine(['Keep', 'Remove']);
  const [keep, remove] = routine.steps;
  const run = (await startRun(routine.id)).body;
  await request(app).patch(`/api/v1/routines/${routine.id}`).set(PARENT).send({ steps: [{ id: keep.id, order: 1, label: 'Keep' }] });
  assert.equal((await stepEvent(run.id, remove.id, { action: 'done' })).status, 204);
});

test('step events: 401 / 403 / 404 / 422', async () => {
  const routine = await newRoutine();
  const step = routine.steps[0].id;
  const run = (await startRun(routine.id)).body;
  assert.equal((await request(app).post(`/api/v1/routine-runs/${run.id}/steps/${step}/events`).send({ action: 'done' })).status, 401);
  assert.equal((await stepEvent(run.id, step, { action: 'done' }, THERAPIST)).status, 403);
  assert.equal((await stepEvent(run.id, step, { action: 'done' }, OTHER_PARENT)).status, 404);
  assert.equal((await stepEvent('99999999-9999-4999-8999-999999999999', step, { action: 'done' })).status, 404);
  assert.equal((await stepEvent(run.id, OTHER_ROUTINE_STEP, { action: 'done' })).status, 404); // not this routine's step
  assert.equal((await stepEvent(run.id, 'nope', { action: 'done' })).status, 422);
  for (const body of [{}, { action: 'failed' }, { action: 'done', points: 5 }, { action: 'done', occurred_at: 'yesterday' },
    { action: 'done', occurred_at: new Date(Date.now() + 3600e3).toISOString() }]) {
    assert.equal((await stepEvent(run.id, step, body)).status, 422, JSON.stringify(body));
  }
});

test('the same client_id twice is 409 with the existing id; a past occurred_at is kept', async () => {
  const routine = await newRoutine();
  const step = routine.steps[0].id;
  const run = (await startRun(routine.id)).body;
  const body = { action: 'done', client_id: 'tablet-42', occurred_at: '2026-11-10T07:55:00+02:00' };
  assert.equal((await stepEvent(run.id, step, body)).status, 204);
  const again = await stepEvent(run.id, step, body);
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'duplicate_client_id');

  const { rows } = await query('SELECT id, occurred_at FROM step_events WHERE run_id = $1', [run.id]);
  assert.equal(rows.length, 1); // not saved twice
  assert.equal(again.body.details.existing_id, rows[0].id);
  assert.equal(rows[0].occurred_at.toISOString(), '2026-11-10T05:55:00.000Z');
});

