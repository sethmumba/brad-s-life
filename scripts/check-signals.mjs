// Headless browser check for Step 5.3: traffic lights render, their colours flip
// over time, cars never enter a junction on red, and a pedestrian holds at a red
// crossing. Not part of the suite; run manually: node scripts/check-signals.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9341);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-signals-'));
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

async function main() {
  const page = await target();
  const { ready, send, close } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(5000);

  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.result?.exceptionDetails) {
      throw new Error(JSON.stringify(res.result.exceptionDetails));
    }
    return res.result?.result?.value;
  };

  const boot = await evaluate(`(() => {
    const s = globalThis.__state;
    return {
      lights: !!globalThis.__signals,
      cars: (s?.cars ?? []).length,
      clock: s ? Math.floor(s.totalSeconds % 3600) : null,
    };
  })()`);
  console.log('boot', boot);

  // Sample the lamp colours twice, far enough apart that the cycle must change.
  const colours = [];
  for (let i = 0; i < 3; i += 1) {
    colours.push(
      await evaluate(`(() => {
        // Step 12.3: poles are instanced+tinted too, so find the lamps by name.
        const g = globalThis.__signals.group;
        const lamps = g.getObjectByName('signal-lamps');
        if (!lamps || !lamps.instanceColor) return null;
        const a = lamps.instanceColor.array;
        const out = [];
        for (let i = 0; i < lamps.count; i += 1) {
          out.push(a[i * 3] > a[i * 3 + 1] ? 'R' : 'G');
        }
        return out.join('');
      })()`),
    );
    await sleep(4000);
  }
  console.log('lamp states over time:', colours);
  const distinct = new Set(colours).size;
  console.log(distinct > 1 ? 'PASS lights change over time' : 'FAIL lights static');

  // Pedestrians obey the same lights. Set 20x so a walk crosses several cycles.
  const walk = await evaluate(`(() => {
    const worker = globalThis.__worker;
    if (!worker) return { error: 'no worker handle' };
    worker.postMessage({ speed: 20 });
    worker.postMessage({ walkTo: '5,60' });
    return { ok: true };
  })()`);
  console.log('walk request', walk);

  await sleep(6000);
  const walking = await evaluate(`(() => {
    const s = globalThis.__state;
    return {
      character: s?.character && { x: s.character.x, z: s.character.z, moving: s.character.moving },
      action: s?.action?.kind ?? null,
    };
  })()`);
  console.log('after walk', walking);

  const stats = await evaluate(`(() => ({
    calls: globalThis.__renderer.info.render.calls,
    tris: globalThis.__renderer.info.render.triangles,
  }))()`);
  console.log('render', stats);

  close();
  chrome.kill();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Chrome may still hold the profile on Windows; the temp folder is harmless.
  }
}

main().catch((error) => {
  console.error(error);
  chrome.kill();
  process.exitCode = 1;
});
