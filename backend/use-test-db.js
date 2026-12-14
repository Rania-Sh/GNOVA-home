// Loaded before the tests (npm test) and by npm run db:setup:test (named so the test runner does not mistake it for a test file).
// Points the whole API at the Neon *test* branch, so tests can write data without touching the
// main database used for demos.
const testUrl = process.env.DATABASE_URL_TEST;

if (!testUrl) {
  console.error('DATABASE_URL_TEST is not set. Add the Neon test branch URL to backend/.env (see README, "Database").');
  process.exit(1);
}
if (testUrl === process.env.DATABASE_URL) {
  console.error('DATABASE_URL_TEST must be a different database (the Neon test branch), not the main one.');
  process.exit(1);
}

process.env.DATABASE_URL = testUrl;
