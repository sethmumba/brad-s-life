// Headless browser check for Step 4.5: does the HUD show the wallet, and does
// cash move as the character works? Drives the app with Chrome DevTools Protocol.
// Not part of the test suite; run manually: node scripts/check-money.mjs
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

  let up = false;
  for (let i = 0; i < 40; i += 1) {
    up = await evaluate(send, 'Boolean(window.__state && window.__worker)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const read = () =>
    evaluate(
      send,
      `(() => {
        const s = window.__state;
        const hud = document.getElementById('hud');
        const day = Math.floor(s.totalSeconds / 86400) + 1;
        return {
          at: s.hour + ':' + s.minute,
          day,
          cash: s.cash === undefined ? null : Math.round(s.cash * 10) / 10,
          debt: s.debt === undefined ? null : Math.round(s.debt * 10) / 10,
          wallet: hud ? hud.textContent.includes('cash') : false,
          action: s.action,
        };
      })()`,
    );

  const start = await read();
  await evaluate(send, `window.__worker.postMessage({ speed: 20 }); true`);

  // Wait for work to start so pay accrues, then let it run.
  let work = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(500);
    const info = await read();
    if (info.action?.kind === 'work') {
      work = info;
      break;
    }
  }
  let end = work;
  if (work) {
    for (let i = 0; i < 20; i += 1) {
      await sleep(500);
      end = await read();
      if (end.action?.kind !== 'work') break;
    }
  }

  console.log(JSON.stringify({ start, workAt: work && work.at, end }, null, 2));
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
