// Step 12.4 shot: the street at Medium, so the near shadow frustum is visible.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9366);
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  await sleep(2800);
  for (let i = 0; i < 40; i += 1) {
    if (await evaluate(send, 'Boolean(window.__state && window.__setQuality && window.__rig)')) break;
    await sleep(250);
  }

  // Medium shadows, a low camera over the spawn street where Alex is, so the
  // near shadow frustum (which follows him) has buildings casting into it.
  await evaluate(send, "window.__setQuality('Medium')");
  await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
  await evaluate(send, "window.__rig.setMode('follow')");
  // Fresh run to mid-morning: the sun is low enough that shadows are long and
  // plainly visible from the street.
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  await sleep(4600);
  await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
  await sleep(600);
  await evaluate(
    send,
    `(() => {
      const p = window.__state.character;
      window.__renderer.setAnimationLoop(null);
      // Weather may be raining; open the fog and put the sun low and warm so
      // the shadows are long and read against the ground.
      if (window.__scene.fog) { window.__scene.fog.near = 250; window.__scene.fog.far = 600; }
      window.__sun.position.set(p.x + 30, 22, p.z + 30);
      window.__sun.intensity = 3;
      window.__cam.position.set(p.x + 16, 10, p.z + 16);
      window.__cam.lookAt(p.x - 4, 0, p.z - 4);
      window.__chunks.update(p.x, p.z, 10);
      window.__renderer.render(window.__scene, window.__cam);
    })()`,
  );
  await sleep(200);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 85 });
  writeFileSync('shots/step124-shadows.jpg', Buffer.from(shot.result.data, 'base64'));
  console.log('wrote shots/step124-shadows.jpg');
  close();
} finally {
  chrome.kill();
  await sleep(1000);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the profile dir briefly; harmless.
  }
}
