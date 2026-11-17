# G-NOVA Home - one implemented API

**Implemented endpoint:** `POST /api/v1/children/{childId}/activity-logs`
(the parent quick log, including "not today"). Synthetic data only.

* `backend/`  Node.js + Express. All logic is in `server.js`; API description in `openapi.yaml`; tests in `server.test.js`.
* `frontend/` React (Vite). One screen in `src/App.jsx` that calls the endpoint.

## Run

Terminal 1:
```bash
cd backend
npm install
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

## Simplified for now
Data is stored in memory (lost on restart) and login uses fixed demo tokens. Next steps: a database and JWT login.
One validation rule is a team decision, not from the product brief: when `occurrence` is `not_today` or
`no_opportunity`, `participation` cannot be `independent` or `with_help`.
