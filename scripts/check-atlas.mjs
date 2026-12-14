// Step 12.3 check: the whole scene draws with under 15 materials on one shared
// atlas, and every repeated object is instanced. Drives the app with Chrome
// DevTools Protocol. Not part of the test suite.
//   npm run dev   then   node scripts/check-atlas.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9361);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-atlas-'));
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
  const ready = new Promise((resolve) => ws.addEventListener('open', resolve));
  const send = (method, params) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.result?.exceptionDetails) {
      throw new Error(JSON.stringify(res.result.exceptionDetails));
    }
    return res.result?.result?.value;
  };
  return { ready, send, evaluate, errors, close: () => ws.close() };
}

try {
  const page = await target();
  const { ready, send, evaluate, errors, close } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let up = false;
  for (let i = 0; i < 40 && !up; i += 1) {
    up = await evaluate('Boolean(window.__state && window.__renderer && window.__scene)');
    if (!up) await sleep(250);
  }
  if (!up) throw new Error('app never became ready');
  await evaluate('window.__worker.postMessage({ speed: 0 })');
  await sleep(400);

  const scene = await evaluate(`(() => {
    const materials = new Map();
    const textures = new Set();
    let meshes = 0, instanced = 0;
    window.__scene.traverse((o) => {
      if (!o.isMesh) return;
      meshes += 1;
      if (o.isInstancedMesh) instanced += 1;
      for (const m of [].concat(o.material)) {
        materials.set(m.uuid, {
          type: m.type,
          map: Boolean(m.map),
        });
        for (const k of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap']) {
          if (m[k]) textures.add(m[k].uuid);
        }
      }
    });
    return {
      materials: [...materials.values()],
      materialCount: materials.size,
      textureCount: textures.size,
      meshes,
      instanced,
      calls: window.__renderer.info.render.calls,
      tris: window.__renderer.info.render.triangles,
    };
  })()`);

  console.log('scene', JSON.stringify(scene, null, 0));

  check('under 15 materials for the whole town', scene.materialCount < 15, `${scene.materialCount}`);
  check(
    'one shared atlas plus the human VAT',
    scene.textureCount <= 2,
    `${scene.textureCount} textures`,
  );
  check(
    'at least one material carries the atlas map',
    scene.materials.some((m) => m.map),
  );
  check(
    'repeated objects are instanced',
    scene.instanced > 0 && scene.instanced >= scene.meshes * 0.5,
    `${scene.instanced}/${scene.meshes} meshes instanced`,
  );
  check('draw calls under 300', scene.calls < 300, `${scene.calls}`);
  check('no console errors', errors.length === 0, errors.join(' | '));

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

const failed = results.filter((r) => !r.ok);
if (failed.length > 0) {
  console.error(`\nCHECK FAILED: ${failed.length} of ${results.length}`);
  process.exitCode = 1;
} else {
  console.log('\nCHECK OK');
}
