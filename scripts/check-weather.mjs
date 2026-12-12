// Headless browser check for Step 9.5: does the weather change the look and the
// crowd? Forces clear then snow/rain through the debug message, compares sky
// colour, fog, particles and the number of people outside, and screenshots both
// so the picture is proved different. Not part of the test suite; run manually:
//   APP_URL=http://localhost:5201 node scripts/check-weather.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9341);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-weather-'));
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
  const scene = window.__scene;
  const fog = scene?.fog;
  const points = scene ? scene.getObjectByName('weather') : null;
  return {
    time: s ? String(s.hour).padStart(2,'0') + ':' + String(s.minute).padStart(2,'0') : null,
    kind: s?.weather?.kind ?? null,
    intensity: s?.weather?.intensity ?? 0,
    sky: scene?.background?.getHexString?.() ?? null,
    fogFar: fog ? Math.round(fog.far) : null,
    rainPoints: points ? points.visible : false,
    pedestrians: s?.pedestrians?.length ?? 0,
    crowd: s?.crowd?.people?.length ?? 0,
    counts: (s?.crowd?.counts ?? []).reduce((n, c) => n + c.count, 0),
    calls: window.__renderer?.info.render.calls,
  };
})()`;

async function shot(send) {
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
  return res.result?.data ?? '';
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

  // 1x so the hour barely moves while the two weathers are compared.
  await evaluate(send, "window.__worker.postMessage({ speed: 1 })");
  await evaluate(send, "window.__worker.postMessage({ weather: 'clear' })");
  // Let the crowd fill and the first frames settle.
  await sleep(6000);
  const clear = await evaluate(send, READ);
  const clearShot = await shot(send);
  console.log('clear', JSON.stringify(clear));

  await evaluate(send, "window.__worker.postMessage({ weather: 'snow' })");
  await sleep(3000);
  const snow = await evaluate(send, READ);
  const snowShot = await shot(send);
  console.log('snow ', JSON.stringify(snow));

  await evaluate(send, "window.__worker.postMessage({ weather: 'rain' })");
  await sleep(2000);
  const rain = await evaluate(send, READ);
  const rainShot = await shot(send);
  console.log('rain ', JSON.stringify(rain));

  const lookChanged =
    clear.sky !== snow.sky &&
    clear.fogFar !== snow.fogFar &&
    clearShot !== snowShot &&
    clearShot !== rainShot;
  const particles = (snow.rainPoints || rain.rainPoints) && !clear.rainPoints;
  const crowdThinned =
    snow.pedestrians < clear.pedestrians && snow.counts < clear.counts;

  const ok =
    clear.kind === 'clear' &&
    snow.kind === 'snow' &&
    lookChanged &&
    particles &&
    crowdThinned &&
    (rain.calls ?? 999) < 300;
  console.log(
    ok
      ? `PASS: sky ${clear.sky}→${snow.sky}, fog ${clear.fogFar}→${snow.fogFar}m, particles ${particles}, pedestrians ${clear.pedestrians}→${snow.pedestrians}, place counts ${clear.counts}→${snow.counts}, ${rain.calls} calls`
      : 'FAIL',
  );
  if (!lookChanged) console.log('  look did not change', { sky: [clear.sky, snow.sky], fog: [clear.fogFar, snow.fogFar], shotsDiffer: clearShot !== snowShot });
  if (!particles) console.log('  particles', { snow: snow.rainPoints, rain: rain.rainPoints, clear: clear.rainPoints });
  if (!crowdThinned) console.log('  crowd', { peds: [clear.pedestrians, snow.pedestrians], counts: [clear.counts, snow.counts] });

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
