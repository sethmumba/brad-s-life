// Manual headless-browser check for Step 6.8: with the mind switched on but the
// network/proxy dead, the sim keeps ticking and the fallback flag is reported.
// Run manually: node scripts/check-fallback.mjs   (with `npm run dev` up)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9338);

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

  // Switch the mind on with a bogus password: the proxy is not running, so every
  // call fails fast. Then drive the clock and force a plan-blocked trigger (a
  // walk to a node that does not exist), which is exactly a mind call that dies.
  await evaluate(
    "(() => { const w = globalThis.__worker; w.postMessage({ password: 'not-the-password' }); w.postMessage({ speed: 20 }); w.postMessage({ walkTo: 'no_such_node' }); return true; })()",
  );
  const before = await evaluate('globalThis.__state?.tick ?? 0');
  await sleep(8000);
  const state = await evaluate(
    '({ tick: globalThis.__state?.tick, mind: globalThis.__state?.mind, action: globalThis.__state?.action, hour: globalThis.__state?.hour, moving: globalThis.__state?.character?.moving, panel: document.getElementById("brain")?.textContent })',
  );

  console.log('tick before:', before, 'after:', state?.tick);
  console.log('ticks advanced:', (state?.tick ?? 0) - (before ?? 0));
  console.log('state mind:', JSON.stringify(state?.mind));
  console.log('action:', JSON.stringify(state?.action), 'hour', state?.hour);
  console.log('moving:', state?.moving);
  console.log('mind panel:', JSON.stringify(state?.panel));
} finally {
  socket?.close();
  chrome.kill();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the temp profile briefly; harmless for a manual check.
  }
}
