// Step 10.7 check: the calendar drives the year in the live app — the Saturday
// market stalls are drawn, the festival lights appear on the festival evening,
// and the season tints the ground. Photographs the market and the festival.
//   APP_URL=http://localhost:5201 node scripts/check-calendar.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9460);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-calendar-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  `--remote-debugging-port=${PORT}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${profile}`,
  '--window-size=1280,800',
  'about:blank',
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function page() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const found = list.find((t) => t.type === 'page');
      if (found) return found;
    } catch {
      // Chrome not up yet.
    }
    await sleep(250);
  }
  throw new Error('Chrome DevTools endpoint never came up');
}

function connect(wsUrl) {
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
  return { ws, ready, send };
}

const DAY = 86400;
const FESTIVAL_DAY = 357; // must match sim/calendar.ts

const target = await page();
const { ws, ready, send } = connect(target.webSocketDebuggerUrl);
await ready;

try {
  const evaluate = async (expression) => {
    const out = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (out.result?.exceptionDetails)
      throw new Error(JSON.stringify(out.result.exceptionDetails));
    return out.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let isReady = false;
  for (let i = 0; i < 40; i += 1) {
    isReady = await evaluate('Boolean(window.__state && window.__worker && window.__market)');
    if (isReady) break;
    await sleep(250);
  }
  if (!isReady) throw new Error('app never became ready');

  /** Stop the render loop, aim a fixed camera, render once, save a screenshot. */
  async function freezeShot(x, y, z, tx, ty, tz, file) {
    const ok = await evaluate(`(() => {
      const c = window.__cam, r = window.__renderer, s = window.__scene;
      if (!c || !r || !s) return false;
      r.setAnimationLoop(null);
      c.position.set(${x}, ${y}, ${z});
      c.lookAt(${tx}, ${ty}, ${tz});
      r.render(s, c);
      return true;
    })()`);
    await sleep(200);
    if (!ok) throw new Error('camera/renderer handles missing');
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 84 });
    writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  }

  /** Load a fresh page and wait for the sim to be ready. */
  async function reload() {
    await send('Page.navigate', { url: APP_URL });
    await sleep(2500);
    for (let i = 0; i < 40; i += 1) {
      if (await evaluate('Boolean(window.__state && window.__worker && window.__market)')) return;
      await sleep(250);
    }
    throw new Error('app never became ready');
  }

  // ---- Scene 1: Saturday 10:00, the market stalls in the park --------------
  // Jump while the loop runs (a frozen loop would never repaint the clock).
  const saturday = 5 * DAY + 10 * 3600; // day index 5 = Saturday
  await evaluate(`window.__worker.postMessage({ clockSeconds: ${saturday} })`);
  await sleep(900);

  const market = await evaluate(`({
    weekday: window.__state.weekday,
    stops: window.__market.market.registry.all().map((o) => o.id),
  })`);
  const stallsDrawn = await evaluate(
    `(() => {
      // Stalls are instanced on the shared atlas material with a per-instance
      // tint, so count instances in the market mesh rather than colours.
      let n = 0;
      const g = window.__market.mesh.group;
      if (!g) return 0;
      g.traverse((o) => { if (o.isInstancedMesh) n += o.count ?? 0; });
      return n;
    })()`,
  );
  console.log(
    `Saturday ${market.weekday === 5 ? 'ok' : 'FAIL'} — stalls ${market.stops.join(',')} — ${stallsDrawn} boxes drawn`,
  );
  // Above the park, looking north at the stalls (park spans x 8..32, z 6..24).
  await freezeShot(20, 20, 40, 20, 1, 8, 'shots/calendar-market-107.jpg');
  console.log('wrote shots/calendar-market-107.jpg');

  // ---- Scene 2: the festival evening (fresh page so the loop runs) ---------
  await reload();
  const festival = (FESTIVAL_DAY - 1) * DAY + 18 * 3600;
  await evaluate(`window.__worker.postMessage({ clockSeconds: ${festival} })`);
  await sleep(1100);
  const lights = await evaluate(`(() => {
    // Step 12.3: bulbs are instances tinted on the shared glow material, so the
    // layer is found by its name; instance colours are linear, not sRGB hex.
    const mesh = window.__festival.group.getObjectByName('festival-lights');
    return Boolean(mesh && mesh.visible && mesh.count > 0);
  })()`);
  const look = await evaluate(`(() => {
    // The ground is a one-instance mesh on the shared atlas material, tinted
    // per instance (step 12.3), so read its instance colour.
    let ground = null;
    window.__scene.traverse((o) => {
      if (!ground && o.isInstancedMesh && o.count === 1 && o.instanceColor &&
          o.geometry.type === 'PlaneGeometry') ground = o;
    });
    const a = ground?.instanceColor?.array;
    return {
      hour: window.__state.hour,
      season: window.__state.season,
      ground: a ? (Math.round(a[0] * 255) << 16) | (Math.round(a[1] * 255) << 8) | Math.round(a[2] * 255) : null,
    };
  })()`);
  console.log(
    `${lights ? 'ok  ' : 'FAIL'} festival lights visible at ${look.hour}:00 on day ${FESTIVAL_DAY}`,
  );
  console.log(
    `season ${look.season}, ground ${look.ground === null ? 'missing' : '0x' + look.ground.toString(16)}`,
  );
  await freezeShot(20, 16, 36, 20, 2, 14, 'shots/calendar-festival-107.jpg');
  console.log('wrote shots/calendar-festival-107.jpg');

  const ok =
    market.weekday === 5 &&
    market.stops.length === 2 &&
    stallsDrawn > 0 &&
    lights &&
    look.season === 'winter' &&
    look.ground !== null &&
    look.ground !== 0x5f8a4a;
  console.log(
    ok
      ? `PASS: market ${market.stops.length} stalls drawn on Saturday, festival lit on day ${FESTIVAL_DAY}, winter ground tint`
      : 'FAIL: calendar did not show as expected',
  );
  ws.close();
} finally {
  chrome.kill();
  await sleep(1000);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Locked on Windows for a moment; harmless.
  }
}
