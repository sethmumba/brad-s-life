// Headless browser check for Step 11.1: is the home lived-in, and does the
// interior cost nothing when you are far away?
// Puts the camera over the house, reads the interior state, then moves it across
// town and reads again. Also reports draw calls near vs far.
//   APP_URL=http://localhost:5180 node scripts/check-home-interior.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9355);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-homeint-'));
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

// The camera follows the character, so the check cannot just park it: it drives
// the cutaway's own update (step 11.2 replaced the home-only range handle),
// first with the camera on the house (interior on) then across town (off).
const NEAR = `window.__cutaway.update(-45, -15, { x: -45, z: -15, y: 4 })`;
const FAR = `window.__cutaway.update(-45, -15, { x: 200, z: 200, y: 4 })`;
const READ = `(() => {
  const c = window.__cutaway ? window.__cutaway.interiorState('home_alex') : null;
  return {
    interior: c ? { ...c, boxes: window.__home.home.interior.length } : null,
    calls: window.__renderer?.info.render.calls,
    tris: window.__renderer?.info.render.triangles,
  };
})()`;

async function shot(send) {
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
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
    up = await evaluate(send, 'Boolean(window.__state && window.__renderer && window.__cam)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  // Freeze the clock so nothing moves between reads.
  await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
  await sleep(300);
  // Stop the frame loop: it calls cutaway.update every frame, which would
  // overwrite the manual near/far drive below.
  await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
  await sleep(200);

  await evaluate(send, NEAR);
  await sleep(200);
  await evaluate(send, 'window.__renderer.render(window.__scene, window.__cam)');
  await sleep(200);
  const near = await evaluate(send, READ);
  const nearShot = await shot(send);
  console.log('near', JSON.stringify(near));

  await evaluate(send, FAR);
  await sleep(200);
  await evaluate(send, 'window.__renderer.render(window.__scene, window.__cam)');
  await sleep(200);
  const far = await evaluate(send, READ);
  console.log('far ', JSON.stringify(far));

  const built = near.interior?.loaded === true;
  const nearVisible = near.interior?.visible === true;
  const farHidden = far.interior?.visible === false;
  const savedCalls = (near.calls ?? 0) - (far.calls ?? 0);
  const ok = built && nearVisible && farHidden && savedCalls > 0 && (near.calls ?? 999) < 300;

  console.log(
    ok
      ? `PASS: ${near.interior.boxes} interior boxes, visible near (${near.calls} calls, ${near.tris} tris), hidden far (${far.calls} calls), saves ${savedCalls} calls while away`
      : 'FAIL',
  );
  if (!built) console.log('  interior never loaded near the house');
  if (!nearVisible) console.log('  interior not visible near', near.interior);
  if (!farHidden) console.log('  interior still visible far away', far.interior);
  if (savedCalls <= 0) console.log('  no draw calls saved while away');

  // Keep the near shot for a quick look if needed.
  if (process.env.SHOT_OUT) {
    const { writeFileSync } = await import('node:fs');
    // Run the clock to midday so the shot is lit, then stop the loop, aim the
    // camera down at the open-roof house and render one frame.
    await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
    for (let i = 0; i < 400; i += 1) {
      await sleep(250);
      const hour = await evaluate(send, 'window.__state ? window.__state.hour : -1');
      if (hour === 12) break;
    }
    await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
    await sleep(400);
    await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
    await evaluate(send, NEAR);
    await sleep(300);
    await evaluate(
      send,
      `(() => {
        const cam = window.__cam;
        cam.position.set(-38, 7, -6);
        cam.lookAt(-45.5, 0.5, -15.5);
        window.__renderer.render(window.__scene, cam);
      })()`,
    );
    await sleep(400);
    const overShot = await shot(send);
    writeFileSync(process.env.SHOT_OUT, Buffer.from(overShot, 'base64'));
    writeFileSync(process.env.SHOT_OUT.replace(/\.jpg$/, '-follow.jpg'), Buffer.from(nearShot, 'base64'));
    console.log('wrote', process.env.SHOT_OUT);
  }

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
