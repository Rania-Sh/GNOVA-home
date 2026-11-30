import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import request from 'supertest';
import { pool } from './db.js';
import { DEMO_CHILD_ID, createApp, getAuditLog, resetData } from './server.js';

// Users and child links are read from the database: run `npm run db:setup` once before testing.
after(() => pool.end());

const app = createApp();
const LOGS_URL = `/api/v1/children/${DEMO_CHILD_ID}/activity-logs`;
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };
const OTHER_PARENT = { Authorization: 'Bearer demo-other-parent-token' };

beforeEach(() => resetData());

// ---------- POST /children/:childId/activity-logs ----------

test('no token or a wrong token is 401', async () => {
  assert.equal((await request(app).post(LOGS_URL).send({ occurrence: 'happened' })).status, 401);
  assert.equal((await request(app).post(LOGS_URL).set({ Authorization: 'Bearer nope' }).send({ occurrence: 'happened' })).status, 401);
  assert.equal((await request(app).post(LOGS_URL).set({ Authorization: 'Bearer __proto__' }).send({ occurrence: 'happened' })).status, 401);
});

test('a therapist cannot create a parent log (403)', async () => {
  const r = await request(app).post(LOGS_URL).set(THERAPIST).send({ occurrence: 'happened' });
  assert.equal(r.status, 403);
});

test('a parent who is not linked to the child gets 404', async () => {
  assert.equal((await request(app).post(LOGS_URL).set(OTHER_PARENT).send({ occurrence: 'happened' })).status, 404);
});

test('"not today" is a valid log', async () => {
  const r = await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'not_today', not_today_reason: 'rushed morning' });
  assert.equal(r.status, 201);
  assert.equal(r.body.source_type, 'parent');
  assert.equal(r.body.certainty, 'reported');
  assert.equal(r.body.original_content.not_today_reason, 'rushed morning');
});

test('a full log keeps the original content', async () => {
  const payload = { occurrence: 'happened', participation: 'with_help', comfort: 'comfortable', context: ['noisy_environment'], note: 'She asked for help.' };
  const r = await request(app).post(LOGS_URL).set(PARENT).send(payload);
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.original_content, payload);
});

test('a minimal log stores only what was sent (no added defaults)', async () => {
  const r = await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened' });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.original_content, { occurrence: 'happened' });
});

test('invalid values are 422', async () => {
  assert.equal((await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'maybe' })).status, 422);
  assert.equal((await request(app).post(LOGS_URL).set(PARENT).send({ comfort: 'mixed' })).status, 422);
  assert.equal((await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', note: 'x'.repeat(501) })).status, 422);
  assert.equal((await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'not_today', participation: 'with_help' })).status, 422);
});

test('unknown fields are rejected, not silently dropped (422)', async () => {
  const r = await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', score: 99 });
  assert.equal(r.status, 422);
  assert.equal(r.body.code, 'validation_error');
});

test('not_today_reason is only allowed with occurrence "not_today" (422)', async () => {
  const r = await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', not_today_reason: 'rushed' });
  assert.equal(r.status, 422);
  assert.deepEqual(r.body.details.errors[0].loc, ['not_today_reason']);
});

test('occurred_at in the future is 422; a past time with an offset is saved in UTC', async () => {
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  assert.equal((await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', occurred_at: future })).status, 422);

  const r = await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', occurred_at: '2026-11-10T07:55:00+02:00' });
  assert.equal(r.status, 201);
  assert.equal(r.body.occurred_at, '2026-11-10T05:55:00.000Z');
});

test('invalid JSON is 400', async () => {
  const r = await request(app).post(LOGS_URL).set(PARENT).set('Content-Type', 'application/json').send('{bad json');
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'bad_request');
});

test('a body larger than 100kb is 413, not 500', async () => {
  const r = await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', note: 'x'.repeat(120000) });
  assert.equal(r.status, 413);
  assert.equal(r.body.code, 'payload_too_large');
});

test('the same client_id twice is 409 with the existing id', async () => {
  const payload = { occurrence: 'happened', client_id: 'phone-123' };
  const first = await request(app).post(LOGS_URL).set(PARENT).send(payload);
  const second = await request(app).post(LOGS_URL).set(PARENT).send(payload);
  assert.equal(first.status, 201);
  assert.equal(second.status, 409);
  assert.equal(second.body.details.existing_id, first.body.id);
});

// ---------- GET /evidence/:evidenceId ----------

test('a saved entry can be read back by the parent and by a linked therapist', async () => {
  const created = (await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened', comfort: 'mixed' })).body;
  const byParent = await request(app).get(`/api/v1/evidence/${created.id}`).set(PARENT);
  assert.equal(byParent.status, 200);
  assert.equal(byParent.body.id, created.id);
  assert.equal(byParent.body.original_content.comfort, 'mixed');
  assert.equal((await request(app).get(`/api/v1/evidence/${created.id}`).set(THERAPIST)).status, 200);
});

test('reading an entry: 401 without a token, 404 for an unlinked parent or an unknown id, 422 for a bad id', async () => {
  const created = (await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened' })).body;
  assert.equal((await request(app).get(`/api/v1/evidence/${created.id}`)).status, 401);
  assert.equal((await request(app).get(`/api/v1/evidence/${created.id}`).set(OTHER_PARENT)).status, 404);
  assert.equal((await request(app).get('/api/v1/evidence/99999999-9999-4999-8999-999999999999').set(PARENT)).status, 404);
  assert.equal((await request(app).get('/api/v1/evidence/not-a-uuid').set(PARENT)).status, 422);
});

test('an unlinked parent gets the same 404 as for an id that does not exist', async () => {
  const created = (await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened' })).body;
  const unlinked = await request(app).get(`/api/v1/evidence/${created.id}`).set(OTHER_PARENT);
  const unknown = await request(app).get('/api/v1/evidence/99999999-9999-4999-8999-999999999999').set(OTHER_PARENT);
  assert.deepEqual(unlinked.body, unknown.body);
});

// ---------- audit trail ----------

test('creating and reading an entry are recorded in the audit trail; failed reads are not', async () => {
  const created = (await request(app).post(LOGS_URL).set(PARENT).send({ occurrence: 'happened' })).body;
  await request(app).get(`/api/v1/evidence/${created.id}`).set(THERAPIST);
  await request(app).get(`/api/v1/evidence/${created.id}`).set(OTHER_PARENT); // 404, not recorded

  const trail = getAuditLog();
  assert.equal(trail.length, 2);
  assert.deepEqual(trail.map((a) => [a.action, a.actor_role, a.entry_id]), [
    ['evidence.create', 'parent', created.id],
    ['evidence.read', 'therapist', created.id],
  ]);
});

// ---------- other ----------

test('unknown routes return the standard error format', async () => {
  const r = await request(app).get('/api/v1/nothing-here');
  assert.equal(r.status, 404);
  assert.equal(r.body.code, 'not_found');
});

test('health check and Swagger UI', async () => {
  assert.deepEqual((await request(app).get('/health')).body, { status: 'ok' });
  assert.equal((await request(app).get('/docs/')).status, 200);
});