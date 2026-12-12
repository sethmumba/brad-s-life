// Headless browser check for Step 9.1: do crowd bodies materialise by a place
// when Alex comes near, and disappear when he leaves? Drives the app over
// Chrome DevTools. Not part of the test suite; run manually:
//   node scripts/check-crowd.mjs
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

async function target() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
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

async function evaluate(send, expression, awaitPromise = true) {
  const res = await send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (res.result?.exceptionDetails) {
    throw new Error(JSON.stringify(res.result.exceptionDetails));
  }
  return res.result?.result?.value;
}

// Read the live crowd state: counts the sim reports and instances the mesh draws.
const READ = `(() => {
  const s = window.__state;
  const people = s?.crowd?.people ?? [];
  const counts = s?.crowd?.counts ?? [];
  const al = s?.character;
  const parkDoor = window.__park?.park?.footprint?.door;
  let atPark = 0;
  if (parkDoor) {
    atPark = people.filter((p) =>
      Math.hypot(p.x - parkDoor.x, p.z - parkDoor.z) <= 12,
    ).length;
  }
  return {
    at: al ? { x: Math.round(al.x), z: Math.round(al.z) } : null,
    people: people.length,
    parkBodies: atPark,
    drawn: window.__crowd ? window.__crowd.visible() : -1,
    counts,
  };
})()`;

// Ask the worker to walk Alex to the graph node nearest a point.
const walkTo = (x, z) => `(() => {
  const node = window.__graphNearest(${x}, ${z});
  if (!node) return null;
  window.__worker.postMessage({ walkTo: node.id });
  return node.id;
})()`;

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
    up = await evaluate(
      send,
      'Boolean(window.__state && window.__crowd && window.__worker)',
    );
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  // Park is the busiest open place at midday and sits 5 m off Main Street.
  console.log('start', JSON.stringify(await evaluate(send, READ)));

  const parkDoor = await evaluate(
    send,
    `(() => {
      const park = window.__park?.park;
      return park ? { x: park.footprint.door.x, z: park.footprint.door.z } : null;
    })()`,
  );
  if (!parkDoor) throw new Error('park data not exposed');
  console.log('park door', JSON.stringify(parkDoor));

  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  const walked = await evaluate(send, walkTo(parkDoor.x, parkDoor.z));
  console.log('walk target', walked);

  // Walk at 20x: a 40 m trip takes a few real seconds. Poll until Alex is close.
  let near = null;
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const state = await evaluate(send, READ);
    const d = state.at ? Math.hypot(state.at.x - parkDoor.x, state.at.z - parkDoor.z) : 999;
    if (d < 20) {
      near = state;
      break;
    }
  }
  console.log('near park', JSON.stringify(near));

  // Leave again: walk back west along Main Street, then read.
  await evaluate(send, walkTo(-60, -5));
  let far = null;
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const state = await evaluate(send, READ);
    const d = state.at ? Math.hypot(state.at.x - parkDoor.x, state.at.z - parkDoor.z) : 0;
    if (d > 60) {
      far = state;
      break;
    }
  }
  console.log('away from park', JSON.stringify(far));

  const ok =
    near && near.parkBodies > 0 && near.drawn === near.people && far && far.parkBodies === 0;
  console.log(ok ? 'PASS: park bodies appear near the park and vanish when Alex leaves' : 'FAIL');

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
