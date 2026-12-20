
# G-NOVA Home

A home app for families of children on the autism spectrum. It has two sides:

- **Parent side:** a quick log where a parent records what happened ("it happened", "not today", how it went), saved as evidence that a therapist linked to the child can read.
- **Child Mode:** a calm screen the child uses with a friendly companion, **Nova** (a bunny): a visual morning routine ("My Day"), a way to say "help", "break" or "stop" at any time, feelings, a gentle progress garden, and a PIN-protected exit for grown-ups.

> **Synthetic data only.** Nothing in this repository is real data about a real child. Login uses fixed demo tokens (see below). Do not use it with real children's data until login, consent and the open items in [Known limits](#known-limits-and-roadmap) are done.

## Design rules built into the code

These come from the product spec and are enforced by the API and checked by tests:

- **No streaks, scores, rankings or negative feedback.** "Need help", "skip", "break" and "stop" are never recorded as failure. The garden celebrates trying and speaking up, one flower per kind of moment per day.
- **Only approved phrases.** Nova speaks only phrases with status `approved` (a native speaker and a professional must approve each one). New phrases start as `draft`.
- **Voice stays on the device.** Only the matched word is sent and stored (`said_word`), never audio. Child events are always marked as coming from the child.
- **The parent gate protects the way out.** The PIN is 4 to 8 digits and stored only as a salted `scrypt` hash. PINs a child could guess (1111, 1234, 4321 ...) are refused. After 5 wrong PINs the gate locks for 5 minutes, and a right PIN returns a gate token valid for 5 minutes. If the server cannot confirm the PIN, the gate stays closed.
- **A child that is not linked to you does not exist.** The API answers 404 (not 403), so it never confirms that a child exists.
- **Nothing a child did is thrown away.** Actions made offline are queued on the device and sent later, once (every action has a `client_id`; the same `client_id` twice gives 409 "already saved").

## Repository layout

```
backend/            Node.js + Express + PostgreSQL (Neon), validation with zod
  server.js           app setup and the parent quick log / evidence endpoints
  http.js             shared helpers: errors, login, role and child-access checks
  db.js               database connection and transactions
  db/                 schema.sql, seed.sql (synthetic demo data), run-sql.js
  routes/             one file per feature (nova, routines, runs, childEvents, parentGate, avatarPhrases)
  *.test.js           tests next to the code, run on the Neon test branch
  openapi.yaml        the API contract (Swagger UI at /docs)
frontend/           React + Vite
  src/App.jsx         routes between the parent screen and Child Mode
  src/child/          Child Mode: api.js (API -> cache -> mock), queue.js (offline queue),
                      http.js, phrases.js, voice.js, screens, Nova faces, styles
  system/             system tests (real server + real database)
TESTING.md          how the tests work and how to run them
```

## Where each part lives (branches)

Nothing from Child Mode is merged into `main` yet: **merging waits for the manager's approval. Do not merge into `main` without it.** Open a pull request instead.

| Branch | What it adds | Built on |
|---|---|---|
| `main` | parent quick log (`POST activity-logs`), evidence read (`GET evidence`), audit log, React parent screen with the G-NOVA theme | |
| `feature/child-mode-db` | Child Mode tables, seed data, API contract, tests on the Neon test branch, Nova avatar settings and phrase pack | `main` |
| `feature/child-mode-routines` | routines, My Day, routine runs, step events | `child-mode-db` |
| `feature/child-mode-events` | child events and the garden, the parent gate, Nova's phrase library for therapists | `child-mode-db` |
| `feature/child-frontend-core` | Child Mode frontend logic (API layer, offline queue, phrases, voice) with unit tests | `child-mode-routines` |
| `feature/child-frontend-screens` | Child Mode screens, Nova faces, parent gate screen, G-NOVA colours and logo | `child-frontend-core` (first commit) |
| `feature/child-tests-and-fixes` | integration and system tests, `newId()` fix, offline queue fix | `child-frontend-core` |

Suggested merge order once approved: `child-mode-db`, then `child-mode-routines` and `child-mode-events` (both change `schema.sql`, `server.js`, `openapi.yaml` and this README, so expect conflicts to resolve by hand), then the frontend branches, then the tests. Update this table as branches are merged.

## Quick start

You need Node.js (a recent version: the npm scripts use `--env-file-if-exists`, available from Node 22.9) and a PostgreSQL database. We use [Neon](https://neon.tech).




### Demo data

| What | Value |
|---|---|
| Child (Maya) | `11111111-1111-4111-8111-111111111111` |
| Parent (Dad), linked to Maya | token `demo-parent-token` |
| Therapist (Lina), linked to Maya | token `demo-therapist-token` |
| A parent who is not linked | token `demo-other-parent-token` (gets 404) |

In Swagger UI click **Authorize**, paste a token, and try an endpoint with Maya's id. The seed also adds two morning routines, approved Nova phrases (English, plus a few in Arabic) and two garden flowers.

## API

The full contract, with bodies, roles and error codes, is in `backend/openapi.yaml` (Swagger UI at `/docs`). Main endpoints, under `/api/v1`:

| Area | Endpoints |
|---|---|
| Parent quick log and evidence | `POST /children/{childId}/activity-logs`, `GET /evidence/{evidenceId}` |
| My Day and routines | `GET /children/{childId}/today`, `GET`/`POST /children/{childId}/routines`, `PATCH`/`DELETE /routines/{routineId}` |
| Routine runs | `POST /routines/{routineId}/runs`, `POST /routine-runs/{runId}/steps/{stepId}/events` |
| Child events and garden | `POST`/`GET /children/{childId}/child-events`, `GET /children/{childId}/achievements` |
| Nova | `GET`/`PUT /children/{childId}/avatar`, `GET /children/{childId}/avatar/phrase-pack`, `GET`/`POST /avatar-phrases`, `POST /avatar-phrases/{id}/approve`, `POST /avatar-phrases/{id}/retire` |
| Parent gate | `PUT /me/parent-gate/pin`, `POST /me/parent-gate/verify` |

Every endpoint checks, in this order: a valid token (401), the right role (403), that the child is linked to the caller (404), then the body (422). Writes that can be retried take a `client_id` (409 if already received).

## Tests

```bash
cd backend  && npm test            # API tests on the Neon test branch
cd frontend && npm test            # unit + integration tests (no database)
cd frontend && npm run test:system # system tests: real server + real database
```

System tests wipe the database they point at, so they need a dedicated Neon branch and extra safety settings


## Working together
Contributors: [@Rania-Sh](https://github.com/Rania-Sh), [@HadeelShehadeh26](https://github.com/HadeelShehadeh26).
