// Tests for Nova (spec 3.11): GET/PUT /children/:childId/avatar, GET /children/:childId/avatar/phrase-pack
// Run on the Neon test branch (npm test). Seed data: npm run db:setup:test.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { pool, query } from './db.js';
import { DEMO_CHILD_ID, DEMO_IDS } from './http.js';
import { DEFAULT_AVATAR } from './routes/nova.js';
import { createApp } from './server.js';

const app = createApp();
const AVATAR_URL = `/api/v1/children/${DEMO_CHILD_ID}/avatar`;
const PACK_URL = `/api/v1/children/${DEMO_CHILD_ID}/avatar/phrase-pack`;
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };
const OTHER_PARENT = { Authorization: 'Bearer demo-other-parent-token' };

// Maya's Nova settings as in db/seed.sql, put back after the tests that change them.
const SEEDED = { ...DEFAULT_AVATAR };
// A second child, linked to Dad, with no Nova settings row: created here and removed at the end.
const NEW_CHILD_ID = '11111111-1111-4111-8111-0000000000aa';

before(async () => {
  await query('DELETE FROM children WHERE id = $1', [NEW_CHILD_ID]);
  await query("INSERT INTO children (id, display_name) VALUES ($1, 'Test child')", [NEW_CHILD_ID]);
  await query("INSERT INTO child_links (child_id, user_id, relationship) VALUES ($1, $2, 'primary_guardian')", [NEW_CHILD_ID, DEMO_IDS.parent]);
});

after(async () => {
  await query('DELETE FROM children WHERE id = $1', [NEW_CHILD_ID]); // cascades to links and settings
  await query(
    `UPDATE avatar_settings SET enabled = $2, name = $3, show_text = $4, speak_phrases = $5, animation_level = $6,
            voice_input_enabled = $7, talk_speed = $8, updated_by = $9 WHERE child_id = $1`,
    [DEMO_CHILD_ID, SEEDED.enabled, SEEDED.name, SEEDED.show_text, SEEDED.speak_phrases, SEEDED.animation_level,
      SEEDED.voice_input_enabled, SEEDED.talk_speed, DEMO_IDS.parent],
  );
  await pool.end();
});

// ---------- access (same rules for all three endpoints) ----------

test('Nova endpoints: 401 without a token, 403 for a therapist, 404 for an unlinked parent, 422 for a bad id', async () => {
  for (const url of [AVATAR_URL, PACK_URL]) {
    assert.equal((await request(app).get(url)).status, 401, url);
    assert.equal((await request(app).get(url).set(THERAPIST)).status, 403, url);
    assert.equal((await request(app).get(url).set(OTHER_PARENT)).status, 404, url);
  }
  assert.equal((await request(app).put(AVATAR_URL).send({ talk_speed: 'slow' })).status, 401);
  assert.equal((await request(app).put(AVATAR_URL).set(THERAPIST).send({ talk_speed: 'slow' })).status, 403);
  assert.equal((await request(app).put(AVATAR_URL).set(OTHER_PARENT).send({ talk_speed: 'slow' })).status, 404);
  assert.equal((await request(app).get('/api/v1/children/not-a-uuid/avatar').set(PARENT)).status, 422);
});

test('an unlinked parent gets the same 404 as for a child that does not exist', async () => {
  const unlinked = await request(app).get(AVATAR_URL).set(OTHER_PARENT);
  const unknown = await request(app).get('/api/v1/children/99999999-9999-4999-8999-999999999999/avatar').set(PARENT);
  assert.equal(unknown.status, 404);
  assert.deepEqual(unlinked.body, unknown.body);
});

// ---------- GET /avatar ----------

test('GET avatar returns the child\'s Nova settings', async () => {
  const r = await request(app).get(AVATAR_URL).set(PARENT);
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(r.body).sort(), Object.keys(DEFAULT_AVATAR).sort()); // nothing internal leaks out
  assert.equal(r.body.character, 'nova');
  assert.equal(r.body.name, 'Nova');
});

test('GET avatar for a child with no settings yet returns the defaults', async () => {
  const r = await request(app).get(`/api/v1/children/${NEW_CHILD_ID}/avatar`).set(PARENT);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, DEFAULT_AVATAR);
});

// ---------- PUT /avatar ----------

test('PUT avatar changes only the fields sent and keeps the rest', async () => {
  const r = await request(app).put(AVATAR_URL).set(PARENT).send({ talk_speed: 'slow', voice_input_enabled: false });
  assert.equal(r.status, 200);
  assert.equal(r.body.talk_speed, 'slow');
  assert.equal(r.body.voice_input_enabled, false);
  assert.equal(r.body.show_text, true); // not sent, unchanged

  const again = await request(app).get(AVATAR_URL).set(PARENT); // saved, not just echoed
  assert.equal(again.body.talk_speed, 'slow');
  assert.equal(again.body.voice_input_enabled, false);
});

test('PUT avatar creates the settings row for a child that had none', async () => {
  const r = await request(app).put(`/api/v1/children/${NEW_CHILD_ID}/avatar`).set(PARENT).send({ animation_level: 'low' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ...DEFAULT_AVATAR, animation_level: 'low' });
  const { rows } = await query('SELECT updated_by FROM avatar_settings WHERE child_id = $1', [NEW_CHILD_ID]);
  assert.equal(rows[0].updated_by, DEMO_IDS.parent);
});

test('PUT avatar rejects invalid values and unknown fields (422)', async () => {
  const bad = [
    { talk_speed: 'fast' },
    { animation_level: 'max' },
    { enabled: 'yes' },
    { name: '' },
    { name: 'x'.repeat(31) },
    { character: 'robot' }, // Nova is the only character
    { streaks: true }, // unknown field
  ];
  for (const body of bad) {
    const r = await request(app).put(AVATAR_URL).set(PARENT).send(body);
    assert.equal(r.status, 422, JSON.stringify(body));
    assert.equal(r.body.code, 'validation_error');
  }
});

test('PUT avatar with broken JSON is 400', async () => {
  const r = await request(app).put(AVATAR_URL).set(PARENT).set('Content-Type', 'application/json').send('{bad');
  assert.equal(r.status, 400);
});

// ---------- GET /avatar/phrase-pack ----------

test('the phrase pack has only approved phrases, in the child\'s language by default', async () => {
  const r = await request(app).get(PACK_URL).set(PARENT);
  assert.equal(r.status, 200);
  assert.equal(r.body.child_id, DEMO_CHILD_ID);
  assert.equal(r.body.language, 'en'); // from Maya's accessibility profile
  assert.ok(Number.isInteger(r.body.version) && r.body.version > 0);
  assert.ok(r.body.phrases.length >= 10);
  for (const p of r.body.phrases) {
    assert.equal(p.status, 'approved');
    assert.equal(p.language, 'en');
    assert.ok(Array.isArray(p.expected_words) && p.expected_words.length <= 5);
  }
  // the seeded draft phrase must never reach the child
  assert.ok(!r.body.phrases.some((p) => p.id === 'bbbbbbbb-0000-4000-8000-000000000099'));
});

test('phrases list the words the child can answer with, each with a picture and an action', async () => {
  const r = await request(app).get(PACK_URL).set(PARENT);
  const start = r.body.phrases.find((p) => p.trigger === 'routine_start');
  assert.ok(start, 'a routine_start phrase');
  assert.deepEqual(start.expected_words.map((w) => w.action), ['yes', 'not_yet', 'dont_want']);
  assert.ok(start.expected_words.every((w) => w.word && w.picture));
});

test('the phrase pack rules never allow streaks or negative feedback', async () => {
  const { body } = await request(app).get(PACK_URL).set(PARENT);
  assert.equal(body.rules.allow_streaks, false);
  assert.equal(body.rules.allow_negative_feedback, false);
  assert.ok(Number.isInteger(body.rules.min_seconds_between_cues));
});

test('the phrase pack can be asked for in Arabic; an unknown language is 422', async () => {
  const ar = await request(app).get(`${PACK_URL}?language=ar`).set(PARENT);
  assert.equal(ar.status, 200);
  assert.equal(ar.body.language, 'ar');
  assert.ok(ar.body.phrases.length >= 2);
  assert.ok(ar.body.phrases.every((p) => p.language === 'ar'));

  assert.equal((await request(app).get(`${PACK_URL}?language=fr`).set(PARENT)).status, 422);
  assert.equal((await request(app).get(`${PACK_URL}?reading_level=expert`).set(PARENT)).status, 422);
});

test('a retired phrase leaves the pack and the pack version changes', async () => {
  const before1 = (await request(app).get(PACK_URL).set(PARENT)).body;
  const id = 'bbbbbbbb-0000-4000-8000-000000000014';
  await query("UPDATE avatar_phrases SET status = 'retired', retired_at = now() + interval '1 second' WHERE id = $1", [id]);
  try {
    const after1 = (await request(app).get(PACK_URL).set(PARENT)).body;
    assert.ok(!after1.phrases.some((p) => p.id === id));
    assert.notEqual(after1.version, before1.version);
  } finally {
    await query("UPDATE avatar_phrases SET status = 'approved', retired_at = NULL WHERE id = $1", [id]);
  }
});
