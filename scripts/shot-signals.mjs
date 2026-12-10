// Fixed-camera screenshot over the main junction, to eyeball the traffic lights
// and zebra stripes (step 5.3). Not part of the suite.
// Usage: node scripts/shot-signals.mjs shots/signals.png
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = process.argv[2] ?? 'shots/signals.png';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5180';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT ?? 9449);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-shot-'));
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

try {
  let page;
  for (let i = 0; i < 50 && !page; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === 'page');
    } catch {
      // not up yet
    }
    if (!page) await sleep(200);
  }
  if (!page) throw new Error('no page target');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 1;
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((r) => ws.addEventListener('open', r));
  const send = (method, params = {}) =>
    new Promise((r) => {
      const id = nextId++;
      pending.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Page.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(4000);

  const res = await send('Runtime.evaluate', {
    expression: `(() => {
      const r = globalThis.__renderer;
      const cam = globalThis.__cam;
      r.setAnimationLoop(null);
      cam.position.set(14, 16, 18);
      cam.lookAt(0, 0, 0);
      r.render(globalThis.__scene, cam);
      return {
        calls: r.info.render.calls,
        tris: r.info.render.triangles,
        lights: globalThis.__signals.group.children.reduce((n, c) => n + (c.isInstancedMesh ? c.count : 0), 0),
      };
    })()`,
    returnByValue: true,
  });
  console.log('render', res.result?.result?.value);

  const shot = await send('Page.captureScreenshot', { format: 'png' });
  mkdirSync(out.replace(/[^\\/]+$/, ''), { recursive: true });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log('wrote', out);
  ws.close();
} finally {
  chrome.kill();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // temp profile
  }
}
