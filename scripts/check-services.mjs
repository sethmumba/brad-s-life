// Step 10.4 check: the nine services exist in the live app, are drawn, and Alex
// can walk to each new door. Also photographs the precinct at midday.
//   APP_URL=http://localhost:5201 node scripts/check-services.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9454);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-services-'));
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

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let ready = false;
  for (let i = 0; i < 40; i += 1) {
    ready = await evaluate('Boolean(window.__state && window.__worker && window.__services)');
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('app never became ready');

  // The shells are in the scene and the nine locations are known to the sim.
  const drawn = await evaluate(`window.__services.mesh.group.children.length`);
  console.log(`service meshes drawn: ${drawn}`);
  const ids = await evaluate(`(() => {
    const all = window.__services.services;
    return all.buildings.map((b) => b.id);
  })()`);
  console.log('buildings:', ids.join(', '));

  // Midday light, then a shot of the precinct from the west.
  await evaluate(`window.__worker.postMessage({ speed: 20 })`);
  for (let i = 0; i < 1200; i += 1) {
    const h = await evaluate(`window.__state.hour`);
    if (h >= 12) break;
    await sleep(100);
  }
  await evaluate(`window.__worker.postMessage({ speed: 0 })`);
  await evaluate(`(() => {
    const c = window.__cam, r = window.__renderer, s = window.__scene;
    if (!c || !r || !s) return false;
    r.setAnimationLoop(null);
    c.position.set(96, 26, 34);
    c.lookAt(96, 2, 8);
    r.render(s, c);
    return true;
  })()`);
  await sleep(250);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  writeFileSync('shots/services-104.jpg', Buffer.from(shot.result.data, 'base64'));
  console.log('wrote shots/services-104.jpg');

  // Walk to each new door in turn, from wherever Alex is.
  const doors = await evaluate(`window.__services.services.locations.map((l) => ({
    id: l.id, node: l.entrances[0].nodeId, x: l.entrances[0].x, z: l.entrances[0].z
  }))`);
  let failed = 0;
  for (const door of doors) {
    await evaluate(`window.__worker.postMessage({ walkTo: ${JSON.stringify(door.node)} })`);
    await evaluate(`window.__worker.postMessage({ speed: 20 })`);
    let distance = Infinity;
    for (let i = 0; i < 240; i += 1) {
      await sleep(250);
      const pos = await evaluate(`({ x: window.__state.character.x, z: window.__state.character.z })`);
      distance = Math.hypot(pos.x - door.x, pos.z - door.z);
      if (distance < 8) break;
    }
    const ok = distance < 8;
    if (!ok) failed += 1;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${door.id} ${distance.toFixed(1)} m from the door`);
  }

  console.log(
    failed === 0
      ? 'PASS: Alex walked to every service door'
      : `FAIL: ${failed} door(s) unreachable`,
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

