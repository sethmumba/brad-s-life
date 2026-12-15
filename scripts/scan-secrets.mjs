#!/usr/bin/env node
// Secret scan for the built client bundle (instruction.md step 13.4).
// Fails the build if a secret could reach the browser:
//   1. the real value of any secret env var, if it is set here;
//   2. a secret's variable name (a VITE_ prefix would ship it), or its
//      provider prefixes.
//
//   npm run scan:secrets                 # scans dist/
//   node scripts/scan-secrets.mjs <dir>  # scans another folder
//
// It never prints a secret value, only where a hit was found.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIR = process.argv[2] ? join(process.cwd(), process.argv[2]) : join(ROOT, 'dist');

// Variable names that must never appear in client code. A `VITE_` prefix is
// how Vite would ship one, so it is checked as well.
const NAMES = [
  'LLM_API_KEY',
  'TURSO_AUTH_TOKEN',
  'APP_ACCESS_PASSWORD',
  'SMTP_PASS',
  'VITE_LLM_API_KEY',
  'VITE_TURSO_AUTH_TOKEN',
  'VITE_APP_ACCESS_PASSWORD',
];

// Provider / token prefixes, checked when the value itself is not in this env.
const PREFIXES = [/sk-[A-Za-z0-9_-]{20,}/, /eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/];

// The real values, only when this machine has them. Empty secrets are skipped.
const VALUES = ['LLM_API_KEY', 'TURSO_AUTH_TOKEN', 'APP_ACCESS_PASSWORD', 'SMTP_PASS']
  .map((name) => process.env[name]?.trim())
  .filter((value) => value && value.length >= 8);

function files(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) out.push(...files(path));
    else out.push(path);
  }
  return out;
}

if (!existsSync(DIR)) {
  console.error(`scan:secrets: ${DIR} does not exist; run \`npm run build\` first.`);
  process.exit(1);
}

const hits = [];
for (const path of files(DIR)) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    continue; // binary asset; nothing to scan
  }
  const where = relative(ROOT, path);
  for (const name of NAMES) if (text.includes(name)) hits.push(`${where}: name ${name}`);
  for (const value of VALUES) if (text.includes(value)) hits.push(`${where}: a secret value`);
  for (const prefix of PREFIXES) {
    if (prefix.test(text)) hits.push(`${where}: a secret-like token (${prefix})`);
  }
}

if (hits.length > 0) {
  console.error('scan:secrets: FAILED — a secret or its name reached the client bundle:');
  for (const hit of hits) console.error(`  ${hit}`);
  process.exit(1);
}
console.log(`scan:secrets: OK — no secret or secret name in ${relative(ROOT, DIR)}/`);
