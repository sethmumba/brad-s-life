// Headless browser check for Step 4.7: does the town (houses, shops, school,
// clinic) render, what does the frame cost, and can the character still walk
// between home, work, shop and park with the extra buildings in place? Drives
// the app with Chrome DevTools Protocol. Not part of the test suite; run
// manually: node scripts/check-town.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9334);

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
    up = await evaluate(
      send,
      'Boolean(window.__state && window.__district && window.__renderer)',
    );
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const info = await evaluate(
    send,
    `(() => {
      const d = window.__district;
      const r = window.__renderer;
      const stats = document.getElementById('stats');
      const three = window.__renderer.info.memory;
      return {
        buildings: d.district.buildings.length,
        names: d.district.buildings.map((b) => b.type + ':' + b.name),
        boxes: d.district.boxes.length,
        instancedChildren: d.mesh.group.children.length,
        materials: three.textures,
        calls: r.info.render.calls,
        tris: r.info.render.triangles,
        stats: stats ? stats.textContent.split('\\n').slice(0, 3) : [],
      };
    })()`,
  );
  console.log('render', JSON.stringify(info, null, 2));

  // Drive the character across the town to the far east while the extra
  // buildings are in the scene, then confirm it actually moved.
  await evaluate(send, `window.__worker.postMessage({ walkTo: '80,-35' })`);
  const from = await evaluate(
    send,
    `({ x: Math.round(window.__state.character.x), z: Math.round(window.__state.character.z) })`,
  );
  await sleep(6000);
  const to = await evaluate(
    send,
    `({ x: Math.round(window.__state.character.x), z: Math.round(window.__state.character.z) })`,
  );
  console.log('walk', JSON.stringify({ from, to }));

  const frames = await evaluate(
    send,
    `(() => new Promise((resolve) => {
      let n = 0;
      const t0 = performance.now();
      const step = () => {
        n += 1;
        if (performance.now() - t0 > 1000) resolve({ fps: Math.round((n * 1000) / (performance.now() - t0)) });
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }))()`,
  );
  console.log('fps', JSON.stringify(frames));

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
