// Headless browser check for Step 9.6: does the town look different at 22:00?
// Forces the clock to midday, reads the night level, lit windows and lamps, then
// jumps to 22:00 and compares. Screenshots both, so the difference is pictured.
//   APP_URL=http://localhost:5201 node scripts/check-night.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9343);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-night-'));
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
  const night = window.__night;
  return {
    time: s ? String(s.hour).padStart(2,'0') + ':' + String(s.minute).padStart(2,'0') : null,
    sky: window.__scene?.background?.getHexString?.() ?? null,
    litWindows: night?.litWindows ?? -1,
    cafe: (s?.crowd?.counts ?? []).find((c) => c.locationId === 'cafe_corner')?.count ?? 0,
    calls: window.__renderer?.info.render.calls,
    tris: window.__renderer?.info.render.triangles,
  };
})()`;

async function shot(send) {
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
  return res.result?.data ?? '';
}

/** Drive the clock to a given game hour by saving nothing and time-warping. */
async function jumpTo(send, hour) {
  // 20x runs one game day in ~72 real seconds; wait until the sim clock passes
  // the target hour instead of touching internals.
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  for (let i = 0; i < 400; i += 1) {
    await sleep(250);
    const t = await evaluate(send, 'window.__state ? window.__state.hour : -1');
    if (t === hour) break;
  }
  // Back to 1x so the reading is stable.
  await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
  await sleep(400);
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

  await jumpTo(send, 12);
  const day = await evaluate(send, READ);
  const dayShot = await shot(send);
  console.log('day  ', JSON.stringify(day));

  await jumpTo(send, 22);
  const night = await evaluate(send, READ);
  const nightShot = await shot(send);
  console.log('night', JSON.stringify(night));

  const darker = day.sky !== night.sky;
  const lit = night.litWindows > 0 && night.litWindows > day.litWindows;
  const bar = night.cafe > 0;
  const ok = darker && lit && bar && dayShot !== nightShot && (night.calls ?? 999) < 300;
  console.log(
    ok
      ? `PASS: sky ${day.sky}→${night.sky}, lit windows ${day.litWindows}→${night.litWindows}, café crowd ${night.cafe} at ${night.time}, ${night.calls} calls, ${night.tris} tris, screenshots differ`
      : 'FAIL',
  );
  if (!darker) console.log('  sky did not change', day.sky, night.sky);
  if (!lit) console.log('  windows', day.litWindows, night.litWindows);
  if (!bar) console.log('  café crowd at night', night.cafe);
  if (dayShot === nightShot) console.log('  screenshots identical');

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
