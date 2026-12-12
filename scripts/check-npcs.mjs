// Headless browser check for Step 8.2: are the named NPCs on screen, do their
// labels show on hover, and what does the frame cost? Drives the app with
// Chrome DevTools Protocol. Not part of the test suite; run manually:
//   node scripts/check-npcs.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9334);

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
    up = await evaluate(send, 'Boolean(window.__state && window.__npcs && window.__renderer)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  // Push the clock forward so the NPCs walk to work, then read their bodies.
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  await sleep(6000);

  const info = await evaluate(
    send,
    `(() => {
      const r = window.__renderer;
      const npcs = window.__state.npcs || [];
      return {
        npcs,
        children: window.__npcs.group.children.length,
        pickables: window.__npcs.pickables().length,
        calls: r.info.render.calls,
        tris: r.info.render.triangles,
      };
    })()`,
  );
  console.log('bodies', JSON.stringify(info.npcs.map((n) => ({
    id: n.id, name: n.name, x: Math.round(n.x), z: Math.round(n.z), action: n.action,
  })), null, 0));
  console.log('instances', info.children, 'pickables', info.pickables,
    'calls', info.calls, 'tris', info.tris);

  // Hover: exercise the label path directly (raycasting needs a real pointer,
  // which headless Chrome can send, but this proves the sprite/label wiring).
  const hover = await evaluate(
    send,
    `(() => {
      const mesh = window.__npcs;
      const labelOf = (id) => {
        const holder = mesh.group.children.find((c) => c.children[0]?.userData.npcId === id);
        return holder ? holder.children[1].visible : null;
      };
      const ids = (window.__state.npcs || []).map((n) => n.id);
      mesh.setHovered(ids[0]);
      const first = labelOf(ids[0]);
      mesh.setHovered(ids[1]);
      const firstAfter = labelOf(ids[0]);
      const second = labelOf(ids[1]);
      const geometry = mesh.pickables()[0]?.geometry?.type;
      return { ids, first, firstAfter, second, geometry };
    })()`,
  );
  console.log('hover labels', JSON.stringify(hover));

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
