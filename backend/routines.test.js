// Tests for routines and My Day (spec 3.10). Run on the Neon test branch (npm test).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { pool, query } from './db.js';
import { DEMO_CHILD_ID, DEMO_IDS } from './http.js';
import { localDay } from './routes/routines.js';
import { createApp } from './server.js';

const app = createApp();
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };
const OTHER_PARENT = { Authorization: 'Bearer demo-other-parent-token' };

// Two extra children linked to Dad and Lina, created here and removed at the end (cascades to routines).
const CHILD = '11111111-1111-4111-8111-0000000000bb'; // used for create / edit / delete
const EMPTY_CHILD = '11111111-1111-4111-8111-0000000000cc'; // used for My Day without and with a routine
const MAYA_MORNING = 'aaaaaaaa-0000-4000-8000-000000000001'; // seeded weekday routine
const MAYA_STEPS = ['aaaaaaaa-0000-4000-8000-000000000101', 'aaaaaaaa-0000-4000-8000-000000000102'];

const routinesUrl = (childId) => `/api/v1/children/${childId}/routines`;
const todayUrl = (childId) => `/api/v1/children/${childId}/today`;
const steps = (...labels) => labels.map((label, i) => ({ order: i + 1, label }));

async function createRoutine(headers, body, childId = CHILD) {
  const r = await request(app).post(routinesUrl(childId)).set(headers).send(body);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}

before(async () => {
  await query('DELETE FROM children WHERE id = ANY($1::uuid[])', [[CHILD, EMPTY_CHILD]]);
  for (const id of [CHILD, EMPTY_CHILD]) {
    await query("INSERT INTO children (id, display_name) VALUES ($1, 'Test child')", [id]);
    await query(
      `INSERT INTO child_links (child_id, user_id, relationship) VALUES ($1, $2, 'primary_guardian'), ($1, $3, 'therapist')`,
      [id, DEMO_IDS.parent, DEMO_IDS.therapist],
    );
  }
});

after(async () => {
  await query('DELETE FROM children WHERE id = ANY($1::uuid[])', [[CHILD, EMPTY_CHILD]]);
  await query('DELETE FROM routine_runs WHERE routine_id = $1', [MAYA_MORNING]);
  await pool.end();
});

// ---------- the family's day ----------

test('localDay uses the family time zone and weekend days', () => {
  // 23:30 UTC on Monday 30 Nov is already Tuesday 1 Dec in Jerusalem (UTC+2)
  assert.deepEqual(localDay(new Date('2026-11-30T23:30:00Z'), 'Asia/Jerusalem', ['fri', 'sat']), { date: '2026-12-01', dayType: 'weekday' });
  assert.equal(localDay(new Date('2026-12-04T10:00:00Z'), 'Asia/Jerusalem', ['fri', 'sat']).dayType, 'weekend'); // Friday
  assert.equal(localDay(new Date('2026-12-04T10:00:00Z'), 'Asia/Jerusalem', ['sat', 'sun']).dayType, 'weekday');
});

// ---------- access ----------

test('routines: 401 without a token, 404 for an unlinked parent, 422 for a bad id; therapists may list', async () => {
  assert.equal((await request(app).get(routinesUrl(DEMO_CHILD_ID))).status, 401);
  assert.equal((await request(app).get(routinesUrl(DEMO_CHILD_ID)).set(OTHER_PARENT)).status, 404);
  assert.equal((await request(app).get(routinesUrl('nope')).set(PARENT)).status, 422);
  assert.equal((await request(app).get(routinesUrl(DEMO_CHILD_ID)).set(THERAPIST)).status, 200);
  assert.equal((await request(app).patch(`/api/v1/routines/${MAYA_MORNING}`).set(OTHER_PARENT).send({ name: 'x' })).status, 404);
  assert.equal((await request(app).delete(`/api/v1/routines/${MAYA_MORNING}`).set(OTHER_PARENT)).status, 404);
});

test('My Day: parents only (403 for a therapist), 404 for an unlinked parent', async () => {
  assert.equal((await request(app).get(todayUrl(DEMO_CHILD_ID)).set(THERAPIST)).status, 403);
  assert.equal((await request(app).get(todayUrl(DEMO_CHILD_ID)).set(OTHER_PARENT)).status, 404);
  assert.equal((await request(app).get(todayUrl(DEMO_CHILD_ID))).status, 401);
});

// ---------- GET routines ----------

test('GET routines lists the seeded routines with their steps in order', async () => {
  const r = await request(app).get(routinesUrl(DEMO_CHILD_ID)).set(PARENT);
  assert.equal(r.status, 200);
  const morning = r.body.find((x) => x.id === MAYA_MORNING);
  assert.equal(morning.origin, 'family');
  assert.deepEqual(morning.steps.map((s) => s.label), ['Breakfast', 'Clothes', 'My bag', 'Shoes', 'Leave home']);
  assert.deepEqual(morning.steps.map((s) => s.order), [1, 2, 3, 4, 5]);
});

// ---------- POST routines ----------

test('a parent creates a family routine; steps are saved in order as 1..n', async () => {
  const body = { name: 'Bedtime', type: 'bedtime', steps: [{ order: 20, label: 'Pyjamas' }, { order: 5, label: 'Bath', symbol: 'bath' }, { order: 30, label: 'Story' }] };
  const routine = await createRoutine(PARENT, body);
  assert.equal(routine.origin, 'family');
  assert.equal(routine.day_type, 'weekday'); // default
  assert.equal(routine.goal_id, null);
  assert.deepEqual(routine.steps.map((s) => [s.order, s.label]), [[1, 'Bath'], [2, 'Pyjamas'], [3, 'Story']]);
  assert.equal(routine.steps[0].symbol, 'bath');

  const list = (await request(app).get(routinesUrl(CHILD)).set(PARENT)).body;
  assert.ok(list.some((x) => x.id === routine.id));
});

test('only a therapist can link a routine to a goal (parent 403); the therapist\'s routine is origin=clinician', async () => {
  const goal = '99999999-0000-4000-8000-000000000001';
  const byParent = await request(app).post(routinesUrl(CHILD)).set(PARENT).send({ name: 'X', steps: steps('A'), goal_id: goal });
  assert.equal(byParent.status, 403);
  const routine = await createRoutine(THERAPIST, { name: 'Ask for help', steps: steps('Try', 'Show help card'), goal_id: goal });
  assert.equal(routine.origin, 'clinician');
  assert.equal(routine.goal_id, goal);
});

test('invalid routines are 422', async () => {
  const bad = [
    {},
    { name: 'No steps', steps: [] },
    { name: '', steps: steps('A') },
    { name: 'Same order twice', steps: [{ order: 1, label: 'A' }, { order: 1, label: 'B' }] },
    { name: 'Empty label', steps: [{ order: 1, label: '  ' }] },
    { name: 'Bad type', type: 'nap', steps: steps('A') },
    { name: 'Unknown field', steps: steps('A'), points: 10 },
    { name: 'Reused step id', steps: [{ id: MAYA_STEPS[0], order: 1, label: 'A' }] },
    { name: 'Too many', steps: Array.from({ length: 21 }, (_, i) => ({ order: i + 1, label: `S${i}` })) },
  ];
  for (const body of bad) {
    const r = await request(app).post(routinesUrl(CHILD)).set(PARENT).send(body);
    assert.equal(r.status, 422, JSON.stringify(body));
  }
});

// ---------- PATCH ----------

test('PATCH renames, reorders, adds and removes steps; kept steps keep their id', async () => {
  const routine = await createRoutine(PARENT, { name: 'After school', steps: steps('Shoes off', 'Wash hands', 'Snack') });
  const [shoes, wash, snack] = routine.steps;
  const r = await request(app).patch(`/api/v1/routines/${routine.id}`).set(PARENT).send({
    name: 'Home from school',
    steps: [
      { id: snack.id, order: 1, label: 'Snack' },
      { id: shoes.id, order: 2, label: 'Shoes off' },
      { order: 3, label: 'Play' }, // new
    ], // "Wash hands" left out -> removed
  });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.name, 'Home from school');
  assert.deepEqual(r.body.steps.map((s) => s.label), ['Snack', 'Shoes off', 'Play']);
  assert.equal(r.body.steps[0].id, snack.id);
  assert.equal(r.body.steps[1].id, shoes.id);

  // the removed step is kept (history), only hidden
  const { rows } = await query('SELECT removed_at, position FROM routine_steps WHERE id = $1', [wash.id]);
  assert.ok(rows[0].removed_at);
  assert.equal(rows[0].position, null);
});

test('removing a step keeps what the child did on it', async () => {
  const routine = await createRoutine(PARENT, { name: 'Keep history', steps: steps('One', 'Two') });
  const [one, two] = routine.steps;
  const { rows: [run] } = await query(
    "INSERT INTO routine_runs (routine_id, child_id, mode) VALUES ($1, $2, 'child_autonomy') RETURNING id", [routine.id, CHILD],
  );
  await query("INSERT INTO step_events (run_id, step_id, action) VALUES ($1, $2, 'need_help')", [run.id, one.id]);

  const r = await request(app).patch(`/api/v1/routines/${routine.id}`).set(PARENT).send({ steps: [{ id: two.id, order: 1, label: 'Two' }] });
  assert.equal(r.status, 200);
  const { rows } = await query('SELECT action FROM step_events WHERE step_id = $1', [one.id]);
  assert.deepEqual(rows.map((x) => x.action), ['need_help']);
});

test('PATCH rules: a step of another routine is 422, a parent changing the goal is 403, an empty body is 422', async () => {
  const routine = await createRoutine(PARENT, { name: 'Rules', steps: steps('A') });
  const url = `/api/v1/routines/${routine.id}`;
  assert.equal((await request(app).patch(url).set(PARENT).send({ steps: [{ id: MAYA_STEPS[0], order: 1, label: 'A' }] })).status, 422);
  assert.equal((await request(app).patch(url).set(PARENT).send({ goal_id: '99999999-0000-4000-8000-000000000002' })).status, 403);
  assert.equal((await request(app).patch(url).set(PARENT).send({ goal_id: null, name: 'Same goal is fine' })).status, 200);
  assert.equal((await request(app).patch(url).set(THERAPIST).send({ goal_id: '99999999-0000-4000-8000-000000000002' })).status, 200);
  assert.equal((await request(app).patch(url).set(PARENT).send({})).status, 422);
  assert.equal((await request(app).patch('/api/v1/routines/99999999-9999-4999-8999-999999999999').set(PARENT).send({ name: 'x' })).status, 404);
});

test('a parent can reorder the steps of a therapist routine but not change its goal', async () => {
  const routine = await createRoutine(THERAPIST, { name: 'Clinical', steps: steps('A', 'B'), goal_id: '99999999-0000-4000-8000-000000000003' });
  const [a, b] = routine.steps;
  const r = await request(app).patch(`/api/v1/routines/${routine.id}`).set(PARENT)
    .send({ steps: [{ id: b.id, order: 1, label: 'B' }, { id: a.id, order: 2, label: 'A' }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.steps.map((s) => s.label), ['B', 'A']);
  assert.equal(r.body.goal_id, '99999999-0000-4000-8000-000000000003');
});

// ---------- DELETE ----------

test('DELETE: a parent deletes own family routines; it disappears but its data stays', async () => {
  const routine = await createRoutine(PARENT, { name: 'To delete', steps: steps('A') });
  const r = await request(app).delete(`/api/v1/routines/${routine.id}`).set(PARENT);
  assert.equal(r.status, 204);
  const list = (await request(app).get(routinesUrl(CHILD)).set(PARENT)).body;
  assert.ok(!list.some((x) => x.id === routine.id));
  assert.equal((await request(app).patch(`/api/v1/routines/${routine.id}`).set(PARENT).send({ name: 'x' })).status, 404);
  assert.equal((await request(app).delete(`/api/v1/routines/${routine.id}`).set(PARENT)).status, 404);
  const { rows } = await query('SELECT deleted_at FROM routines WHERE id = $1', [routine.id]);
  assert.ok(rows[0].deleted_at);
});

test('DELETE rules: parent cannot delete a therapist routine, therapist cannot delete a family routine', async () => {
  const family = await createRoutine(PARENT, { name: 'Family', steps: steps('A') });
  const clinical = await createRoutine(THERAPIST, { name: 'Clinical', steps: steps('A') });
  assert.equal((await request(app).delete(`/api/v1/routines/${clinical.id}`).set(PARENT)).status, 403);
  assert.equal((await request(app).delete(`/api/v1/routines/${family.id}`).set(THERAPIST)).status, 403);
  assert.equal((await request(app).delete(`/api/v1/routines/${clinical.id}`).set(THERAPIST)).status, 204);
  assert.equal((await request(app).delete(`/api/v1/routines/${family.id}`).set(PARENT)).status, 204);
});

// ---------- GET today ----------

test('My Day for Maya: Now / Next / Later from her morning routine', async () => {
  await query('DELETE FROM routine_runs WHERE routine_id = $1', [MAYA_MORNING]);
  const r = await request(app).get(todayUrl(DEMO_CHILD_ID)).set(PARENT);
  assert.equal(r.status, 200);
  assert.equal(r.body.date, localDay().date);
  assert.equal(r.body.routine_id, MAYA_MORNING); // weekday routine (also used on a weekend: no weekend routine seeded)
  assert.equal(r.body.run_id, null);
  assert.deepEqual([r.body.now.label, r.body.next.label, r.body.later.label], ['Breakfast', 'Clothes', 'My bag']);
  assert.equal(r.body.now.kind, 'routine_step');
  assert.equal(r.body.low_stimulation, false);
  assert.equal(r.body.plan_changed_today, false);
});

test('My Day moves on as steps are done or skipped in today\'s run', async () => {
  await query('DELETE FROM routine_runs WHERE routine_id = $1', [MAYA_MORNING]);
  const { rows: [run] } = await query(
    "INSERT INTO routine_runs (routine_id, child_id, mode) VALUES ($1, $2, 'child_autonomy') RETURNING id", [MAYA_MORNING, DEMO_CHILD_ID],
  );
  await query("INSERT INTO step_events (run_id, step_id, action) VALUES ($1, $2, 'done'), ($1, $3, 'skip')", [run.id, ...MAYA_STEPS]);
  try {
    const r = await request(app).get(todayUrl(DEMO_CHILD_ID)).set(PARENT);
    assert.equal(r.body.run_id, run.id);
    assert.deepEqual([r.body.now.label, r.body.next.label, r.body.later.label], ['My bag', 'Shoes', 'Leave home']);
  } finally {
    await query('DELETE FROM routine_runs WHERE id = $1', [run.id]);
  }
});

test('My Day with no routine is empty; after a routine is edited today it shows "plan changed"', async () => {
  const empty = (await request(app).get(todayUrl(EMPTY_CHILD)).set(PARENT)).body;
  assert.equal(empty.routine_id, null);
  assert.equal(empty.now, null);

  const routine = await createRoutine(PARENT, { name: 'Morning', type: 'morning', steps: steps('Wake up', 'Dress') }, EMPTY_CHILD);
  const fresh = (await request(app).get(todayUrl(EMPTY_CHILD)).set(PARENT)).body;
  assert.equal(fresh.routine_id, routine.id);
  assert.equal(fresh.now.label, 'Wake up');
  assert.equal(fresh.plan_changed_today, false);

  await request(app).patch(`/api/v1/routines/${routine.id}`).set(PARENT).send({ steps: steps('Wake up', 'Teeth', 'Dress') });
  const changed = (await request(app).get(todayUrl(EMPTY_CHILD)).set(PARENT)).body;
  assert.equal(changed.plan_changed_today, true);
  assert.equal(changed.next.label, 'Teeth');
});

