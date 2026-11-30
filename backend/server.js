// G-NOVA Home - implemented APIs:
//   POST /api/v1/children/:childId/activity-logs   (parent quick log, includes "not today")
//   GET  /api/v1/evidence/:evidenceId              (read a saved entry back)
// Synthetic data only.
// Users and child links come from the database (db/seed.sql). Activity logs and the audit trail are still
// kept in memory (lost on restart): their tables are not part of the Child Mode schema yet.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { z } from 'zod';
import { findUserById, isLinkedToChild } from './db.js';

// ---------- demo data (same ids as db/seed.sql) ----------
export const DEMO_CHILD_ID = '11111111-1111-4111-8111-111111111111';
const PARENT_ID = '22222222-2222-4222-8222-222222222222';
const THERAPIST_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_PARENT_ID = '44444444-4444-4444-8444-444444444444';

// Demo login: token -> user id. The user's role is read from the users table.
// The real system will use JWT (POST /auth/login). A Map, so "__proto__" can never match.
const TOKENS = new Map([
  ['demo-parent-token', PARENT_ID],
  ['demo-therapist-token', THERAPIST_ID],
  ['demo-other-parent-token', OTHER_PARENT_ID], // not linked to the child
]);

const logs = new Map(); // id -> saved entry
const clientIds = new Map(); // `${childId}:${clientId}` -> id
const audit = []; // who did what, when (brief 6.12 and 13.2: audit records)

export function resetData() {
  logs.clear();
  clientIds.clear();
  audit.length = 0;
}

// Read-only copy of the audit trail (used by the tests; a real system would store it in the database).
export function getAuditLog() {
  return audit.map((a) => ({ ...a }));
}

function recordAudit(user, action, entryId) {
  audit.push({ at: new Date().toISOString(), actor_id: user.id, actor_role: user.role, action, entry_id: entryId });
}

// ---------- validation (matches ActivityLogCreate in openapi.yaml) ----------
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000; // a phone clock may be a few minutes ahead

const ActivityLogCreate = z
  .object({
    mission_assignment_id: z.string().uuid().nullable().optional(),
    occurrence: z.enum(['happened', 'tried_and_stopped', 'not_today', 'no_opportunity']),
    participation: z.enum(['independent', 'with_help', 'not_observed', 'child_declined']).nullable().optional(),
    comfort: z.enum(['comfortable', 'mixed', 'distressed', 'not_sure']).nullable().optional(),
    // no default: we store only what the parent actually sent
    context: z.array(z.enum(['typical_day', 'tired', 'routine_change', 'noisy_environment', 'other'])).optional(),
    not_today_reason: z.string().max(200).nullable().optional(),
    note: z.string().max(500).nullable().optional(), // one optional sentence
    occurred_at: z.string().datetime({ offset: true }).nullable().optional(),
    client_id: z.string().max(100).nullable().optional(), // idempotency key (offline sync)
  })
  .strict() // unknown fields are rejected (422), never silently dropped
  .superRefine((v, ctx) => {
    // Team rule (not in the product brief): if nothing happened, participation can't be independent / with_help.
    if (['not_today', 'no_opportunity'].includes(v.occurrence) && ['independent', 'with_help'].includes(v.participation)) {
      ctx.addIssue({ code: 'custom', path: ['participation'], message: "participation can't be 'independent' or 'with_help' when nothing happened" });
    }
    // A "not today" reason only makes sense with occurrence = not_today.
    if (v.not_today_reason && v.occurrence !== 'not_today') {
      ctx.addIssue({ code: 'custom', path: ['not_today_reason'], message: "not_today_reason is only allowed when occurrence is 'not_today'" });
    }
    // A log can't describe something that hasn't happened yet.
    if (v.occurred_at && new Date(v.occurred_at).getTime() > Date.now() + MAX_CLOCK_SKEW_MS) {
      ctx.addIssue({ code: 'custom', path: ['occurred_at'], message: 'occurred_at cannot be in the future' });
    }
  });

// ---------- errors: one format { code, message, details } ----------
class ApiError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    Object.assign(this, { status, code, details });
  }
}

function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const errors = r.error.issues.map((i) => ({ loc: i.path.map(String), message: i.message, type: i.code }));
    throw new ApiError(422, 'validation_error', 'Invalid request', { errors });
  }
  return r.data;
}

// ---------- access checks (shared by the endpoints) ----------
async function authenticate(req) {
  const [scheme, token] = (req.get('authorization') || '').split(' ');
  const userId = scheme?.toLowerCase() === 'bearer' ? TOKENS.get(token) : undefined;
  const user = userId ? await findUserById(userId) : null;
  if (!user) throw new ApiError(401, 'unauthorized', 'Missing or invalid token');
  return user;
}
function requireRole(user, ...roles) {
  if (!roles.includes(user.role)) throw new ApiError(403, 'forbidden', `Role '${user.role}' is not allowed to do this`);
}
// 404 (not 403) for a child that is not linked, so we don't reveal the child exists
async function requireChildAccess(user, childId) {
  if (!(await isLinkedToChild(user.id, childId))) throw new ApiError(404, 'not_found', 'Child not found');
}

// Express 4 does not catch errors from async handlers: pass them on to the error handler.
const asyncRoute = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// ---------- app ----------
export function createApp() {
  const app = express();
  app.use(cors({ origin: ['http://localhost:5173'] }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // Swagger UI for the two implemented endpoints: http://localhost:8000/docs
  const spec = YAML.parse(readFileSync(fileURLToPath(new URL('./openapi.yaml', import.meta.url)), 'utf8'));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec, { swaggerOptions: { persistAuthorization: true } }));

  app.post('/api/v1/children/:childId/activity-logs', asyncRoute(async (req, res) => {
    // 1-3. who is calling? parents only, and only for a child linked to this parent
    const user = await authenticate(req);
    requireRole(user, 'parent');
    const childId = parse(z.string().uuid(), req.params.childId);
    await requireChildAccess(user, childId);
    // 4. valid body ("not today" is a valid answer: only `occurrence` is required)
    const body = parse(ActivityLogCreate, req.body ?? {});
    // 5. same client_id twice -> 409 with the existing id (the phone treats it as "already saved")
    if (body.client_id) {
      const existing = clientIds.get(`${childId}:${body.client_id}`);
      if (existing) throw new ApiError(409, 'duplicate_client_id', 'This log was already received', { existing_id: existing });
    }
    // Next step (not in this demo): check that mission_assignment_id belongs to this child,
    // and fill plan_version_id from that assignment (brief 7.1: plan/version linkage).

    const now = new Date().toISOString();
    const entry = {
      id: randomUUID(),
      child_id: childId,
      source_type: 'parent',
      reporter_id: user.id,
      kind: 'activity_log',
      mission_assignment_id: body.mission_assignment_id ?? null,
      plan_version_id: null,
      occurred_at: body.occurred_at ? new Date(body.occurred_at).toISOString() : now,
      created_at: now,
      // exactly what the parent submitted (empty fields left out; unknown fields are rejected above)
      original_content: Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null && v !== undefined)),
      structured_content: null,
      ai_transformation: null,
      certainty: 'reported',
      reviewed: false,
      reviewed_by: null,
      has_correction: false,
    };
    logs.set(entry.id, entry);
    if (body.client_id) clientIds.set(`${childId}:${body.client_id}`, entry.id);
    recordAudit(user, 'evidence.create', entry.id);
    res.status(201).json(entry);
  }));

  // GET /api/v1/evidence/:evidenceId - read a saved entry back (a parent or therapist linked to the child)
  // Next step (not in this demo, which has one parent): hide another caregiver's private `note`
  // unless they chose to share it (brief section 16: least privilege, no automatic sharing of private notes).
  app.get('/api/v1/evidence/:evidenceId', asyncRoute(async (req, res) => {
    const user = await authenticate(req);
    requireRole(user, 'parent', 'therapist');
    const evidenceId = parse(z.string().uuid(), req.params.evidenceId);
    const entry = logs.get(evidenceId);
    // Same 404 for "does not exist" and "not your child", so an unlinked user cannot tell which ids exist.
    if (!entry || !(await isLinkedToChild(user.id, entry.child_id))) {
      throw new ApiError(404, 'not_found', 'Evidence entry not found');
    }
    recordAudit(user, 'evidence.read', entry.id);
    res.json(entry);
  }));

  app.use((req, res) => res.status(404).json({ code: 'not_found', message: 'Route not found', details: {} }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) return res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ code: 'bad_request', message: 'Request body is not valid JSON', details: {} });
    if (err?.type === 'entity.too.large') return res.status(413).json({ code: 'payload_too_large', message: 'Request body is too large (max 100kb)', details: {} });
    console.error(err);
    res.status(500).json({ code: 'internal_error', message: 'Unexpected error', details: {} });
  });
  return app;
}

// Start listening only when run directly (npm start), not when imported by the tests.
// process.argv[1] can be undefined (e.g. `node -e` or some process managers), so check it first.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT || 8000;
  createApp().listen(port, () => {
    console.log(`API:        http://localhost:${port}/health`);
    console.log(`Swagger UI: http://localhost:${port}/docs`);
  });
}