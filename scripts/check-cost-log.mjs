// Manual check for step 6.3: one real LLM call through the proxy, then read the
// cost log back from the store.
//   APP_ACCESS_PASSWORD=... node --env-file-if-exists=.env scripts/check-cost-log.mjs
const base = process.argv[2] ?? 'http://localhost:8787';
const password = process.env.APP_ACCESS_PASSWORD ?? '';
if (!password) {
  console.log('APP_ACCESS_PASSWORD not set: skipping.');
  process.exit(0);
}

const started = Date.now();
const llm = await fetch(`${base}/api/llm`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-app-password': password },
  body: JSON.stringify({
    purpose: 'check',
    messages: [
      { role: 'system', content: 'Reply with exactly {"ok":true} and nothing else.' },
      { role: 'user', content: 'ping' },
    ],
  }),
});
const reply = await llm.json().catch(() => ({}));
console.log(`llm -> ${llm.status} in ${Date.now() - started} ms (${reply.text ?? reply.error ?? 'no body'})`);

const log = await fetch(`${base}/api/cost-log?limit=10`, {
  headers: { 'x-app-password': password },
});
const payload = await log.json().catch(() => ({}));
console.log(`cost-log -> ${log.status} storeOffline=${payload.storeOffline}`);
for (const row of payload.rows ?? []) {
  console.log(
    `  ${new Date(row.at).toISOString()} ${row.purpose} ok=${row.ok} ` +
      `tokens ${row.tokensIn}/${row.tokensOut} ${row.latencyMs}ms quota=${row.quotaRemaining}`,
  );
}
console.log(`rows: ${(payload.rows ?? []).length}`);
