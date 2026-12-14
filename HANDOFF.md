# Child Mode backend: routines and My Day

This folder holds only the routines part: 7 files, each at its place in the repo.

**Start from the branch `feature/child-mode-db`, not from `main`.** These files build on it (`http.js`, the
database, the test setup), and it is not merged into `main` yet: merging waits for the manager's approval.
Do not merge anything into `main`.

## What it adds

- `GET /children/{childId}/today`: My Day, Now / Next / Later from today's routine
- `GET`/`POST /children/{childId}/routines`: list and create routines
- `PATCH /routines/{routineId}`: rename, reorder, add or remove steps
- `DELETE /routines/{routineId}`: delete a routine

| File | Change |
|---|---|
| `backend/routes/routines.js` | new: the endpoints above |
| `backend/routines.test.js` | new: 16 tests |
| `backend/server.js` | mounts the routine routes |
| `backend/db.js` | adds `withTransaction` (save several changes together, or none) |
| `backend/db/schema.sql` | adds `deleted_at` and `removed_at`, so deleting never erases history |
| `backend/openapi.yaml` | these 5 endpoints are no longer marked (planned) |
| `README.md` | lists the new endpoints and the My Day settings |

## Steps

1. Make your branch from `feature/child-mode-db`:
   ```bash
   git fetch origin
   git switch -c feature/child-mode-routines origin/feature/child-mode-db
   ```
2. Copy `README.md` and the `backend` folder from here into the repo root, replacing the existing files.
   Only these 7 files change; nothing else is touched.
3. Update both databases and run the tests (`backend/.env` needs `DATABASE_URL` and `DATABASE_URL_TEST`):
   ```bash
   cd backend
   npm install
   npm run db:schema       # main branch (safe to run again)
   npm run db:setup:test   # test branch (safe to run again)
   npm test                # expect: pass 48, fail 0
   ```
4. Add only these 7 files, then commit and push:
   ```bash
   git add README.md backend/db.js backend/db/schema.sql backend/openapi.yaml backend/server.js backend/routes/routines.js backend/routines.test.js
   git status          # exactly these 7 files; backend/.env must NOT be listed
   git commit -m "Add routine and My Day endpoints"
   git push -u origin feature/child-mode-routines
   ```
5. Open a pull request on GitHub with **base: `feature/child-mode-db`** and **compare: `feature/child-mode-routines`**.
   It then shows only your 7 files. **Do not merge it.**
   When `feature/child-mode-db` is approved and merged into `main`, change this pull request's base to `main`
   (GitHub does it by itself if that branch is deleted after the merge); it will still show only your commit.

## Good to know

- **Try it:** `npm start`, then open http://localhost:8000/docs, click **Authorize**, paste `demo-parent-token` and
  try `GET /children/{childId}/today` with Maya's id `11111111-1111-4111-8111-111111111111`.
- **Nothing is erased:** deleting a routine or removing a step only hides it, so the child's history stays.
- **My Day:** "today" uses the family's time zone and weekend (defaults `Asia/Jerusalem`, Friday and Saturday).
  You can change them in `.env` with `APP_TIME_ZONE` and `WEEKEND_DAYS`.
- **Two fields added to My Day:** `routine_id` and `run_id` are not in the spec, but the frontend needs them
  to start or continue a routine run.

