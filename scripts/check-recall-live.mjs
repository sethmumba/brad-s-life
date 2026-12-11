// Manual step 7.4 check: run the live app with a wrong password (the mind is
// offline, so no LLM cost), let the character live a while so the sim writes
// memories to the local cache, then read the prompt that was actually sent and
// confirm the "Things you remember" block is in it.
// Run with `npm run dev` up: node scripts/check-recall-live.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5183';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9353);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-chrome-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  `--remote-debugging-port=${CDP_PORT}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${profile}`,
  '--window-size=1280,800',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function target() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  throw new Error('no Chrome page');
}

let socket;
let nextId = 1;
const pending = new Map();
function send(method, params = {}) {
  const id = nextId++;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return result.result?.value;
}

try {
  const page = await target();
  socket = new WebSocket(page.webSocketDebuggerUrl);
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result ?? msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((resolve) => socket.addEventListener('open', resolve));
  await send('Page.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  // Wrong password: the LLM declines, the memory read 401s, and the prompt must
  // fall back to the local cache. No real API call, no cost.
  await evaluate(
    "(() => { const w = globalThis.__worker; w.postMessage({ password: 'not-the-password' }); w.postMessage({ speed: 20 }); return true; })()",
  );
  // Let a few sim hours pass so meals/work land in the memory cache.
  await sleep(35000);
  // A blocked walk forces one decision with a fresh prompt.
  await evaluate(
    "(() => { globalThis.__worker.postMessage({ walkTo: 'no_such_node' }); return true; })()",
  );
  await sleep(8000);

  const prompt = await evaluate('globalThis.__state?.brain?.prompt ?? ""');
  const lines = String(prompt)
    .split('\n')
    .filter((line) => line.startsWith('- '))
    .slice(0, 8);
  console.log('prompt has memory block:', String(prompt).includes('Things you remember'));
  const start = String(prompt).indexOf('Things you remember');
  console.log('memory block preview:');
  console.log(start === -1 ? '(none)' : String(prompt).slice(start, start + 260));
  console.log('quoted memory lines:', JSON.stringify(lines));
} finally {
  socket?.close();
  chrome.kill();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the temp profile briefly.
  }
}
