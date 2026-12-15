#!/usr/bin/env node
// Post-deploy smoke test (instruction.md step 13.4). The owner runs it against
// a deployed URL after setting the Vercel env vars:
//
//   npm run smoke -- https://lifesim.vercel.app
//
// It needs APP_ACCESS_PASSWORD in the environment (or .env), plus an LLM key
// already set on the server. It checks, in order:
//   1. a wrong password on /api/llm answers 401;
//   2. the right password on /api/llm answers a model reply;
//   3. a memory written through /api/memories can be read back;
//   4. a save posted to /api/saves can be loaded.
//
// It never prints the password or the LLM key, and it writes only to a
// throwaway life id (`smoke-<timestamp>`) so it never touches the real life.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { normaliseSave, SAVE_VERSION } from '../sim/save.ts';

const url = process.argv[2]?.replace(/\/+$/, '');
if (!url) {
  console.error('usage: npm run smoke -- <deployed-url>');
  process.exit(2);
}
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);
const password = process.env.APP_ACCESS_PASSWORD?.trim() ?? '';
if (!password) {
  console.error('smoke: APP_ACCESS_PASSWORD is not set; cannot authenticate.');
  process.exit(2);
}

const lifeId = `smoke-${Date.now()}`;
let failures = 0;
const ok = (label) => console.log(`PASS  ${label}`);
const fail = (label, detail) => {
  failures += 1;
  console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
};

async function call(path, { auth = true, headers = {}, ...init } = {}) {
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(auth ? { 'x-app-password': password } : {}),
      ...headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

// 1. Wrong password is refused.
{
  const res = await call('/api/llm', {
    method: 'POST',
    auth: false,
    headers: { 'x-app-password': 'definitely-wrong' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  });
  if (res.status === 401) ok('wrong password -> 401');
  else fail('wrong password -> 401', `got ${res.status}`);
}

// 2. Right password gets a model reply.
{
  const res = await call('/api/llm', {
    method: 'POST',
    body: JSON.stringify({
      messages: [{ role: 'user', content: 'Reply with the single word: ready' }],
      maxOutputTokens: 16,
    }),
  });
  if (res.status === 200 && typeof res.body.text === 'string' && res.body.text.length > 0) {
    ok('LLM reply with the right password');
  } else {
    fail('LLM reply with the right password', `status ${res.status} ${res.body.error ?? ''}`);
  }
}

// 3. A memory written can be read back.
{
  const text = `smoke memory ${randomUUID()}`;
  const write = await call('/api/memories', {
    method: 'POST',
    body: JSON.stringify({
      lifeId,
      memories: [{ at: Date.now(), text, importance: 3, type: 'smoke', people: [], places: [] }],
    }),
  });
  const read = await call(`/api/memories?life=${encodeURIComponent(lifeId)}&limit=20`);
  const rows = Array.isArray(read.body.rows) ? read.body.rows : [];
  const found = rows.some((row) => row && row.text === text);
  if (write.status === 200 && found) ok('memory written and read back');
  else if (write.body.storeOffline || read.body.storeOffline) {
    fail('memory written and read back', 'store offline — check TURSO_* in Vercel');
  } else fail('memory written and read back', `write ${write.status}, found ${found}`);
}

// 4. A save posted can be loaded.
{
  const save = normaliseSave({
    version: SAVE_VERSION,
    lifeId,
    seed: 1,
    totalSeconds: 0,
    speed: 1,
    carBay: null,
    savedAt: Date.now(),
    agent: {
      bodyX: 0,
      bodyZ: 0,
      needs: {
        hunger: 70,
        energy: 80,
        hygiene: 75,
        social: 60,
        fun: 55,
        bladder: 90,
        stress: 20,
        mood: 50,
        health: 90,
        money: 40,
      },
      foodStock: 3,
      ledger: { cash: 100, debt: 0 },
      action: null,
      pending: null,
      queue: [],
      history: [],
    },
  });
  const write = await call('/api/saves', {
    method: 'POST',
    body: JSON.stringify({ lifeId, save }),
  });
  const read = await call(`/api/saves?life=${encodeURIComponent(lifeId)}`);
  const loaded = read.body.save;
  if (write.status === 200 && loaded && loaded.lifeId === lifeId) ok('save written and loaded');
  else if (write.body.storeOffline || read.body.storeOffline) {
    fail('save written and loaded', 'store offline — check TURSO_* in Vercel');
  } else fail('save written and loaded', `write ${write.status}, loaded ${Boolean(loaded)}`);
}

if (failures > 0) {
  console.log(`\nsmoke: ${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nsmoke: all checks passed.');
