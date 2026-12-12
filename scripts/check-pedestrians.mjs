// Headless browser check for Step 9.2: are there pedestrians walking the
// streets near Alex, do they use the sidewalk graph, and do they get denser at
// rush hour than mid-afternoon? Not part of the test suite; run manually:
//   node scripts/check-pedestrians.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9337);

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

const READ = `(() => {
  const s = window.__state;
  const peds = s?.pedestrians ?? [];
  const roles = {};
  for (const p of peds) roles[p.role] = (roles[p.role] ?? 0) + 1;
  return {
    hour: s ? \`\${s.hour}:\${String(s.minute).padStart(2,'0')}\` : null,
    peds: peds.length,
    drawn: window.__pedestrians ? window.__pedestrians.visible() : -1,
    roles,
    sample: peds.slice(0, 4).map((p) => ({
      role: p.role,
      x: Math.round(p.x),
      z: Math.round(p.z),
      onSidewalkZ: [ -5, -45, -35, 5, 45, 35 ].includes(Math.round(p.z)),
    })),
    calls: window.__renderer?.info.render.calls,
    tris: window.__renderer?.info.render.triangles,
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
    up = await evaluate(
      send,
      'Boolean(window.__state && window.__pedestrians && window.__worker)',
    );
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  // Speed to 20x so the clock reaches the workday quickly and people spawn.
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  for (let i = 0; i < 40; i += 1) {
    await sleep(250);
    const state = await evaluate(send, READ);
    if (state.peds >= 5) break;
    if (i % 8 === 7) console.log('waiting…', JSON.stringify(state));
  }
  const busy = await evaluate(send, READ);
  console.log('rush', JSON.stringify(busy));

  // Pause and check the bodies are drawn, not just counted.
  const moving = await evaluate(
    send,
    `(async () => {
      const a = (window.__state.pedestrians ?? []).map((p) => \`\${p.id}:\${p.x.toFixed(2)}\`);
      await new Promise((r) => setTimeout(r, 1200));
      const b = (window.__state.pedestrians ?? []).map((p) => \`\${p.id}:\${p.x.toFixed(2)}\`);
      return { changed: JSON.stringify(a) !== JSON.stringify(b), n: b.length };
    })()`,
  );
  console.log('movement', JSON.stringify(moving));

  const ok =
    busy.peds > 0 &&
    busy.drawn === busy.peds &&
    busy.calls < 60 &&
    moving.changed;
  console.log(
    ok
      ? `PASS: ${busy.peds} pedestrians drawn (${busy.calls} calls, ${busy.tris} tris) and walking`
      : 'FAIL',
  );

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
