// Headless browser check for Step 4.3: does the character run out of food, walk
// to the supermarket, buy, and then eat? Drives the app with Chrome DevTools
// Protocol. Not part of the test suite; run manually:
//   node scripts/check-shop.mjs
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('Chrome DevTools endpoint never came up');
}

try {
  const page = await target();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let nextId = 1;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const n = nextId++;
      pending.set(n, res);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2000);

  let ready = false;
  for (let i = 0; i < 40 && !ready; i += 1) {
    ready = await evaluate('Boolean(window.__state && window.__worker && window.__shop)');
    if (!ready) await sleep(250);
  }
  if (!ready) throw new Error('app never became ready');

  const boxes = await evaluate(
    'window.__shop ? { boxes: window.__shop.shop.boxes.length, children: window.__shop.mesh.group.children.length, objects: window.__shop.shop.registry.all().map((o) => o.id) } : null',
  );

  await evaluate('window.__worker.postMessage({ speed: 20 }); true');

  // Force an empty pantry through the debug handle so the shop trip happens now.
  await evaluate('window.__setFoodStock && window.__setFoodStock(0); true');

  let sawBuy = null;
  const seen = new Set();
  for (let i = 0; i < 240; i += 1) {
    await sleep(500);
    const info = await evaluate(
      `(() => {
        const s = window.__state;
        if (!s) return null;
        return {
          at: s.hour + ':' + s.minute,
          action: s.action,
          food: window.__foodStock ? window.__foodStock() : null,
          stats: window.__renderer ? window.__renderer.info.render : null,
        };
      })()`,
    );
    if (!info) continue;
    if (info.action) seen.add(info.action.kind + (info.action.kind === 'buy' ? '' : ''));
    if (info.action?.kind === 'buy' && !sawBuy) sawBuy = info;
    if (sawBuy && info.action?.kind === 'eat') {
      sawBuy.ateAfter = { at: info.at, food: info.food };
      break;
    }
  }

  const stats = await evaluate(
    'window.__renderer ? { calls: window.__renderer.info.render.calls, tris: window.__renderer.info.render.triangles } : null',
  );
  console.log(JSON.stringify({ boxes, sawBuy, kinds: [...seen], stats }, null, 2));
  ws.close();
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    /* locked; harmless */
  }
}
