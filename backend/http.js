// Shared HTTP helpers used by every route file: errors, validation, login and access checks.
import { findUserById, isLinkedToChild } from './db.js';

// ---------- demo login (same ids as db/seed.sql) ----------
export const DEMO_CHILD_ID = '11111111-1111-4111-8111-111111111111';
export const DEMO_IDS = {
  parent: '22222222-2222-4222-8222-222222222222',
  therapist: '33333333-3333-4333-8333-333333333333',
  otherParent: '44444444-4444-4444-8444-444444444444',
};

// token -> user id. The user's role is read from the users table.
// The real system will use JWT (POST /auth/login). A Map, so "__proto__" can never match.
const TOKENS = new Map([
  ['demo-parent-token', DEMO_IDS.parent],
  ['demo-therapist-token', DEMO_IDS.therapist],
  ['demo-other-parent-token', DEMO_IDS.otherParent], // not linked to the child
]);

// ---------- errors: one format { code, message, details } ----------
export class ApiError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

// Validate with a zod schema; any problem -> 422 with details.errors [{loc, message, type}]
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const errors = r.error.issues.map((i) => ({ loc: i.path.map(String), message: i.message, type: i.code }));
    throw new ApiError(422, 'validation_error', 'Invalid request', { errors });
  }
  return r.data;
}

// ---------- access checks ----------
export async function authenticate(req) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  const userId = scheme?.toLowerCase() === 'bearer' ? TOKENS.get(token) : undefined;
  const user = userId ? await findUserById(userId) : null;
  if (!user) throw new ApiError(401, 'unauthorized', 'Missing or invalid token');
  return user;
}

export function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) throw new ApiError(403, 'forbidden', `Role '${user.role}' is not allowed to do this`);
}

// 404 (not 403) for a child that is not linked, so we don't reveal the child exists
export async function requireChildAccess(user, childId) {
  if (!(await isLinkedToChild(user.id, childId))) throw new ApiError(404, 'not_found', 'Child not found');
}

// Express 4 does not catch errors from async handlers: pass them on to the error handler.
export const asyncRoute = (fn) => (req, res, next) => fn(req, res, next).catch(next);
