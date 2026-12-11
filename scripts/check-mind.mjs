// Manual headless-browser check for Step 6.7: does the trigger mind exist in the
// worker, does the mind panel read, and does the sim still live with no mind?
// Not part of the test suite; run manually: node scripts/check-mind.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9337);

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
      // Chrome not up yet.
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

  console.log('mind panel text:', JSON.stringify(await evaluate(
    "document.getElementById('mind')?.textContent",
  )));
  await evaluate("(() => { const w = globalThis.__worker; w?.postMessage({ speed: 20 }); return true; })()");
  await sleep(6000);
  const state = await evaluate('({ mind: globalThis.__state?.mind, action: globalThis.__state?.action, hour: globalThis.__state?.hour })');
  console.log('state mind:', JSON.stringify(state?.mind));
  console.log('state action:', JSON.stringify(state?.action), 'hour', state?.hour);
  console.log('mind panel after 6s:', JSON.stringify(await evaluate(
    "document.getElementById('mind')?.textContent",
  )));
  console.log('character moving (no password => utility AI only):', await evaluate(
    'globalThis.__state?.character.moving',
  ));
} finally {
  socket?.close();
  chrome.kill();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the temp profile briefly; harmless for a manual check.
  }
}
