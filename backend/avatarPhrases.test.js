// Tests for Nova's phrase library (therapist). Run on the Neon test branch (npm test).
// Test phrases are in Hebrew ('he') and start with "TEST", so they never change the en / ar phrase packs that
// nova.test.js checks at the same time. They are deleted at the end.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { pool, query } from './db.js';
import { DEMO_CHILD_ID, DEMO_IDS } from './http.js';
import { createApp } from './server.js';

const app = createApp();
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };

const deleteTestPhrases = () => query("DELETE FROM avatar_phrases WHERE language = 'he' AND text LIKE 'TEST%'");
const phrase = (over = {}) => ({
  category: 'help_offer',
  trigger: 'need_help',
  language: 'he',
  reading_level: 'pre_reader',
  text: 'TEST רוצה עזרה?',
  expected_words: [{ word: 'כן', picture: 'check', action: 'yes' }, { word: 'לא', picture: 'cross', action: 'custom' }],
  ...over,
});
const create = (body = phrase(), headers = THERAPIST) => request(app).post('/api/v1/avatar-phrases').set(headers).send(body);
const approve = (id, headers = THERAPIST) => request(app).post(`/api/v1/avatar-phrases/${id}/approve`).set(headers);
const retire = (id, headers = THERAPIST) => request(app).post(`/api/v1/avatar-phrases/${id}/retire`).set(headers);
const hebrewPack = async () => (await request(app).get(`/api/v1/children/${DEMO_CHILD_ID}/avatar/phrase-pack?language=he`).set(PARENT)).body;

before(deleteTestPhrases);
after(async () => {
  await deleteTestPhrases();
  await pool.end();
});

test('the phrase library is for therapists: 401 without a token, 403 for a parent', async () => {
  assert.equal((await request(app).get('/api/v1/avatar-phrases')).status, 401);
  assert.equal((await request(app).get('/api/v1/avatar-phrases').set(PARENT)).status, 403);
  assert.equal((await create(phrase(), PARENT)).status, 403);
  const id = (await create()).body.id;
  assert.equal((await approve(id, PARENT)).status, 403);
  assert.equal((await retire(id, PARENT)).status, 403);
});

test('a new phrase is always a draft, written by the therapist', async () => {
  const r = await create();
  assert.equal(r.status, 201);
  assert.equal(r.body.status, 'draft');
  assert.equal(r.body.version, 1);
  assert.equal(r.body.approved_by, null);
  assert.deepEqual(r.body.expected_words.map((w) => w.action), ['yes', 'custom']);
  const { rows: [row] } = await query('SELECT created_by FROM avatar_phrases WHERE id = $1', [r.body.id]);
  assert.equal(row.created_by, DEMO_IDS.therapist);
});

test('invalid phrases are 422 (at most 5 answer words, each once; no unknown fields)', async () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ word: `w${i}`, action: 'custom' }));
  const bad = [
    phrase({ expected_words: six }),
    phrase({ expected_words: [{ word: 'Yes', action: 'yes' }, { word: 'yes', action: 'yes' }] }),
    phrase({ expected_words: [{ word: 'Yes', action: 'maybe' }] }),
    phrase({ expected_words: [{ word: '', action: 'yes' }] }),
    phrase({ text: '' }),
    phrase({ text: 'x'.repeat(301) }),
    phrase({ trigger: 'whenever' }),
    phrase({ language: 'fr' }),
    phrase({ status: 'approved' }), // a phrase cannot be created already approved
    { ...phrase(), score: 1 },
  ];
  for (const body of bad) assert.equal((await create(body)).status, 422, JSON.stringify(body).slice(0, 80));
});

test('approve: draft -> approved, recording who approved it; only then it reaches the phrase pack', async () => {
  const draft = (await create(phrase({ text: 'TEST מאושר' }))).body;
  assert.ok(!(await hebrewPack()).phrases.some((p) => p.id === draft.id), 'a draft never reaches a child');

  const r = await approve(draft.id);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'approved');
  assert.equal(r.body.approved_by, DEMO_IDS.therapist);
  assert.ok(r.body.approved_at);
  assert.ok((await hebrewPack()).phrases.some((p) => p.id === draft.id));
});

test('retire: the phrase leaves the phrase pack', async () => {
  const id = (await create(phrase({ text: 'TEST יפרוש' }))).body.id;
  await approve(id);
  const r = await retire(id);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'retired');
  assert.ok(!(await hebrewPack()).phrases.some((p) => p.id === id));
  const { rows: [row] } = await query('SELECT retired_at FROM avatar_phrases WHERE id = $1', [id]);
  assert.ok(row.retired_at);
});

test('status only moves forward: approving twice, approving a retired phrase or retiring twice is 409', async () => {
  const id = (await create()).body.id;
  assert.equal((await approve(id)).status, 200);
  const twice = await approve(id);
  assert.equal(twice.status, 409);
  assert.equal(twice.body.code, 'invalid_status');
  assert.equal((await retire(id)).status, 200);
  assert.equal((await retire(id)).status, 409);
  assert.equal((await approve(id)).status, 409);

  const draft = (await create()).body.id;
  assert.equal((await retire(draft)).status, 200); // a draft can be retired without approval
});

test('two approvals at the same moment: exactly one succeeds', async () => {
  const id = (await create()).body.id;
  const results = await Promise.all([approve(id), approve(id), approve(id)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
});

test('approve / retire: 404 for an unknown phrase, 422 for a bad id', async () => {
  assert.equal((await approve('99999999-9999-4999-8999-999999999999')).status, 404);
  assert.equal((await retire('99999999-9999-4999-8999-999999999999')).status, 404);
  assert.equal((await approve('nope')).status, 422);
});

test('list: filters by status, trigger and language; newest first; paged with a cursor', async () => {
  await deleteTestPhrases();
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await create(phrase({ text: `TEST ${i}`, trigger: 'skip' }))).body.id);
  await approve(ids[0]);

  const drafts = (await request(app).get('/api/v1/avatar-phrases?language=he&trigger=skip&status=draft').set(THERAPIST)).body;
  assert.deepEqual(drafts.items.map((p) => p.id), [ids[2], ids[1]]); // newest first
  assert.ok(drafts.items.every((p) => !('created_at' in p)));

  const page1 = (await request(app).get('/api/v1/avatar-phrases?language=he&trigger=skip&limit=2').set(THERAPIST)).body;
  const page2 = (await request(app).get(`/api/v1/avatar-phrases?language=he&trigger=skip&limit=2&cursor=${page1.next_cursor}`).set(THERAPIST)).body;
  assert.deepEqual([...page1.items, ...page2.items].map((p) => p.id), [ids[2], ids[1], ids[0]]);
  assert.equal(page2.next_cursor, null);

  assert.equal((await request(app).get('/api/v1/avatar-phrases?status=deleted').set(THERAPIST)).status, 422);
  assert.equal((await request(app).get('/api/v1/avatar-phrases?cursor=nope').set(THERAPIST)).status, 422);
});
