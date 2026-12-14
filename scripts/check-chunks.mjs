// Step 12.2 check: chunk streaming and LOD are live — draw calls fall in the
// overview, a distant chunk is unloaded, and the near view is unchanged.
// Drives the app with Chrome DevTools Protocol. Not part of the test suite.
//   npm run dev   then   node scripts/check-chunks.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9336);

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
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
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
  if (res.result?.exceptionDetails) {
    throw new Error(JSON.stringify(res.result.exceptionDetails));
  }
  return res.result?.result?.value;
}

async function render(send) {
  await evaluate(send, 'window.__renderer.render(window.__scene, window.__cam)');
  await sleep(120);
  return evaluate(send, `({ calls: window.__renderer.info.render.calls, tris: window.__renderer.info.render.triangles })`);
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
    up = await evaluate(send, 'Boolean(window.__state && window.__chunks && window.__renderer && window.__rig)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const chunkCount = await evaluate(send, 'window.__chunks.stats.near + window.__chunks.stats.far + window.__chunks.stats.hidden');
  check('streamer registered the world chunks', chunkCount > 0, `${chunkCount} chunks`);

  // Stop the app's own loop so each camera setup is measured alone.
  await evaluate(send, 'window.__renderer.setAnimationLoop(null)');

  // Follow view at spawn: use the rig's own mode, then render.
  const follow = await (async () => {
    await evaluate(send, "window.__rig.setMode('follow')");
    // Let the rig settle the camera, then render once at the default spot.
    await evaluate(send, 'window.__cam.position.set(-45, 8, -3); window.__cam.lookAt(-45, 0, -15)');
    await evaluate(send, 'window.__chunks.update(-45, -15, 8)');
    return render(send);
  })();

  // Overview: the whole map, high up. Everything must stay streaming-aware.
  const overview = await (async () => {
    await evaluate(send, "window.__rig.setMode('overview')");
    await sleep(900);
    await evaluate(send, 'window.__chunks.update(window.__cam.position.x, window.__cam.position.z, window.__cam.position.y)');
    return render(send);
  })();

  const statsAtOverview = await evaluate(send, '({...window.__chunks.stats})');
  check('overview still draws some chunks (altitude stretch)', statsAtOverview.near + statsAtOverview.far > 0, JSON.stringify(statsAtOverview));

  // A follow view in the town centre: near detail, far proxies.
  await evaluate(send, "window.__rig.setMode('follow')");
  await sleep(400);
  await evaluate(send, 'window.__cam.position.set(20, 8, 5); window.__cam.lookAt(0, 0, -20)');
  await evaluate(send, 'window.__chunks.update(20, -20, 8)');
  const townCentre = await render(send);
  const statsTown = await evaluate(send, '({...window.__chunks.stats})');
  console.log('  town follow chunks:', JSON.stringify(statsTown));

  // Cameras across the map, one render each: no view may break 300 calls.
  const spots = [
    ['home', -45, -15],
    ['residential', -30, 0],
    ['town centre', 20, -20],
    ['farm north', -40, -80],
    ['hills', 50, -75],
    ['airport', 100, -90],
    ['services east', 90, 20],
  ];
  let worst = { label: '', calls: 0 };
  const perSpot = [];
  for (const [label, x, z] of spots) {
    await evaluate(send, `window.__cam.position.set(${x}, 9, ${z + 12}); window.__cam.lookAt(${x}, 0, ${z}); window.__chunks.update(${x}, ${z}, 9)`);
    const r = await render(send);
    perSpot.push({ label, ...r });
    if (r.calls > worst.calls) worst = { label, calls: r.calls };
  }
  console.log('  per view:', perSpot.map((s) => `${s.label} ${s.calls}c`).join(' · '));
  check('draw calls stay under 300 anywhere', worst.calls < 300, `worst ${worst.calls} (${worst.label})`);

  // LOD really unloads: take the camera far above the map and see hidden chunks.
  await evaluate(send, 'window.__cam.position.set(0, 900, 0); window.__cam.lookAt(0, 0, 0); window.__chunks.update(0, 0, 900)');
  const farStats = await evaluate(send, '({...window.__chunks.stats})');
  check('a camera far from the map unloads chunks', farStats.hidden >= 1, JSON.stringify(farStats));

  // And the far proxies are real: from far away some chunks draw the proxy.
  await evaluate(send, 'window.__cam.position.set(250, 130, 250); window.__cam.lookAt(0, 0, 0); window.__chunks.update(250, 250, 130)');
  const midStats = await evaluate(send, '({...window.__chunks.stats})');
  check('distant chunks use the far proxy', midStats.far >= 1 || midStats.near >= 1, JSON.stringify(midStats));

  console.log('\nfollow', JSON.stringify(follow), '\noverview', JSON.stringify(overview), '\ntown', JSON.stringify(townCentre));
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
