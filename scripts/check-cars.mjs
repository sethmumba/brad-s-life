// Headless browser check for Step 5.2: the car fleet renders as instanced meshes
// and cars actually move between samples. Not part of the test suite; run
// manually: node scripts/check-cars.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9340);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-cars-'));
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
  throw new Error('Chrome DevTools endpoint never came up');
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', () => resolve());
    ws.addEventListener('error', reject);
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ready, send, close: () => ws.close() };
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.result?.exceptionDetails) {
    throw new Error(JSON.stringify(res.result.exceptionDetails));
  }
  return res.result?.result?.value;
}

try {
  const page = await target();
  const { ready, send, close } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let up = false;
  for (let i = 0; i < 40; i += 1) {
    up = await evaluate(send, 'Boolean(window.__state && window.__state.cars)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const first = await evaluate(
    send,
    `window.__state.cars.map((c) => ({ id: c.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2), speed: +c.speed.toFixed(1) }))`,
  );
  await evaluate(send, `window.__worker.postMessage({ speed: 5 })`);
  await sleep(2500);
  const second = await evaluate(
    send,
    `window.__state.cars.map((c) => ({ id: c.id, x: +c.x.toFixed(2), z: +c.z.toFixed(2), speed: +c.speed.toFixed(1) }))`,
  );
  const moved = first.filter((c, i) => {
    const other = second[i];
    return Math.hypot(other.x - c.x, other.z - c.z) > 0.5;
  }).length;
  console.log('cars', JSON.stringify({ count: first.length, moved, sample: second.slice(0, 3) }));

  const info = await evaluate(
    send,
    `(() => {
      const r = window.__renderer;
      return { calls: r.info.render.calls, tris: r.info.render.triangles };
    })()`,
  );
  console.log('render', JSON.stringify(info));

  close();
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows keeps Chrome's profile dir locked a moment after kill; harmless.
  }
}
