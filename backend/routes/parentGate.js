// Parent gate: leaving Child Mode needs the parent's PIN (spec 3.2, brief section 12).
//   PUT  /me/parent-gate/pin      set or change the PIN                       (parent)
//   POST /me/parent-gate/verify   check the PIN; a right PIN gives a short-lived gate_token (parent)
//
// Rules:
//   * The PIN is 4 to 8 digits and is stored only as a salted scrypt hash, never in plain text.
//   * Team decision: PINs a child could guess easily (1111, 1234, 4321 ...) are refused.
//   * A wrong PIN is not an error: verify answers {verified: false}. After 5 wrong PINs in a row the gate is locked
//     for 5 minutes; while locked, every try answers {verified: false, locked_until} without checking the PIN.
//   * A right PIN resets the counter and returns gate_token, valid for 5 minutes, that allows leaving Child Mode.
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { ApiError, asyncRoute, authenticate, parse, requireRole } from '../http.js';

const scrypt = promisify(scryptCb);
export const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 5;
const GATE_TOKEN_SECONDS = 5 * 60;
// Signs gate tokens. Set GATE_TOKEN_SECRET in .env to keep tokens valid across restarts; otherwise a new random
// secret is made at start (old tokens then stop working, which is fine for minutes-long tokens).
const GATE_SECRET = process.env.GATE_TOKEN_SECRET || randomBytes(32).toString('hex');

// ---------- PIN hashing ----------
export async function hashPin(pin) {
  const salt = randomBytes(16);
  const hash = await scrypt(pin, salt, 32);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

async function pinMatches(pin, stored) {
  const [scheme, saltB64, hashB64] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(pin, Buffer.from(saltB64, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

// ---------- gate token: <payload>.<signature>, both base64url ----------
const sign = (data) => createHmac('sha256', GATE_SECRET).update(data).digest('base64url');

export function createGateToken(userId, seconds = GATE_TOKEN_SECONDS) {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + seconds })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

// The user id the token was made for, or null when it is wrong, changed or expired.
// For the endpoint(s) that will need proof that the parent passed the gate.
export function verifyGateToken(token) {
  const [payload, signature] = String(token ?? '').split('.');
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { sub, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof sub === 'string' && exp > Date.now() / 1000 ? sub : null;
  } catch {
    return null;
  }
}

// ---------- validation ----------
function easyToGuess(pin) {
  if (/^(\d)\1+$/.test(pin)) return true; // 1111, 000000
  const d = [...pin].map(Number);
  const up = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10); // 1234, 7890
  const down = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10); // 4321, 0987
  return up || down;
}

const PinBody = z.object({ pin: z.string().regex(/^[0-9]{4,8}$/, 'the PIN is 4 to 8 digits') }).strict();
const NewPinBody = PinBody.refine((v) => !easyToGuess(v.pin), { path: ['pin'], message: 'choose a PIN a child cannot guess easily' });

// ---------- routes ----------
export function parentGateRoutes() {
  const r = Router();

  r.put('/me/parent-gate/pin', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent');
    const { pin } = parse(NewPinBody, req.body ?? {});
    await query(
      `UPDATE users SET parent_gate_pin_hash = $2, parent_gate_failed_attempts = 0, parent_gate_locked_until = NULL
       WHERE id = $1`,
      [user.id, await hashPin(pin)],
    );
    res.status(204).end();
  }));

  r.post('/me/parent-gate/verify', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent');
    const { pin } = parse(PinBody, req.body ?? {});
    const { rows: [gate] } = await query(
      'SELECT parent_gate_pin_hash, parent_gate_locked_until FROM users WHERE id = $1', [user.id],
    );
    if (!gate.parent_gate_pin_hash) {
      throw new ApiError(409, 'pin_not_set', 'Set a parent-gate PIN first (PUT /me/parent-gate/pin)');
    }
    if (gate.parent_gate_locked_until && gate.parent_gate_locked_until > new Date()) {
      return res.json({ verified: false, locked_until: gate.parent_gate_locked_until });
    }

    if (await pinMatches(pin, gate.parent_gate_pin_hash)) {
      await query('UPDATE users SET parent_gate_failed_attempts = 0, parent_gate_locked_until = NULL WHERE id = $1', [user.id]);
      return res.json({ verified: true, gate_token: createGateToken(user.id) });
    }

    // Wrong PIN: count it in one statement, so tries at the same moment are all counted.
    const { rows: [after] } = await query(
      `UPDATE users SET
         parent_gate_failed_attempts = CASE WHEN parent_gate_failed_attempts + 1 >= $2 THEN 0 ELSE parent_gate_failed_attempts + 1 END,
         parent_gate_locked_until = CASE WHEN parent_gate_failed_attempts + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE NULL END
       WHERE id = $1
       RETURNING parent_gate_locked_until`,
      [user.id, MAX_FAILED_ATTEMPTS, LOCK_MINUTES],
    );
    res.json(after.parent_gate_locked_until ? { verified: false, locked_until: after.parent_gate_locked_until } : { verified: false });
  }));

  return r;
}
