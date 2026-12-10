// Headless browser check for Step 4.2: does the character walk to the office,
// sit at the desk and get paid? Drives the app with Chrome DevTools Protocol.
// Not part of the test suite; run manually: node scripts/check-office.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9333);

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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve) => {
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  return { ws, ready, send, close: () => ws.close() };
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

try {
  const page = await target();
  const { ready, send, close } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2000);

  // Wait until the client has posted its first SimState (worker is up).
  let ready3 = false;
  for (let i = 0; i < 40; i += 1) {
    ready3 = await evaluate(send, 'Boolean(window.__state && window.__worker)');
    if (ready3) break;
    await sleep(250);
  }
  if (!ready3) {
    const errs = await evaluate(
      send,
      `(() => {
        const s = window.__state;
        return { hasState: Boolean(s), hasWorker: Boolean(window.__worker) };
      })()`,
    );
    throw new Error(`app never became ready: ${JSON.stringify(errs)}`);
  }

  // Force 20x; the starting clock is 07:00 Monday.
  await evaluate(send, `window.__worker.postMessage({ speed: 20 }); true`);

  // Wait for a work action to appear in the life log / state.
  let sawWork = null;
  let moneyStart = null;
  let moneyNow = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(500);
    const info = await evaluate(
      send,
      `(() => {
        const s = window.__state;
        if (!s) return null;
        return {
          at: s.hour + ':' + s.minute,
          action: s.action,
          money: s.needs ? Math.round(s.needs.money * 10) / 10 : null,
          pos: { x: Math.round(s.character.x), z: Math.round(s.character.z) },
        };
      })()`,
    );
    if (!info) continue;
    if (moneyStart === null) moneyStart = info.money;
    moneyNow = info.money;
    if (info.action?.kind === 'work') {
      sawWork = info;
      break;
    }
  }

  // Let the work run a while so pay accrues.
  if (sawWork) {
    const before = moneyNow;
    for (let i = 0; i < 20; i += 1) {
      await sleep(500);
      const info = await evaluate(
        send,
        `(() => {
          const s = window.__state;
          return s ? { money: Math.round(s.needs.money * 10) / 10, action: s.action } : null;
        })()`,
      );
      if (info) moneyNow = info.money;
      if (info?.action?.kind !== 'work') break;
    }
    sawWork.paidFrom = before;
    sawWork.paidTo = moneyNow;
  }

  console.log(JSON.stringify({ sawWork, moneyStart, moneyNow }, null, 2));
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
