// Runs a .sql file from this folder on the database in DATABASE_URL (backend/.env).
//   npm run db:schema   -> db/schema.sql  (creates missing tables)
//   npm run db:seed     -> db/seed.sql    (synthetic demo data)
//   npm run db:setup    -> both
// Both files are safe to run more than once.
import { readFileSync } from 'node:fs';
import pg from 'pg';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node db/run-sql.js <schema.sql|seed.sql>');
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Add it to backend/.env as DATABASE_URL=postgresql://...');
  process.exit(1);
}

const sql = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
const client = new pg.Client({ connectionString: url });

try {
  await client.connect();
  await client.query(sql);
  const { rows } = await client.query(`
    SELECT c.relname AS table_name, c.reltuples::bigint AS approx_rows
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`);
  console.log(`${file} applied. ${rows.length} tables in the database.`);
} catch (err) {
  console.error(`Failed to apply ${file}:`, err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
