// Headless browser check for Step 9.3: does traffic scale with the clock, so
// the morning commute is visibly busier than 14:00? Not part of the test suite;
// run manually against a dev server:
//   APP_URL=http://localhost:5199 node scripts/check-traffic.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9338);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-traffic-'));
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
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      // Chrome not up yet.
    }
    await sleep(250);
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

const READ = `(() => {
  const s = window.__state;
  const cars = s?.cars ?? [];
  return {
    time: s ? String(s.hour).padStart(2,'0') + ':' + String(s.minute).padStart(2,'0') : null,
    cars: cars.length,
    moving: cars.filter((c) => c.speed > 0.5).length,
    calls: window.__renderer?.info.render.calls,
    tris: window.__renderer?.info.render.triangles,
  };
})()`;

/** Speed to 20× and wait until the clock passes `minuteOfDay`. */
async function runTo(send, minuteOfDay) {
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  for (let i = 0; i < 200; i += 1) {
    await sleep(400);
    const state = await evaluate(send, READ);
    if (!state.time) continue;
    const [h, m] = state.time.split(':').map(Number);
    if (h * 60 + m >= minuteOfDay) return state;
  }
  throw new Error(`clock never reached minute ${minuteOfDay}`);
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
    up = await evaluate(send, 'Boolean(window.__state && window.__worker)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const rush = await runTo(send, 8 * 60 + 5);
  console.log('rush', JSON.stringify(rush));

  const afternoon = await runTo(send, 14 * 60);
  console.log('14:00', JSON.stringify(afternoon));

  // The fleet must actually be on screen and moving, not just counted.
  const seen = await evaluate(
    send,
    `(async () => {
      const a = (window.__state.cars ?? []).map((c) => c.x.toFixed(1) + ',' + c.z.toFixed(1));
      await new Promise((r) => setTimeout(r, 1500));
      const b = (window.__state.cars ?? []).map((c) => c.x.toFixed(1) + ',' + c.z.toFixed(1));
      return { changed: JSON.stringify(a) !== JSON.stringify(b), n: b.length };
    })()`,
  );
  console.log('movement', JSON.stringify(seen));

  const ok =
    rush.cars >= 70 &&
    afternoon.cars >= 40 &&
    afternoon.cars <= 55 &&
    rush.cars - afternoon.cars >= 20 &&
    afternoon.moving > 10 &&
    seen.changed &&
    (afternoon.calls ?? 999) < 300;
  console.log(
    ok
      ? `PASS: rush ${rush.cars} cars vs 14:00 ${afternoon.cars} cars (${afternoon.calls} calls, ${afternoon.tris} tris)`
      : 'FAIL',
  );

  close();
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows keeps the profile dir locked a moment after kill; harmless.
  }
}
