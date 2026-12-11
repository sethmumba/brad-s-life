// Headless browser check for Step 5.4: the character's own car renders, the
// agent drives it to the office bay and walks from the car to the door. Not part
// of the test suite; run manually: node scripts/check-player-car.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5180';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9350);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-player-car-'));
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
    up = await evaluate(send, 'Boolean(window.__state && window.__state.playerCar)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const parked = await evaluate(send, 'window.__state.playerCar');
  console.log('start', JSON.stringify(parked));

  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  let drove = null;
  let working = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(500);
    const state = await evaluate(
      send,
      `({ car: window.__state.playerCar, action: window.__state.action, body: { x: +window.__state.character.x.toFixed(1), z: +window.__state.character.z.toFixed(1) }, hist: window.__state.history.map(h => h.kind + (h.targetId ? ':' + h.targetId : '')).slice(-6) })`,
    );
    if (state.hist.some((h) => h.startsWith('drive_to'))) drove = drove ?? state;
    if (state.hist.some((h) => h.startsWith('work'))) {
      working = state;
      break;
    }
  }
  console.log('drove', JSON.stringify(drove));
  console.log('working', JSON.stringify(working));
  const dist = working
    ? Math.hypot(working.body.x - working.car.x, working.body.z - working.car.z)
    : NaN;
  console.log('body-to-car', dist.toFixed(2));

  const info = await evaluate(
    send,
    `(() => {
      const r = window.__renderer;
      const car = window.__playerCar;
      return {
        calls: r.info.render.calls,
        tris: r.info.render.triangles,
        carVisible: car.group.visible,
        carAt: { x: +car.group.position.x.toFixed(1), z: +car.group.position.z.toFixed(1) },
      };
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
