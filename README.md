# G-NOVA Home - one implemented API

**Implemented endpoints:** `POST /api/v1/children/{childId}/activity-logs`
(the parent quick log, including "not today"), `GET /api/v1/evidence/{evidenceId}`, and for Nova
`GET`/`PUT /api/v1/children/{childId}/avatar` and `GET /api/v1/children/{childId}/avatar/phrase-pack`.
Synthetic data only.

Child Mode code layout: shared helpers (errors, login, access checks) in `backend/http.js`,
one file per feature in `backend/routes/` (e.g. `routes/nova.js`), tests next to them (`nova.test.js`).

* `backend/`  Node.js + Express. All logic is in `server.js`; API description in `openapi.yaml`; tests in `server.test.js`.
  Database: `db.js` (connection), `db/schema.sql` (Child Mode tables), `db/seed.sql` (synthetic demo data).
* `frontend/` React (Vite). One screen in `src/App.jsx` that calls the endpoint.

## Database (PostgreSQL on Neon)

There are two databases (Neon branches): **main** for running the app and demos, and **test**, which
`npm test` uses, so tests can write data without filling the demo database.

1. Create `backend/.env` (never commit it) with two lines:
   ```
   DATABASE_URL=postgresql://...        # Neon main branch
   DATABASE_URL_TEST=postgresql://...   # Neon test branch (Neon console > Branches > Create branch)
   ```
2. Create the tables and the demo data (safe to run again):
   ```bash
   cd backend
   npm install
   npm run db:setup        # main branch: db:schema + db:seed
   npm run db:setup:test   # test branch: the same, needed after schema changes
   ```
`npm test` refuses to run if `DATABASE_URL_TEST` is missing or is the same as `DATABASE_URL`.

The seed uses the same ids as the demo tokens: child Maya `11111111-1111-4111-8111-111111111111`,
Dad (`demo-parent-token`, linked), Lina (`demo-therapist-token`, linked) and an unlinked parent
(`demo-other-parent-token`). It also adds two morning routines, 16 approved Nova phrases (+1 draft) and two garden flowers.

The Child Mode and Nova endpoints are in `openapi.yaml` marked **(planned)**: that is the contract the
frontend and backend build against. They are not implemented yet.

## Run

Terminal 1:
```bash
cd backend
npm install
npm run db:setup   # first time only
npm start
```
Terminal 2:
```bash
cd frontend
npm install
npm run dev
```

* App: http://localhost:5173
* Swagger UI: http://localhost:8000/docs . Click **Authorize**, paste `demo-parent-token`,
  open the POST, **Try it out**, child id `11111111-1111-4111-8111-111111111111`.

Example body:
```json
{ "occurrence": "not_today", "not_today_reason": "rushed morning" }
```

Demo tokens: `demo-parent-token`, `demo-therapist-token` (403), `demo-other-parent-token` (404).

## Test
```bash
cd backend
npm test
```

## What the endpoint does
1. 401 if there is no valid token.
2. 403 if the caller is not a parent.
3. 404 if the child is not linked to this parent.
4. 422 if the body is invalid. Only `occurrence` is required, so "not today" is a valid answer.
5. 409 if the same `client_id` was already sent (safe retries).
6. 201 and a saved evidence entry with `source_type = parent`; the submitted content is kept unchanged in `original_content`.

## Child Mode: the child's voice and the garden
* `POST /api/v1/children/{childId}/child-events`: Maya's answer or action with Nova (help, break, stop, yes,
  not_yet, dont_want, liked_it, okay, not_for_me, good, tired, too_loud, need_space), by voice or tap.
  Only the matched word is stored, never audio. Safe retries with `client_id` (409).
* `GET /api/v1/children/{childId}/child-events`: newest first, paged with `next_cursor`.
* `GET /api/v1/children/{childId}/achievements`: the garden. Speaking up, feelings, "I liked it" and done grow a
  flower, at most one per kind of moment per day; no scores or streaks. A hidden garden returns an empty list.

## Child Mode: the parent gate
* `PUT /api/v1/me/parent-gate/pin`: set or change the PIN (4 to 8 digits, stored only as a hash; easy PINs such
  as 1111 or 1234 are refused).
* `POST /api/v1/me/parent-gate/verify`: a right PIN returns a `gate_token` (5 minutes) to leave Child Mode.
  A wrong PIN is `verified: false`; after 5 wrong PINs the gate locks for 5 minutes.
  Optional: set `GATE_TOKEN_SECRET` in `backend/.env` so gate tokens survive a server restart.

## Nova: the phrase library (therapist)
* `GET /api/v1/avatar-phrases`: list (filters `status`, `trigger`, `language`; paged with `next_cursor`).
* `POST /api/v1/avatar-phrases`: a new phrase, always a draft (at most 5 answer words).
* `POST /api/v1/avatar-phrases/{phraseId}/approve` and `/retire`: draft -> approved -> retired. Only approved
  phrases reach a child's phrase pack. Swagger: authorize with `demo-therapist-token`.

## Simplified for now
Login uses fixed demo tokens; the user and the child links behind them are read from the database.
Activity logs and the audit trail are still kept in memory (lost on restart), because their tables are not part of
the Child Mode schema yet. Tests read the seeded users from the test branch, so run `npm run db:setup:test` once before `npm test`.
Next steps: the Child Mode endpoints, then JWT login.
One validation rule is a team decision, not from the product brief: when `occurrence` is `not_today` or
`no_opportunity`, `participation` cannot be `independent` or `with_help`.
