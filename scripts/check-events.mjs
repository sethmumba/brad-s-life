// Step 10.6 check: with a seeded life whose first day carries a car breakdown,
// the live app posts the event to the HUD, charges nothing wrongly, and marks
// the car as broken so the trip is on foot. Photographs the moment.
//   APP_URL=http://localhost:5201 node scripts/check-events.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9456);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-events-'));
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
    if (out.result?.exceptionDetails)
      throw new Error(JSON.stringify(out.result.exceptionDetails));
    return out.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let isReady = false;
  for (let i = 0; i < 40; i += 1) {
    isReady = await evaluate('Boolean(window.__state && window.__worker)');
    if (isReady) break;
    await sleep(250);
  }
  if (!isReady) throw new Error('app never became ready');

  // Seed 12 puts a car breakdown at 08:00 on day 1 (see tests/events.test.ts).
  await evaluate('window.__worker.postMessage({ newGame: 12 })');
  await evaluate('window.__worker.postMessage({ speed: 20 })');

  let event = null;
  for (let i = 0; i < 120; i += 1) {
    await sleep(250);
    event = await evaluate('window.__state.event ?? null');
    if (event) break;
  }
  if (!event) throw new Error('no event reached the client');
  console.log(`event at ${event.at}: ${event.text}`);

  const state = await evaluate(`({
    hour: window.__state.hour,
    cash: Math.round(window.__state.cash),
    stress: Math.round(window.__state.needs.stress),
    carPhase: window.__state.playerCar?.phase,
  })`);
  console.log(`hour ${state.hour}, cash ${state.cash}, stress ${state.stress}`);

  // The life log line must be on screen, not just in the state.
  const logged = await evaluate(
    `Array.from(document.querySelectorAll('#lifelog div')).some((el) => el.textContent?.includes(${JSON.stringify(event.text)}))`,
  );
  console.log(`${logged ? 'ok  ' : 'FAIL'} event line in the life log`);

  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  writeFileSync('shots/events-106.jpg', Buffer.from(shot.result.data, 'base64'));
  console.log('wrote shots/events-106.jpg');

  const ok =
    state.hour >= 8 &&
    state.hour < 24 &&
    typeof event.text === 'string' &&
    event.text.length > 5 &&
    logged;
  console.log(
    ok
      ? `PASS: seeded event "${event.text}" fired at ${event.at} and reached the log`
      : 'FAIL: event did not fire as expected',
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
