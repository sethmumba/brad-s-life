#!/usr/bin/env node
// Run the store migrations against whatever the env points at
// (instruction.md step 13.4): Turso when TURSO_DATABASE_URL and
// TURSO_AUTH_TOKEN are set, else the local SQLite file.
//
//   npm run db:migrate                         # local SQLite file
//   node --env-file-if-exists=.env scripts/db-migrate.mjs   # same as npm script
//
// With the Turso vars exported in the owner's shell, the same script creates
// the tables in the preview / production database. It never prints a secret.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { storeFromEnv } from '../server/turso-store.ts';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const store = storeFromEnv(process.env);
const target = process.env.TURSO_DATABASE_URL ? 'Turso' : 'local SQLite';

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
