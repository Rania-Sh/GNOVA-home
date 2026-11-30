// Tests for the child's voice with Nova and the garden (spec 3.10). Run on the Neon test branch (npm test).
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

const CHILD = '11111111-1111-4111-8111-0000000000ee';
const ROUTINE = 'aaaaaaaa-0000-4000-8000-0000000000ee';
const STEP = 'aaaaaaaa-0000-4000-8000-0000000001ee';
const MAYA_STEP = 'aaaaaaaa-0000-4000-8000-000000000101'; // belongs to another child

const eventsUrl = `/api/v1/children/${CHILD}/child-events`;
const gardenUrl = `/api/v1/children/${CHILD}/achievements`;
const send = (body, headers = PARENT) => request(app).post(eventsUrl).set(headers).send(body);
const flowers = async (label) => (await query('SELECT * FROM achievements WHERE child_id = $1 AND label = $2', [CHILD, label])).rows;

async function resetChildData() {
  await query('DELETE FROM achievements WHERE child_id = $1', [CHILD]);
  await query('DELETE FROM child_events WHERE child_id = $1', [CHILD]);
}

before(async () => {
  await query('DELETE FROM children WHERE id = $1', [CHILD]);
  await query("INSERT INTO children (id, display_name) VALUES ($1, 'Test child')", [CHILD]);
  await query(
    `INSERT INTO child_links (child_id, user_id, relationship) VALUES ($1, $2, 'primary_guardian'), ($1, $3, 'therapist')`,
    [CHILD, DEMO_IDS.parent, DEMO_IDS.therapist],
  );
  await query("INSERT INTO routines (id, child_id, name) VALUES ($1, $2, 'Test routine')", [ROUTINE, CHILD]);
  await query("INSERT INTO routine_steps (id, routine_id, position, label) VALUES ($1, $2, 1, 'Step')", [STEP, ROUTINE]);
  await query('INSERT INTO accessibility_profiles (child_id) VALUES ($1)', [CHILD]);
});

after(async () => {
  await query('DELETE FROM children WHERE id = $1', [CHILD]); // cascades to everything of this child
  await pool.end();
});

// ---------- POST child-events ----------

test('child events: 401 / 403 for a therapist / 404 for an unlinked parent / 422 for a bad id', async () => {
  assert.equal((await request(app).post(eventsUrl).send({ type: 'help' })).status, 401);
  assert.equal((await send({ type: 'help' }, THERAPIST)).status, 403);
  assert.equal((await send({ type: 'help' }, OTHER_PARENT)).status, 404);
  assert.equal((await request(app).post('/api/v1/children/nope/child-events').set(PARENT).send({ type: 'help' })).status, 422);
});

test('"help me" by voice is saved as the child\'s own word and grows a flower', async () => {
  await resetChildData();
  const r = await send({ type: 'help', input_method: 'voice', said_word: 'help me', routine_step_id: STEP });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.source_type, 'child');
  assert.equal(r.body.type, 'help');
  assert.equal(r.body.input_method, 'voice');
  assert.equal(r.body.said_word, 'help me');
  assert.equal(r.body.routine_step_id, STEP);
  assert.deepEqual(
    { kind: r.body.new_achievement.kind, label: r.body.new_achievement.label },
    { kind: 'self_advocacy', label: 'Asked for help' },
  );
  const { rows } = await query('SELECT reported_by FROM child_events WHERE id = $1', [r.body.id]);
  assert.equal(rows[0].reported_by, DEMO_IDS.parent);
});

test('a tap needs no word; input_method defaults to tap', async () => {
  const r = await send({ type: 'too_loud' });
  assert.equal(r.status, 201);
  assert.equal(r.body.input_method, 'tap');
  assert.equal(r.body.said_word, null);
  assert.equal(r.body.new_achievement.label, 'Said "too loud"');
});

test('one flower per kind of moment per day: asking for help again grows no second flower', async () => {
  await resetChildData();
  assert.ok((await send({ type: 'help' })).body.new_achievement);
  const again = await send({ type: 'help' });
  assert.equal(again.status, 201); // the event is still saved
  assert.equal(again.body.new_achievement, null);
  assert.equal((await flowers('Asked for help')).length, 1);
});

test('yes, not yet and okay grow no flower; feelings and "I liked it" do', async () => {
  await resetChildData();
  for (const type of ['yes', 'not_yet', 'okay']) assert.equal((await send({ type })).body.new_achievement, null, type);
  assert.equal((await send({ type: 'tired' })).body.new_achievement.label, 'Told Nova how I feel');
  assert.equal((await send({ type: 'liked_it' })).body.new_achievement.kind, 'preferred_activity');
  assert.equal((await send({ type: 'dont_want' })).body.new_achievement.label, 'Said what I want');
});

test('an event from yesterday (sent later, offline) grows yesterday\'s flower', async () => {
  await resetChildData();
  await send({ type: 'break' });
  const yesterday = new Date(Date.now() - 26 * 3600e3).toISOString();
  const late = await send({ type: 'break', occurred_at: yesterday });
  assert.ok(late.body.new_achievement, 'a different day, so a flower');
  assert.equal(new Date(late.body.new_achievement.achieved_at).toISOString(), yesterday);
  assert.equal((await flowers('Asked for a break')).length, 2);
});

test('five taps at the same moment grow exactly one flower', async () => {
  await resetChildData();
  const results = await Promise.all(Array.from({ length: 5 }, () => send({ type: 'need_space' })));
  assert.ok(results.every((r) => r.status === 201));
  assert.equal(results.filter((r) => r.body.new_achievement).length, 1);
  assert.equal((await flowers('Asked for space')).length, 1);
});

test('the same client_id twice is 409 with the existing id; nothing is saved twice', async () => {
  await resetChildData();
  const body = { type: 'stop', client_id: 'tablet-7' };
  const first = await send(body);
  const second = await send(body);
  assert.equal(first.status, 201);
  assert.equal(second.status, 409);
  assert.equal(second.body.details.existing_id, first.body.id);
  assert.equal((await query('SELECT count(*)::int AS n FROM child_events WHERE child_id = $1', [CHILD])).rows[0].n, 1);
  assert.equal((await flowers('Said stop')).length, 1);
});

test('invalid child events are 422 (no audio, no unknown fields, no step of another child)', async () => {
  const bad = [
    {},
    { type: 'angry' },
    { type: 'help', input_method: 'audio' },
    { type: 'help', audio: 'base64...' }, // unknown field: audio is never accepted
    { type: 'help', said_word: 'x'.repeat(101) },
    { type: 'help', occurred_at: new Date(Date.now() + 3600e3).toISOString() },
    { type: 'help', routine_step_id: MAYA_STEP },
    { type: 'help', routine_step_id: 'not-a-uuid' },
  ];
  for (const body of bad) assert.equal((await send(body)).status, 422, JSON.stringify(body));
});

// ---------- GET child-events ----------

test('list child events: newest first, paged with a cursor, filtered by time', async () => {
  await resetChildData();
  const base = Date.now() - 10 * 60e3;
  for (let i = 0; i < 5; i++) await send({ type: 'yes', occurred_at: new Date(base + i * 60e3).toISOString() });

  const page1 = (await request(app).get(`${eventsUrl}?limit=2`).set(PARENT)).body;
  assert.equal(page1.items.length, 2);
  assert.ok(page1.next_cursor);
  const page2 = (await request(app).get(`${eventsUrl}?limit=2&cursor=${page1.next_cursor}`).set(PARENT)).body;
  const page3 = (await request(app).get(`${eventsUrl}?limit=2&cursor=${page2.next_cursor}`).set(PARENT)).body;
  const all = [...page1.items, ...page2.items, ...page3.items];
  assert.equal(all.length, 5);
  assert.equal(new Set(all.map((x) => x.id)).size, 5); // no item twice
  assert.equal(page3.next_cursor, null);
  const times = all.map((x) => new Date(x.occurred_at).getTime());
  assert.deepEqual(times, [...times].sort((a, b) => b - a)); // newest first

  const from = new Date(base + 2.5 * 60e3).toISOString();
  const recent = (await request(app).get(`${eventsUrl}?from=${encodeURIComponent(from)}`).set(PARENT)).body;
  assert.equal(recent.items.length, 2);
});

test('list child events: 422 for bad paging, 403 for a therapist without consent, 404 unlinked', async () => {
  assert.equal((await request(app).get(`${eventsUrl}?limit=0`).set(PARENT)).status, 422);
  assert.equal((await request(app).get(`${eventsUrl}?limit=101`).set(PARENT)).status, 422);
  assert.equal((await request(app).get(`${eventsUrl}?cursor=garbage`).set(PARENT)).status, 422);
  assert.equal((await request(app).get(`${eventsUrl}?from=2026-12-01T00:00:00Z&to=2026-11-01T00:00:00Z`).set(PARENT)).status, 422);
  assert.equal((await request(app).get(eventsUrl).set(THERAPIST)).status, 403);
  assert.equal((await request(app).get(eventsUrl).set(OTHER_PARENT)).status, 404);
});

// ---------- GET achievements (the garden) ----------

test('the garden lists flowers oldest first, with no scores or counts', async () => {
  await resetChildData();
  await send({ type: 'help', occurred_at: new Date(Date.now() - 26 * 3600e3).toISOString() });
  await send({ type: 'liked_it' });
  const r = await request(app).get(gardenUrl).set(PARENT);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.map((f) => f.label), ['Asked for help', 'Found something I like']);
  for (const f of r.body) assert.deepEqual(Object.keys(f).sort(), ['achieved_at', 'id', 'kind', 'label']);
});

test('a hidden garden returns an empty list; the flowers are kept', async () => {
  await query('UPDATE accessibility_profiles SET show_garden = false WHERE child_id = $1', [CHILD]);
  try {
    assert.deepEqual((await request(app).get(gardenUrl).set(PARENT)).body, []);
  } finally {
    await query('UPDATE accessibility_profiles SET show_garden = true WHERE child_id = $1', [CHILD]);
  }
  assert.ok((await request(app).get(gardenUrl).set(PARENT)).body.length > 0);
});

test('the garden: parents only (403 therapist), 404 for an unlinked parent, 401 without a token', async () => {
  assert.equal((await request(app).get(gardenUrl).set(THERAPIST)).status, 403);
  assert.equal((await request(app).get(gardenUrl).set(OTHER_PARENT)).status, 404);
  assert.equal((await request(app).get(gardenUrl)).status, 401);
});
