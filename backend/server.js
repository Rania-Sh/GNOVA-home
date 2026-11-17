// G-NOVA Home - the ONE implemented API:
//   POST /api/v1/children/:childId/activity-logs   (parent quick log, includes "not today")
// Synthetic data only. Data lives in memory and is lost when the server restarts.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from 'cors';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yaml';
import { z } from 'zod';

// ---------- demo data ----------
export const DEMO_CHILD_ID = '11111111-1111-4111-8111-111111111111';
const PARENT_ID = '22222222-2222-4222-8222-222222222222';
const THERAPIST_ID = '33333333-3333-4333-8333-333333333333';
const OTHER_PARENT_ID = '44444444-4444-4444-8444-444444444444';

// Demo login: the real system will use JWT (POST /auth/login). A Map, so "__proto__" can never match.
const TOKENS = new Map([
  ['demo-parent-token', { id: PARENT_ID, role: 'parent' }],
  ['demo-therapist-token', { id: THERAPIST_ID, role: 'therapist' }],
  ['demo-other-parent-token', { id: OTHER_PARENT_ID, role: 'parent' }], // not linked to the child
]);
// user id -> children the user is linked to
const LINKS = new Map([
  [PARENT_ID, new Set([DEMO_CHILD_ID])],
  [THERAPIST_ID, new Set([DEMO_CHILD_ID])],
  [OTHER_PARENT_ID, new Set()],
]);

const logs = new Map(); // id -> saved entry
const clientIds = new Map(); // `${childId}:${clientId}` -> id
export function resetData() {
  logs.clear();
  clientIds.clear();
}

// ---------- validation (matches ActivityLogCreate in openapi.yaml) ----------
const ActivityLogCreate = z
  .object({
    mission_assignment_id: z.string().uuid().nullable().optional(),
    occurrence: z.enum(['happened', 'tried_and_stopped', 'not_today', 'no_opportunity']),
    participation: z.enum(['independent', 'with_help', 'not_observed', 'child_declined']).nullable().optional(),
    comfort: z.enum(['comfortable', 'mixed', 'distressed', 'not_sure']).nullable().optional(),
    context: z.array(z.enum(['typical_day', 'tired', 'routine_change', 'noisy_environment', 'other'])).default([]),
    not_today_reason: z.string().max(200).nullable().optional(),
    note: z.string().max(500).nullable().optional(), // one optional sentence
    occurred_at: z.string().datetime({ offset: true }).nullable().optional(),
    client_id: z.string().max(100).nullable().optional(), // idempotency key (offline sync)
  })
  .superRefine((v, ctx) => {
    // Team rule (not in the product brief): if nothing happened, participation can't be independent / with_help.
    if (['not_today', 'no_opportunity'].includes(v.occurrence) && ['independent', 'with_help'].includes(v.participation)) {
      ctx.addIssue({ code: 'custom', path: ['participation'], message: "participation can't be 'independent' or 'with_help' when nothing happened" });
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

// ---------- app ----------
export function createApp() {
  const app = express();
  app.use(cors({ origin: ['http://localhost:5173'] }));
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  // Swagger UI for the one implemented endpoint: http://localhost:8000/docs
  const spec = YAML.parse(readFileSync(fileURLToPath(new URL('./openapi.yaml', import.meta.url)), 'utf8'));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(spec));

  app.post('/api/v1/children/:childId/activity-logs', (req, res) => {
    // 1. who is calling?
    const [scheme, token] = (req.get('authorization') || '').split(' ');
    const user = scheme?.toLowerCase() === 'bearer' ? TOKENS.get(token) : undefined;
    if (!user) throw new ApiError(401, 'unauthorized', 'Missing or invalid token');
    // 2. parents only
    if (user.role !== 'parent') throw new ApiError(403, 'forbidden', `Role '${user.role}' is not allowed to do this`);
    // 3. only a child linked to this parent (404, not 403, so we don't reveal the child exists)
    const childId = parse(z.string().uuid(), req.params.childId);
    if (!LINKS.get(user.id)?.has(childId)) throw new ApiError(404, 'not_found', 'Child not found');
    // 4. valid body ("not today" is a valid answer: only `occurrence` is required)
    const body = parse(ActivityLogCreate, req.body ?? {});
    // 5. same client_id twice -> 409 (safe retries from the phone)
    if (body.client_id) {
      const existing = clientIds.get(`${childId}:${body.client_id}`);
      if (existing) throw new ApiError(409, 'duplicate_client_id', 'This log was already received', { existing_id: existing });
    }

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
      // exactly what the parent submitted (empty fields left out)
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
    res.status(201).json(entry);
  });

  app.use((req, res) => res.status(404).json({ code: 'not_found', message: 'Route not found', details: {} }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ApiError) return res.status(err.status).json({ code: err.code, message: err.message, details: err.details });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ code: 'bad_request', message: 'Request body is not valid JSON', details: {} });
    console.error(err);
    res.status(500).json({ code: 'internal_error', message: 'Unexpected error', details: {} });
  });
  return app;
}

// Start listening only when run directly (npm start), not when imported by the tests.
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = process.env.PORT || 8000;
  createApp().listen(port, () => {
    console.log(`API:        http://localhost:${port}/health`);
    console.log(`Swagger UI: http://localhost:${port}/docs`);
  });
}
