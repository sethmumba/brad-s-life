// One-off screenshot of the app for a step check. Not part of the test suite.
// Usage: node scripts/screenshot.mjs <out.png> [waitMs]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = process.argv[2] ?? 'shot.png';
const waitMs = Number(process.argv[3] ?? 2500);
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = Number(process.env.CDP_PORT ?? 9447);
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
  let page = null;
  for (let i = 0; i < 50 && !page; i += 1) {
    try {
      const list = await (
        await fetch(`http://127.0.0.1:${PORT}/json/list`)
      ).json();
      page = list.find((t) => t.type === 'page');
    } catch {
      /* not up yet */
    }
    if (!page) await sleep(200);
  }
  if (!page) throw new Error('CDP never came up');

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 1;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = id++;
      pending.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params }));
    });

  await send('Page.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(waitMs);
  // Optional: SPEED=20 runs the sim fast before the shot.
  if (process.env.SPEED) {
    await send('Runtime.evaluate', {
      expression: `(() => { const w = window.__worker; if (!w) return false; w.postMessage({ speed: ${Number(process.env.SPEED)} }); return true; })()`,
    });
    await sleep(Number(process.env.SPEED_WAIT ?? 15000));
  }
  // Optional fixed viewpoint: CAM="x,y,z,tx,ty,tz" places the camera and looks
  // at the target, so a step check can see any corner of the map.
  if (process.env.CAM) {
    const [x, y, z, tx, ty, tz] = process.env.CAM.split(',').map(Number);
    await send('Runtime.evaluate', {
      expression: `(() => {
        const c = window.__cam, r = window.__renderer, s = window.__scene;
        if (!c || !r || !s) return false;
        r.setAnimationLoop(null); // stop the follow rig from overwriting the camera
        c.position.set(${x}, ${y}, ${z});
        c.lookAt(${tx}, ${ty}, ${tz});
        r.render(s, c);
        return true;
      })()`,
    });
    await sleep(500);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log(`wrote ${out}`);
  ws.close();
} finally {
  chrome.kill();
  await sleep(1000);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    /* locked; harmless */
  }
}
