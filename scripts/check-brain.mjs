// Manual headless-browser check for Step 6.9: the brain inspector shows drives,
// plan, the last prompt, the last response and the fallback flag.
// Run manually: node scripts/check-brain.mjs   (with `npm run dev` up)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9341);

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

  // Always-offline mind: a bogus password makes the proxy reject fast, so the
  // fallback flag lights up and the prompt that was tried is still visible.
  await evaluate(
    "(() => { const w = globalThis.__worker; w.postMessage({ password: 'not-the-password' }); w.postMessage({ speed: 20 }); w.postMessage({ walkTo: 'no_such_node' }); return true; })()",
  );
  await sleep(9000);

  const out = await evaluate(
    '({ brain: document.getElementById("brain")?.textContent, txt: globalThis.__state?.brain?.prompt?.slice(0, 60), reply: globalThis.__state?.brain?.response, mind: globalThis.__state?.mind, plan: globalThis.__state?.plan, tick: globalThis.__state?.tick })',
  );
  console.log('tick:', out?.tick);
  console.log('panel:', JSON.stringify(out?.brain));
  console.log('state.brain.prompt head:', JSON.stringify(out?.txt));
  console.log('state.brain.response:', JSON.stringify(out?.reply));
  console.log('state.mind:', JSON.stringify(out?.mind));
  console.log('state.plan:', JSON.stringify(out?.plan));
  await send('Page.captureScreenshot', { format: 'png' });
} finally {
  socket?.close();
  chrome.kill();
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the temp profile briefly; harmless for a manual check.
  }
}
