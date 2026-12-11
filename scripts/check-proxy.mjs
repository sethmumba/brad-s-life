// Manual check for step 6.2: drive the real proxy over HTTP (no browser).
//   node --env-file-if-exists=.env scripts/check-proxy.mjs [url]
// Uses APP_ACCESS_PASSWORD from the env and never prints it or the API key.
const url = process.argv[2] ?? 'http://localhost:8787/api/llm';
const password = process.env.APP_ACCESS_PASSWORD ?? '';

async function call(headers, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

const noPassword = await call({}, { messages: [{ role: 'user', content: 'hi' }] });
const wrongPassword = await call(
  { 'x-app-password': 'definitely-wrong' },
  { messages: [{ role: 'user', content: 'hi' }] },
);

console.log(`wrong password -> ${noPassword.status} ${noPassword.json.error}`);
console.log(`wrong password -> ${wrongPassword.status} ${wrongPassword.json.error}`);

if (!password) {
  console.log('APP_ACCESS_PASSWORD is not set: skipping the authenticated call.');
  process.exit(0);
}

const started = Date.now();
const good = await call(
  { 'x-app-password': password },
  {
    purpose: 'check',
    messages: [
      { role: 'system', content: 'Reply with exactly this JSON and nothing else: {"ok":true}' },
      { role: 'user', content: 'ping' },
    ],
  },
);
const ms = Date.now() - started;
console.log(`right password -> ${good.status} in ${ms} ms`);
console.log(`reply: ${JSON.stringify(good.json).slice(0, 400)}`);
const leak = JSON.stringify(good.json).includes(process.env.LLM_API_KEY ?? '\u0000');
console.log(`secret in reply: ${leak ? 'YES (BUG)' : 'no'}`);
