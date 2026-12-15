#!/usr/bin/env node
// Run the store migrations against whatever the env points at
// (instruction.md step 13.4): Turso when TURSO_DATABASE_URL and
// TURSO_AUTH_TOKEN are set, else the local SQLite file.
//
//   npm run db:migrate                         # local SQLite file
//   npm run db:migrate -- --dry-run            # print the plan, touch nothing
//   node --env-file-if-exists=.env scripts/db-migrate.mjs   # same as npm script
//
// With the Turso vars exported in the owner's shell, the same script creates
// the tables in the preview / production database. It never prints a secret.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MIGRATIONS } from '../server/store.ts';
import { storeFromEnv } from '../server/turso-store.ts';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const dryRun = process.argv.includes('--dry-run');
const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();

// Only ever the host: a Turso URL carries no token, but keep the rule anyway.
function urlHost(url) {
  try {
    return new URL(url.replace(/^libsql:\/\//, 'https://')).host;
  } catch {
    return '(unparseable TURSO_DATABASE_URL)';
  }
}

const target =
  tursoUrl && process.env.TURSO_AUTH_TOKEN?.trim()
    ? `Turso ${urlHost(tursoUrl)}`
    : `local SQLite ${process.env.LIFESIM_DB_FILE ?? 'lifesim.sqlite'}`;

if (dryRun) {
  console.log(`db:migrate --dry-run: target ${target}`);
  console.log(`db:migrate --dry-run: 1 ledger table, ${MIGRATIONS.length} migrations`);
  MIGRATIONS.forEach((statements, index) => {
    console.log(`  migration_${index + 1}: ${statements.length} statement(s)`);
  });
  process.exit(0);
}

const store = storeFromEnv(process.env);

try {
  await store.migrate();
  console.log(`db:migrate: migrations applied on ${target}`);
} catch (error) {
  console.error(
    `db:migrate: failed on ${target}: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
} finally {
  await store.close();
}
