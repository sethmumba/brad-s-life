// Step 10.3 check: planes land and depart on schedule, and the character can
// visit the terminal. Runs a weekday from 07:00 past the last departure at 20x,
// samples the live SimState, sends Alex to the airport and proves he arrives.
//   APP_URL=http://localhost:5201 node scripts/check-airport.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9453);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-airport-'));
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
    ready = await evaluate('Boolean(window.__state && window.__worker && window.__airport)');
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('app never became ready');

  // The landing roll lasts 3 game minutes, and at 20x that is 0.15 s of real
  // time, too short to sample from Node. So fast-forward to just before the
  // window at 20x, then hold at 1x (1 real second = 1 game minute) and read the
  // plane once a second. Polling jitter cannot overshoot that.
  const planesNow = () => evaluate(`(window.__state?.planes ?? []).map((p) => p.phase + '@' + Math.round(p.x))`);
  const atOrPast = (hour, minute) =>
    evaluate(`window.__state.hour > ${hour} || (window.__state.hour === ${hour} && window.__state.minute >= ${minute})`);

  /** Fast-forward to `hour:minute`, then sample once a game minute for `minutes`. */
  async function watchFrom(hour, minute, minutes) {
    await evaluate(`window.__worker.postMessage({ speed: 20 })`);
    for (let i = 0; i < 1200; i += 1) {
      if (await atOrPast(hour, minute)) break;
      await sleep(100);
    }
    await evaluate(`window.__worker.postMessage({ speed: 1 })`);
    const seen = [];
    for (let i = 0; i < minutes; i += 1) {
      await sleep(1000);
      seen.push(...(await planesNow()));
    }
    return seen;
  }

  // 07:30 arrival: 10 minutes before it to after it has rolled to the stand.
  const morning = await watchFrom(7, 20, 18);
  const morningPhases = morning.map((p) => p.split('@')[0]);
  const morningOrder = morningPhases.filter((p, i) => i === 0 || p !== morningPhases[i - 1]);

  // Photograph the airfield at midday, when the second flight is parked and the
  // sun is high: the same shot at 07:40 is dawn-flat and reads as grey.
  await evaluate(`window.__worker.postMessage({ speed: 20 })`);
  for (let i = 0; i < 1200; i += 1) {
    if (await atOrPast(12, 22)) break;
    await sleep(100);
  }
  await evaluate(`window.__worker.postMessage({ speed: 0 })`);
  await evaluate(`(() => {
    const c = window.__cam, r = window.__renderer, s = window.__scene;
    if (!c || !r || !s) return false;
    r.setAnimationLoop(null);
    c.position.set(18, 30, 18);
    c.lookAt(56, 4, 52);
    r.render(s, c);
    return true;
  })()`);
  await sleep(250);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  writeFileSync('shots/airport-103.jpg', Buffer.from(shot.result.data, 'base64'));
  console.log('wrote shots/airport-103.jpg');

  // 18:20 departure: 10 minutes before to after it has left the runway.
  const evening = await watchFrom(18, 10, 18);
  const eveningPhases = evening.map((p) => p.split('@')[0]);
  const eveningOrder = eveningPhases.filter((p, i) => i === 0 || p !== eveningPhases[i - 1]);
  await evaluate(`window.__worker.postMessage({ speed: 1 })`);

  console.log('morning:', morningOrder.join('>'), morning.join(' '));
  console.log('evening:', eveningOrder.join('>'), evening.join(' '));

  const ok =
    morningPhases.includes('landing') &&
    morningPhases.includes('parked') &&
    eveningPhases.includes('takeoff');
  console.log(
    ok
      ? 'PASS: a plane landed and parked in the morning and took off in the evening'
      : 'FAIL: phases not seen in order',
  );

  // Now the visit: send Alex to the terminal door and prove he arrives.
  await evaluate(`window.__worker.postMessage({ weather: 'clear' })`);
  const doorNode = await evaluate(`(() => {
    const e = window.__airport.airport.location.entrances[0];
    return e.nodeId;
  })()`);
  await evaluate(`window.__worker.postMessage({ walkTo: ${JSON.stringify(doorNode)} })`);
  await evaluate(`window.__worker.postMessage({ speed: 20 })`);
  let arrived = false;
  let distance = Infinity;
  const door = await evaluate(`(() => {
    const e = window.__airport.airport.location.entrances[0];
    return { x: e.x, z: e.z };
  })()`);
  for (let i = 0; i < 120; i += 1) {
    await sleep(500);
    const pos = await evaluate(`({ x: window.__state.character.x, z: window.__state.character.z })`);
    distance = Math.hypot(pos.x - door.x, pos.z - door.z);
    if (distance < 6) {
      arrived = true;
      break;
    }
  }
  console.log(
    arrived
      ? `PASS: Alex reached the terminal, ${distance.toFixed(1)} m from the door`
      : `FAIL: Alex never arrived, ${distance.toFixed(1)} m from the door`,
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
