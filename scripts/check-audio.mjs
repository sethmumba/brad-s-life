// Headless browser check for Step 11.5: the ambient beds start on the first
// gesture, follow distance/time/weather, and the mute toggle silences them and
// persists. Drives the app with Chrome DevTools Protocol. Not part of the test
// suite; run manually with the dev server up:
//   node scripts/check-audio.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9345);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-audio-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--autoplay-policy=no-user-gesture-required',
  '--mute-audio',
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
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      // Not up yet.
    }
    await sleep(200);
  }
  throw new Error('Chrome DevTools endpoint never came up');
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const errors = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params?.exceptionDetails?.text ?? 'exception');
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      errors.push((msg.params.args ?? []).map((a) => a.value ?? a.description).join(' '));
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
  return { ready, send, close: () => ws.close(), errors };
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
}

let failures = 0;
const check = (ok, label, detail) => {
  console.log(ok ? `PASS: ${label}` : `FAIL: ${label}`, detail ?? '');
  if (!ok) failures += 1;
};

const gesture = (x, y) => `(() => {
  const el = window.__renderer.domElement;
  el.dispatchEvent(new PointerEvent('pointerdown', { clientX: ${x}, clientY: ${y}, bubbles: true }));
  el.dispatchEvent(new PointerEvent('pointerup', { clientX: ${x}, clientY: ${y}, bubbles: true }));
  window.dispatchEvent(new PointerEvent('pointerdown', { clientX: ${x}, clientY: ${y} }));
  return true;
})()`;

try {
  const page = await target();
  const { ready, send, close, errors } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);

  let up = false;
  for (let i = 0; i < 40; i += 1) {
    up = await evaluate(send, 'Boolean(window.__state && window.__ambient && window.__ambientMix)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');
  await sleep(1200);

  const before = await evaluate(send, '({ started: window.__ambient.started, muted: window.__ambient.muted })');
  check(before.started === false, 'audio waits for a gesture (autoplay policy)', JSON.stringify(before));

  // First pointer gesture starts the context.
  await evaluate(send, gesture(640, 500));
  await sleep(900);
  const started = await evaluate(
    send,
    '(() => ({ started: window.__ambient.started, muted: window.__ambient.muted, mix: window.__ambientMix }))()',
  );
  console.log('started', JSON.stringify(started));
  check(started.started === true, 'first click starts the audio context', String(started.started));
  check(started.muted === false, 'sound starts unmuted', String(started.muted));

  // The mix is computed from Alex's position each frame; run the clock so the
  // hour curve is alive, then read the bed gains the frame loop wrote.
  await evaluate(send, `window.__worker.postMessage({ speed: 20 })`);
  await sleep(2500);
  await evaluate(send, `window.__worker.postMessage({ speed: 0 })`);
  await sleep(300);
  const live = await evaluate(send, '({ ...window.__ambientMix })');
  console.log('live mix', JSON.stringify(live));
  check(
    live.traffic >= 0 && live.birds >= 0 && live.rain >= 0,
    'all three bed gains are finite and non-negative',
    JSON.stringify(live),
  );
  check(live.traffic > 0, 'some traffic bed is audible in town', String(live.traffic.toFixed(3)));

  // Mute: everything drops to zero, and the choice persists.
  await evaluate(send, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }))`);
  await sleep(500);
  const muted = await evaluate(
    send,
    '(() => ({ muted: window.__ambient.muted, mix: { ...window.__ambientMix }, stored: localStorage.getItem("lifesim.muted") }))()',
  );
  console.log('muted', JSON.stringify(muted));
  check(muted.muted === true, 'N mutes the ambient sound', String(muted.muted));
  check(muted.mix.birds === 0 && muted.mix.traffic === 0 && muted.mix.rain === 0, 'muted mix is silent', JSON.stringify(muted.mix));
  check(muted.stored === '1', 'the mute choice is remembered', String(muted.stored));

  // Unmute restores the beds.
  await evaluate(send, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' }))`);
  await sleep(500);
  const unmuted = await evaluate(
    send,
    '(() => ({ muted: window.__ambient.muted, stored: localStorage.getItem("lifesim.muted") }))()',
  );
  check(unmuted.muted === false && unmuted.stored === '0', 'N unmutes and clears the stored flag', JSON.stringify(unmuted));

  check(errors.length === 0, 'no console errors', JSON.stringify(errors.slice(0, 5)));
  console.log(failures === 0 ? 'PASS: step 11.5 ambient sound' : `FAIL: ${failures} checks`);
  close();
} finally {
  chrome.kill();
  await sleep(1200);
  for (let i = 0; i < 20; i += 1) {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
      break;
    } catch {
      await sleep(200);
    }
  }
}
