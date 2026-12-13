// Camera check: the overview camera reaches full-map and street-level zoom, and
// a round trip through it returns to a follow camera behind Alex.
//   APP_URL=http://localhost:5200 node scripts/check-camera.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9455);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-camera-'));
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
  throw new Error('Chrome DevTools never came up');
}

const shot = async (send, path) => {
  const out = await send('Page.captureScreenshot', { format: 'jpeg', quality: 80 });
  writeFileSync(path, Buffer.from(out.result.data, 'base64'));
  console.log('wrote', path);
};

try {
  const target = await page();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', () => res());
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = nextId++;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const out = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (out.result?.exceptionDetails) throw new Error(JSON.stringify(out.result.exceptionDetails));
    return out.result?.result?.value;
  };
  const key = (k) =>
    evaluate(`(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)} }));
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ${JSON.stringify(k)} }));
      return true;
    })()`);
  const cam = () =>
    evaluate(`(() => {
      const c = window.__cam;
      return { x: +c.position.x.toFixed(1), y: +c.position.y.toFixed(1), z: +c.position.z.toFixed(1),
               fov: c.fov, far: c.far };
    })()`);
  const perf = async (label) => {
    const sample = await evaluate(`(() => {
      const i = window.__renderer.info.render;
      const line = document.getElementById('stats')?.querySelector('button')?.textContent ?? '';
      return { calls: i.calls, tris: i.triangles, line };
    })()`);
    console.log(`${label}: ${sample.calls} calls, ${sample.tris} tris, "${sample.line}"`);
    return sample;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(3000);
  for (let i = 0; i < 40; i += 1) {
    if (await evaluate('Boolean(window.__state && window.__cam && window.__worker)')) break;
    await sleep(250);
  }
  await evaluate(`window.__worker.postMessage({ speed: 0 })`);
  await sleep(400);

  const followPose = await cam();
  console.log('follow:', followPose);
  await perf('follow');

  // ---- Overview at home (full map) ----
  await key('m');
  await sleep(1400); // let the 0.8 s mode blend and the damping settle
  const home = await cam();
  console.log('overview home:', home);
  const homePerf = await perf('overview full map');
  await shot(send, 'shots/camera-full-map.jpg');

  // Fog must reach past the far edge of the map: ~150 m half-diagonal from a
  // 165 m camera means a far plane well beyond the follow-mode 140 m.
  const fogFar = await evaluate('window.__scene.fog ? window.__scene.fog.far : -1');
  console.log('fog far at full map:', fogFar);

  // ---- Zoom toward the cursor: the ground point under the pointer stays put ----
  // Screen pixel (900, 300) is off-centre, so a centred zoom would move it.
  const groundUnder = (px, py) =>
    evaluate(`(() => {
      const c = window.__cam;
      const v = new c.position.constructor((${px} / window.innerWidth) * 2 - 1,
        -(${py} / window.innerHeight) * 2 + 1, 0.5);
      v.unproject(c);
      const d = v.sub(c.position).normalize();
      if (d.y > -1e-4) return null;
      const t = -c.position.y / d.y;
      return { x: +(c.position.x + d.x * t).toFixed(2), z: +(c.position.z + d.z * t).toFixed(2) };
    })()`);
  const underBefore = await groundUnder(900, 300);
  await evaluate(`(() => {
    const el = window.__renderer.domElement;
    for (let i = 0; i < 6; i += 1) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, clientX: 900, clientY: 300, bubbles: true, cancelable: true }));
    }
    return true;
  })()`);
  await sleep(1600);
  const underAfter = await groundUnder(900, 300);
  const drift = underBefore && underAfter
    ? Math.hypot(underAfter.x - underBefore.x, underAfter.z - underBefore.z)
    : Infinity;
  console.log('zoom to cursor: point under (900,300) moved', drift.toFixed(2), 'm', underBefore, underAfter);

  // ---- Zoom to street level around Alex, so the shot shows streets ----
  const zoom = (deltaY, times) =>
    evaluate(`(() => {
      const el = window.__renderer.domElement;
      for (let i = 0; i < ${times}; i += 1) {
        el.dispatchEvent(new WheelEvent('wheel', { deltaY: ${deltaY}, clientX: 640, clientY: 400, bubbles: true, cancelable: true }));
      }
      return true;
    })()`);
  await key('home');
  await sleep(1400);
  await key('f');
  await sleep(1200);
  await zoom(-120, 22);
  await sleep(1600);
  const near = await cam();
  console.log('overview street level:', near);
  await perf('overview street level');
  await shot(send, 'shots/camera-street.jpg');

  // ---- Pan and orbit inputs move the focus without flipping ----
  await evaluate(`(() => {
    const el = window.__renderer.domElement;
    el.dispatchEvent(new PointerEvent('pointerdown', { button: 2, buttons: 2, clientX: 640, clientY: 400, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { buttons: 2, clientX: 900, clientY: 200, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { clientX: 900, clientY: 200, bubbles: true }));
    return true;
  })()`);
  await sleep(900);
  const orbited = await cam();
  const aboveGround = orbited.y > 0.5;
  console.log('after orbit:', orbited, 'above ground:', aboveGround);

  // ---- F jumps to Alex without leaving the map; Home resets ----
  await key('f');
  await sleep(1300);
  const atAlex = await cam();
  console.log('overview after F:', atAlex);
  await key('home');
  await sleep(1400);
  const reset = await cam();
  console.log('overview after Home:', reset);

  // ---- Back to follow: does it land behind Alex with the old orbit? ----
  await key('m');
  await sleep(1400);
  const back = await cam();
  const character = await evaluate(`(() => {
    const p = window.__character.position;
    return { x: +p.x.toFixed(1), y: +p.y.toFixed(1), z: +p.z.toFixed(1) };
  })()`);
  const dx = back.x - character.x;
  const dz = back.z - character.z;
  const groundDist = Math.hypot(dx, dz);
  console.log('follow after round trip:', back, 'character:', character, 'ground dist:', groundDist.toFixed(2));

  // Remembered overview pose: re-entering must come back to the reset pose.
  await key('m');
  await sleep(1400);
  const resumed = await cam();
  console.log('overview resumed:', resumed);
  await key('m');
  await sleep(1400);

  const ok =
    home.y > 100 &&
    fogFar > 200 &&
    near.y < 25 &&
    drift < 6 &&
    aboveGround &&
    Math.abs(back.y - followPose.y) < 6 &&
    Math.abs(groundDist - Math.hypot(followPose.x - character.x, followPose.z - character.z)) < 2 &&
    Math.abs(resumed.y - reset.y) < 6;
  console.log(ok ? 'PASS: overview zooms and returns to follow' : 'FAIL');
  if (!ok) {
    console.log({ homeY: home.y, fogFar, nearY: near.y, drift, aboveGround, backY: back.y, followY: followPose.y, groundDist, resumedY: resumed.y, resetY: reset.y });
  }
  if (homePerf.calls >= 300) console.log('WARN: draw calls over budget at full map');
} finally {
  chrome.kill();
  // Chrome holds the profile open for a moment after SIGTERM; retry the delete
  // instead of failing the whole check on a temp-dir permission error.
  for (let i = 0; i < 20; i += 1) {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
      break;
    } catch {
      await sleep(200);
    }
  }
}
