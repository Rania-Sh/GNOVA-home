// One shared connection pool for the whole API.
// DATABASE_URL comes from backend/.env (npm start / npm test load it with --env-file-if-exists).
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Add it to backend/.env (see README, "Database").');
}

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10_000,
});

// Run one query with $1, $2 ... parameters (never build SQL by joining strings).
export function query(text, params) {
  return pool.query(text, params);
}

// Is this user linked to this child? (spec 1.2: every endpoint checks this; unlinked = 404)
export async function isLinkedToChild(userId, childId) {
  const { rowCount } = await pool.query(
    'SELECT 1 FROM child_links WHERE user_id = $1 AND child_id = $2 AND can_view',
    [userId, childId],
  );
  return rowCount > 0;
}

// The user behind a demo token, read from the users table (role comes from the database).
export async function findUserById(userId) {
  const { rows } = await pool.query('SELECT id, role, full_name FROM users WHERE id = $1', [userId]);
  return rows[0] ?? null;
}
