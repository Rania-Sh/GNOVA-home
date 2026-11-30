// Tests for the parent gate (leaving Child Mode). Run on the Neon test branch (npm test).
// Uses Dad's account and puts his gate settings back at the end.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import request from 'supertest';
import { pool, query } from './db.js';
import { DEMO_IDS } from './http.js';
import { MAX_FAILED_ATTEMPTS, createGateToken, verifyGateToken } from './routes/parentGate.js';
import { createApp } from './server.js';

const app = createApp();
const PARENT = { Authorization: 'Bearer demo-parent-token' };
const THERAPIST = { Authorization: 'Bearer demo-therapist-token' };

const setPin = (pin, headers = PARENT) => request(app).put('/api/v1/me/parent-gate/pin').set(headers).send({ pin });
const verify = (pin, headers = PARENT) => request(app).post('/api/v1/me/parent-gate/verify').set(headers).send({ pin });
const clearGate = () => query(
  'UPDATE users SET parent_gate_pin_hash = NULL, parent_gate_failed_attempts = 0, parent_gate_locked_until = NULL WHERE id = $1',
  [DEMO_IDS.parent],
);

before(clearGate);
after(async () => {
  await clearGate();
  await pool.end();
});

test('parent gate: 401 without a token, 403 for a therapist', async () => {
  assert.equal((await request(app).put('/api/v1/me/parent-gate/pin').send({ pin: '2580' })).status, 401);
  assert.equal((await request(app).post('/api/v1/me/parent-gate/verify').send({ pin: '2580' })).status, 401);
  assert.equal((await setPin('2580', THERAPIST)).status, 403);
  assert.equal((await verify('2580', THERAPIST)).status, 403);
});

test('verify before any PIN is set is 409 pin_not_set', async () => {
  await clearGate();
  const r = await verify('2580');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'pin_not_set');
});

test('invalid or easy-to-guess PINs are refused (422)', async () => {
  for (const pin of ['12', '123456789', 'abcd', '12a4', '', 2580, '1111', '000000', '1234', '4321', '7890', '0987']) {
    const r = await setPin(pin);
    assert.equal(r.status, 422, `pin ${JSON.stringify(pin)}`);
  }
  assert.equal((await request(app).put('/api/v1/me/parent-gate/pin').set(PARENT).send({ pin: '2580', old: 'x' })).status, 422);
});

test('the PIN is stored only as a hash', async () => {
  assert.equal((await setPin('2580')).status, 204);
  const { rows: [u] } = await query('SELECT parent_gate_pin_hash FROM users WHERE id = $1', [DEMO_IDS.parent]);
  assert.match(u.parent_gate_pin_hash, /^scrypt\$/);
  assert.ok(!u.parent_gate_pin_hash.includes('2580'));
});

test('the right PIN gives a gate token for this parent; a wrong PIN is verified=false, not an error', async () => {
  await setPin('2580');
  const ok = await verify('2580');
  assert.equal(ok.status, 200);
  assert.equal(ok.body.verified, true);
  assert.equal(verifyGateToken(ok.body.gate_token), DEMO_IDS.parent);

  const wrong = await verify('9999');
  assert.equal(wrong.status, 200);
  assert.deepEqual(wrong.body, { verified: false });
});

test('gate tokens: a changed or expired token is refused', () => {
  const token = createGateToken(DEMO_IDS.parent);
  const [payload, signature] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: DEMO_IDS.therapist, exp: 9999999999 })).toString('base64url');
  assert.equal(verifyGateToken(`${forged}.${signature}`), null);
  assert.equal(verifyGateToken(`${payload}.x${signature.slice(1)}`), null);
  assert.equal(verifyGateToken(createGateToken(DEMO_IDS.parent, -1)), null);
  assert.equal(verifyGateToken('garbage'), null);
  assert.equal(verifyGateToken(undefined), null);
});

test(`after ${MAX_FAILED_ATTEMPTS} wrong PINs the gate locks; even the right PIN waits until it opens again`, async () => {
  await setPin('2580');
  for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) assert.deepEqual((await verify('9999')).body, { verified: false });
  const fifth = await verify('9999');
  assert.equal(fifth.body.verified, false);
  assert.ok(new Date(fifth.body.locked_until) > new Date());

  const whileLocked = await verify('2580');
  assert.equal(whileLocked.body.verified, false);
  assert.ok(whileLocked.body.locked_until);
  assert.equal(whileLocked.body.gate_token, undefined);

  // the lock ends (move it into the past instead of waiting 5 minutes)
  await query("UPDATE users SET parent_gate_locked_until = now() - interval '1 second' WHERE id = $1", [DEMO_IDS.parent]);
  const open = await verify('2580');
  assert.equal(open.body.verified, true);
  const { rows: [u] } = await query('SELECT parent_gate_failed_attempts, parent_gate_locked_until FROM users WHERE id = $1', [DEMO_IDS.parent]);
  assert.deepEqual(u, { parent_gate_failed_attempts: 0, parent_gate_locked_until: null });
});

test('a right PIN resets the count of wrong ones', async () => {
  await setPin('2580');
  for (let i = 1; i < MAX_FAILED_ATTEMPTS; i++) await verify('9999');
  assert.equal((await verify('2580')).body.verified, true);
  assert.deepEqual((await verify('9999')).body, { verified: false }); // counting starts again, no lock
});

test('changing the PIN: the old one stops working and any lock is lifted', async () => {
  await setPin('2580');
  await query("UPDATE users SET parent_gate_locked_until = now() + interval '5 minutes' WHERE id = $1", [DEMO_IDS.parent]);
  assert.equal((await setPin('147036')).status, 204);
  assert.equal((await verify('2580')).body.verified, false);
  assert.equal((await verify('147036')).body.verified, true);
});
