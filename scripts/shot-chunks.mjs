// Step 12.2 shot: the overview camera from high up, so the far proxies are on
// screen. Reuses the chunk check's CDP pattern. Run with the dev server up:
//   node scripts/shot-chunks.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9337);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-shot-'));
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
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      // Not up yet.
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
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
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
    up = await evaluate(send, 'Boolean(window.__state && window.__chunks && window.__renderer)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  // Stop the app loop, then leave the camera at the rig's overview spot (the
  // rig has already aimed it), render one frame and let the streamer decide.
  await evaluate(send, "window.__rig.setMode('overview')");
  await sleep(1400);
  await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
  await evaluate(send, 'window.__chunks.update(window.__cam.position.x, window.__cam.position.z, window.__cam.position.y)');
  await sleep(400);
  await evaluate(send, 'window.__renderer.render(window.__scene, window.__cam)');
  const stats = await evaluate(send, '({...window.__chunks.stats, calls: window.__renderer.info.render.calls, tris: window.__renderer.info.render.triangles})');
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  writeFileSync('shots/step122-chunks.jpg', Buffer.from(res.result.data, 'base64'));
  console.log('shot shots/step122-chunks.jpg', JSON.stringify(stats));
  close();
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the dir briefly; harmless.
  }
}
