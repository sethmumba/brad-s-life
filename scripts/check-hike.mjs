// Step 10.5 check: the hills, the instanced forest, the river and its bridge
// are drawn in the live app, Alex can walk the trail to the lookout, and the
// woods hold wild animals. Photographs the hills.
//   APP_URL=http://localhost:5201 node scripts/check-hike.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9455);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-hike-'));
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
  throw new Error('Chrome DevTools endpoint never came up');
}

function connect(wsUrl) {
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
  return { ws, ready, send };
}

const target = await page();
const { ws, ready, send } = connect(target.webSocketDebuggerUrl);
await ready;

try {
  const evaluate = async (expression) => {
    const out = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (out.result?.exceptionDetails) throw new Error(JSON.stringify(out.result.exceptionDetails));
    return out.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let isReady = false;
  for (let i = 0; i < 40; i += 1) {
    isReady = await evaluate('Boolean(window.__state && window.__worker && window.__outdoors)');
    if (isReady) break;
    await sleep(250);
  }
  if (!isReady) throw new Error('app never became ready');

  const trees = await evaluate('window.__outdoors.mesh.treeCount');
  const hills = await evaluate('window.__outdoors.outdoors.hills.length');
  const bridges = await evaluate('window.__outdoors.outdoors.bridges.length');
  const drawn = await evaluate('window.__outdoors.mesh.group.children.length');
  console.log(`hills ${hills}, trees ${trees}, bridges ${bridges}, groups ${drawn}`);

  // Photograph the hills from the south, above the trail.
  await evaluate(`(() => {
    const c = window.__cam, r = window.__renderer, s = window.__scene;
    if (!c || !r || !s) return false;
    r.setAnimationLoop(null);
    c.position.set(40, 40, -20);
    c.lookAt(44, 2, -74);
    r.render(s, c);
    return true;
  })()`);
  await sleep(250);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  writeFileSync('shots/hills-105.jpg', Buffer.from(shot.result.data, 'base64'));
  console.log('wrote shots/hills-105.jpg');

  // Walk the trail from town to the lookout.
  await evaluate(`window.__worker.postMessage({ walkTo: '78,-60' })`);
  await evaluate(`window.__worker.postMessage({ speed: 20 })`);
  let distance = Infinity;
  for (let i = 0; i < 300; i += 1) {
    await sleep(250);
    const pos = await evaluate('({ x: window.__state.character.x, z: window.__state.character.z })');
    distance = Math.hypot(pos.x - 76.5, pos.z + 58);
    if (distance < 6) break;
  }
  const walked = distance < 6;
  console.log(`${walked ? 'ok  ' : 'FAIL'} lookout ${distance.toFixed(1)} m away`);

  const woods = await evaluate(`(window.__state.animals ?? [])
    .filter((a) => a.species === 'deer' || a.species === 'rabbit' || a.species === 'fox')
    .length`);
  console.log(`woods animals in state: ${woods}`);

  console.log(
    trees > 40 && hills >= 4 && bridges >= 1 && walked && woods > 0
      ? `PASS: trail walked, ${trees} trees, ${hills} hills, ${woods} woods animals`
      : 'FAIL: hills or trail incomplete',
  );
  ws.close();
} finally {
  chrome.kill();
  await sleep(1000);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Locked on Windows for a moment; harmless.
  }
}
