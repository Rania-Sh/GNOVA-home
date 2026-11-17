import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import request from 'supertest';
import { DEMO_CHILD_ID, createApp, resetData } from './server.js';

const app = createApp();
const URL = `/api/v1/children/${DEMO_CHILD_ID}/activity-logs`;
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };
const OTHER_PARENT = { Authorization: 'Bearer demo-other-parent-token' };

beforeEach(() => resetData());

test('no token or a wrong token is 401', async () => {
  assert.equal((await request(app).post(URL).send({ occurrence: 'happened' })).status, 401);
  assert.equal((await request(app).post(URL).set({ Authorization: 'Bearer nope' }).send({ occurrence: 'happened' })).status, 401);
  assert.equal((await request(app).post(URL).set({ Authorization: 'Bearer __proto__' }).send({ occurrence: 'happened' })).status, 401);
});

test('a therapist cannot create a parent log (403)', async () => {
  const r = await request(app).post(URL).set(THERAPIST).send({ occurrence: 'happened' });
  assert.equal(r.status, 403);
});

test('a parent who is not linked to the child gets 404', async () => {
  assert.equal((await request(app).post(URL).set(OTHER_PARENT).send({ occurrence: 'happened' })).status, 404);
});

test('"not today" is a valid log', async () => {
  const r = await request(app).post(URL).set(PARENT).send({ occurrence: 'not_today', not_today_reason: 'rushed morning' });
  assert.equal(r.status, 201);
  assert.equal(r.body.source_type, 'parent');
  assert.equal(r.body.original_content.not_today_reason, 'rushed morning');
});

test('a full log keeps the original content', async () => {
  const payload = { occurrence: 'happened', participation: 'with_help', comfort: 'comfortable', context: ['noisy_environment'], note: 'She asked for help.' };
  const r = await request(app).post(URL).set(PARENT).send(payload);
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.original_content, payload);
});

test('invalid values are 422', async () => {
  assert.equal((await request(app).post(URL).set(PARENT).send({ occurrence: 'maybe' })).status, 422);
  assert.equal((await request(app).post(URL).set(PARENT).send({ comfort: 'mixed' })).status, 422);
  assert.equal((await request(app).post(URL).set(PARENT).send({ occurrence: 'happened', note: 'x'.repeat(501) })).status, 422);
  assert.equal((await request(app).post(URL).set(PARENT).send({ occurrence: 'not_today', participation: 'with_help' })).status, 422);
});

test('invalid JSON is 400', async () => {
  const r = await request(app).post(URL).set(PARENT).set('Content-Type', 'application/json').send('{bad json');
  assert.equal(r.status, 400);
});

test('the same client_id twice is 409', async () => {
  const payload = { occurrence: 'happened', client_id: 'phone-123' };
  const first = await request(app).post(URL).set(PARENT).send(payload);
  const second = await request(app).post(URL).set(PARENT).send(payload);
  assert.equal(first.status, 201);
  assert.equal(second.status, 409);
  assert.equal(second.body.details.existing_id, first.body.id);
});

test('health check and Swagger UI', async () => {
  assert.deepEqual((await request(app).get('/health')).body, { status: 'ok' });
  assert.equal((await request(app).get('/docs/')).status, 200);
});
