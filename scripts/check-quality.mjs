// Step 12.4 check: Low / Medium / High presets change render resolution, the
// shadow pass and the fog distance, the choice persists, and the shadow
// frustum follows Alex. Drives the app with Chrome DevTools Protocol.
//   npm run dev   then   node scripts/check-quality.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9364);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-quality-'));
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
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

async function target() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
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
  const errors = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params?.exceptionDetails?.text ?? 'exception');
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      errors.push((msg.params.args ?? []).map((a) => a.value ?? a.description).join(' '));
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
  return { ready, send, close: () => ws.close(), errors };
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
}

try {
  const page = await target();
  const { ready, send, close, errors } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let up = false;
  for (let i = 0; i < 40; i += 1) {
    up = await evaluate(send, 'Boolean(window.__state && window.__renderer && window.__quality && window.__setQuality && window.__rig && window.__sun)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const read = () =>
    evaluate(
      send,
      `({
        quality: window.__quality(),
        pixelRatio: window.__renderer.getPixelRatio(),
        presetRatio: window.__qualityPreset().pixelRatio,
        shadows: window.__renderer.shadowMap.enabled,
        sunCasts: window.__sun.castShadow,
        shadowMap: window.__sun.shadow.mapSize.x,
        fogFar: window.__scene.fog.far,
        stored: localStorage.getItem('lifesim.quality'),
        dpr: window.devicePixelRatio,
      })`,
    );

  // Headless Chrome reports devicePixelRatio 1, so the effective ratio is the
  // smaller of the preset cap and the device's own ratio.
  const ratioOk = (r) => r.pixelRatio === Math.min(r.dpr, r.presetRatio);

  const low = await read();
  check('Low is the default', low.quality === 'Low', JSON.stringify(low));
  check('Low draws no shadows', low.shadows === false && low.sunCasts === false, `renderer ${low.shadows}, sun ${low.sunCasts}`);
  check('Low renders at the device ratio (no supersampling)', ratioOk(low), `${low.pixelRatio} of preset ${low.presetRatio}, dpr ${low.dpr}`);

  await evaluate(send, "window.__setQuality('Medium')");
  await sleep(300);
  const medium = await read();
  check('Medium turns shadows on', medium.shadows === true && medium.sunCasts === true, `renderer ${medium.shadows}, sun ${medium.sunCasts}`);
  check('Medium uses a 1024 shadow map', medium.shadowMap === 1024, String(medium.shadowMap));
  check('Medium renders at its preset ratio cap', ratioOk(medium), `${medium.pixelRatio} of preset ${medium.presetRatio}, dpr ${medium.dpr}`);
  check('Medium widens the fog beyond Low', medium.fogFar > low.fogFar, `${low.fogFar} → ${medium.fogFar}`);

  await evaluate(send, "window.__setQuality('High')");
  await sleep(300);
  const high = await read();
  check('High uses a 2048 shadow map', high.shadowMap === 2048, String(high.shadowMap));
  check('High renders at its preset ratio cap', ratioOk(high), `${high.pixelRatio} of preset ${high.presetRatio}, dpr ${high.dpr}`);
  check('High widens the fog beyond Medium', high.fogFar > medium.fogFar, `${medium.fogFar} → ${high.fogFar}`);

  // The P key and the HUD button share one cycle; one key press advances it.
  await evaluate(send, "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p' }))");
  await sleep(200);
  const afterKey = await read();
  check('P cycles High back to Low', afterKey.quality === 'Low', afterKey.quality);
  check('the choice is stored', afterKey.stored === 'Low', String(afterKey.stored));

  // A reload restores the stored preset (Medium, set here before reload).
  await evaluate(send, "window.__setQuality('Medium')");
  await sleep(200);
  await send('Page.reload');
  await sleep(2600);
  up = false;
  for (let i = 0; i < 40; i += 1) {
    up = await evaluate(send, 'Boolean(window.__state && window.__quality)');
    if (up) break;
    await sleep(250);
  }
  const restored = await read();
  check('a reload restores the stored preset', restored.quality === 'Medium', restored.quality);

  // The shadow frustum rides with Alex instead of the world origin: send him for
  // a walk and read the sun target against his sim position.
  const follow = await evaluate(
    send,
    `(async () => {
      window.__setQuality('Medium');
      const before = { x: window.__sunTarget.position.x, z: window.__sunTarget.position.z };
      const node = window.__graphNearest(20, -20);
      window.__worker.postMessage({ walkTo: node.id });
      await new Promise((r) => setTimeout(r, 6000));
      window.__renderer.render(window.__scene, window.__cam);
      const pos = { x: window.__state.character.x, z: window.__state.character.z };
      const after = { x: window.__sunTarget.position.x, z: window.__sunTarget.position.z };
      return { before, after, pos };
    })()`,
  );
  const moved = Math.abs(follow.after.x - follow.pos.x) <= 1 && Math.abs(follow.after.z - follow.pos.z) <= 1;
  check('the shadow frustum follows Alex', moved, JSON.stringify(follow));

  // The shadow pass really runs at Medium: the same frame draws more calls than
  // at Low, because the town casts into the depth map.
  const callsAt = async (level) => {
    await evaluate(send, `window.__setQuality('${level}')`);
    await evaluate(send, "window.__rig.setMode('follow')");
    await sleep(300);
    await evaluate(send, 'window.__cam.position.set(-45, 9, -3); window.__cam.lookAt(-45, 0, -15)');
    await evaluate(send, 'window.__chunks.update(-45, -15, 9)');
    await evaluate(send, 'window.__renderer.render(window.__scene, window.__cam)');
    return evaluate(send, 'window.__renderer.info.render.calls');
  };
  const lowCalls = await callsAt('Low');
  const mediumCalls = await callsAt('Medium');
  check('Medium adds the shadow pass on top of the scene', mediumCalls > lowCalls, `Low ${lowCalls}c, Medium ${mediumCalls}c`);

  console.log(`console errors: ${errors.length}`);
  if (errors.length > 0) for (const e of errors.slice(0, 5)) console.log('  ', e);
  check('no console errors', errors.length === 0);

  close();
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length === 0 ? '\nCHECK OK' : `\nCHECK FAILED: ${failed.map((f) => f.name).join('; ')}`);
  if (failed.length > 0) process.exitCode = 1;
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the profile dir briefly; harmless.
  }
}
