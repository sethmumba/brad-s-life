// Headless browser check for Step 9.4: are the birds, ducks, cats and deer
// drawn, do they wander and graze over time, and does one flee when Alex walks
// up to it? Not part of the test suite; run manually:
//   APP_URL=http://localhost:5201 node scripts/check-animals.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9339);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-animals-'));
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

const READ = `(() => {
  const s = window.__state;
  const animals = s?.animals ?? [];
  const species = {};
  const activities = {};
  for (const a of animals) {
    species[a.species] = (species[a.species] ?? 0) + 1;
    activities[a.activity] = (activities[a.activity] ?? 0) + 1;
  }
  return {
    time: s ? String(s.hour).padStart(2,'0') + ':' + String(s.minute).padStart(2,'0') : null,
    animals: animals.length,
    drawn: window.__animals ? window.__animals.visible() : -1,
    species,
    activities,
    calls: window.__renderer?.info.render.calls,
    tris: window.__renderer?.info.render.triangles,
    snapshot: animals.map((a) => ({ id: a.id, x: +a.x.toFixed(2), z: +a.z.toFixed(2), act: a.activity })),
  };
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
    up = await evaluate(send, 'Boolean(window.__state && window.__worker)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  for (let i = 0; i < 40; i += 1) {
    await sleep(300);
    const s = await evaluate(send, READ);
    if (s.animals > 0) break;
  }
  const first = await evaluate(send, READ);
  console.log('first', JSON.stringify({ ...first, snapshot: undefined }));

  // Let a few game minutes pass: some animal must have changed activity or spot.
  await sleep(4000);
  const second = await evaluate(send, READ);
  const before = new Map(first.snapshot.map((a) => [a.id, a]));
  const moved = second.snapshot.filter((a) => {
    const b = before.get(a.id);
    return b && (Math.abs(b.x - a.x) > 0.05 || Math.abs(b.z - a.z) > 0.05 || b.act !== a.act);
  }).length;
  const acts = new Set(Object.keys(second.activities));
  console.log('second', JSON.stringify({ ...second, snapshot: undefined }), 'moved', moved);

  // Flee check: walk Alex to the deer's neighbourhood via the debug graph
  // handle, then watch for the flee state.
  let fled = false;
  const walked = await evaluate(
    send,
    `(() => {
      const s = window.__state;
      const deer = (s.animals ?? []).find((a) => a.species === 'deer');
      if (!deer || !window.__graphNearest) return false;
      const node = window.__graphNearest(deer.x, deer.z);
      if (!node) return false;
      window.__worker.postMessage({ walkTo: node.id });
      return true;
    })()`,
  );
  if (walked) {
    // Walking there takes game time even at 20×; watch for a flee for a while.
    for (let i = 0; i < 60; i += 1) {
      await sleep(400);
      const s = await evaluate(send, READ);
      if ((s.activities.flee ?? 0) > 0) {
        fled = true;
        console.log('fled', JSON.stringify({ ...s, snapshot: undefined }));
        break;
      }
    }
  }

  const ok =
    first.animals >= 20 &&
    first.drawn === first.animals &&
    second.animals === first.animals &&
    moved > 0 &&
    acts.size >= 2 &&
    (second.calls ?? 999) < 300;
  console.log(
    ok
      ? `PASS: ${first.animals} animals drawn (${Object.keys(first.species).join(', ')}), ${moved} moved, activities ${[...acts].join('/')}, ${second.calls} calls, ${second.tris} tris${fled ? ', flee observed' : ''}`
      : 'FAIL',
  );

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
