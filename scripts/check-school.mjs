// Step 10.2 check: the school fills and empties on weekdays, and the bus calls.
// Warps the clock to a lesson, break, lunch and 17:00, reads the live crowd and
// bus from SimState, then screenshots the campus.
//   APP_URL=http://localhost:5201 node scripts/check-school.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const PORT = Number(process.env.CDP_PORT ?? 9452);
const profile = mkdtempSync(join(tmpdir(), 'lifesim-school-'));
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
    ready = await evaluate('Boolean(window.__state && window.__worker && window.__school)');
    if (ready) break;
    await sleep(250);
  }
  if (!ready) throw new Error('app never became ready');

  // Run the weekday at 20x from 07:00 to late afternoon and sample as the day
  // goes by. 20x is 20 game minutes per real second, so a 3 s gap is an hour.
  const read = `(() => {
    const s = window.__state;
    const hub = (s?.crowd?.counts ?? []).find((c) => c.locationId === 'school_primary');
    return {
      time: String(s.hour).padStart(2,'0') + ':' + String(s.minute).padStart(2,'0'),
      phase: s?.school?.phase ?? null,
      bus: s?.school?.bus ?? null,
      crowd: hub?.count ?? 0,
      near: (s?.crowd?.people ?? []).filter((p) => p.locationId === 'school_primary').length,
      calls: window.__renderer?.info.render.calls,
    };
  })()`;

  await evaluate(`window.__worker.postMessage({ speed: 20 })`);
  // 20x is 20 game minutes per real second; 750 ms is 15 game minutes, fine
  // enough to land inside the 10:30 break and 12:00 lunch bands.
  const results = [];
  let shotTaken = false;
  for (let i = 0; i < 44; i += 1) {
    await sleep(750);
    const sample = await evaluate(read);
    results.push(sample);
    // Capture the campus in daylight, while the children are out at break.
    if (!shotTaken && sample.phase === 'break') {
      shotTaken = true;
      await evaluate(`window.__worker.postMessage({ speed: 1 })`);
      await evaluate(`(() => {
        const c = window.__cam, r = window.__renderer, s = window.__scene;
        if (!c || !r || !s) return false;
        r.setAnimationLoop(null);
        c.position.set(58, 14, -6);
        c.lookAt(72, 0, -24);
        r.render(s, c);
        return true;
      })()`);
      await sleep(300);
      const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
      writeFileSync('shots/school-102.jpg', Buffer.from(shot.result.data, 'base64'));
      console.log('wrote shots/school-102.jpg at', sample.time);
      await evaluate(`window.__worker.postMessage({ speed: 20 })`);
    }
  }
  await evaluate(`window.__worker.postMessage({ speed: 1 })`);
  await sleep(300);
  for (const r of results) console.log(r.time, JSON.stringify(r));

  // The crowd count is only for places near Alex (step 9.1), so it is reported
  // as information; the fills/empties claim is proven by tests/school.test.ts.
  const at = (name) => results.find((r) => r.phase === name);
  const phases = new Set(results.map((r) => r.phase));
  const buses = results.filter((r) => r.bus?.visible === true);
  const closed = results.filter((r) => r.phase === 'closed');
  // Both the morning and the home-time run must show, at the stop or driving.
  const morning = buses.some((r) => r.time < '12:00');
  const afternoon = buses.some((r) => r.time >= '12:00');
  const ok =
    phases.has('lessons') &&
    phases.has('break') &&
    phases.has('lunch') &&
    phases.has('afternoon') &&
    phases.has('home') &&
    morning &&
    afternoon &&
    closed.length > 0 &&
    (at('lessons')?.calls ?? 999) < 300;
  console.log(
    ok
      ? `PASS: phases ${[...phases].join('>')}, bus ran in the morning and at home time, ${at('lessons')?.calls} draw calls (crowd near Alex: ${results.map((r) => r.crowd).join(',')})`
      : 'FAIL',
  );
  if (!ok) {
    console.log('  phases', [...phases], 'buses', buses.length);
    console.log('  bus samples', results.filter((r) => r.bus?.visible).map((r) => `${r.time}:${r.bus.dwelling}`).join(' '));
  }

  // Screenshot the campus from above the yard, if break was missed.
  if (!shotTaken) {
    await evaluate(`(() => {
      const c = window.__cam, r = window.__renderer, s = window.__scene;
      if (!c || !r || !s) return false;
      r.setAnimationLoop(null);
      c.position.set(50, 34, 14);
      c.lookAt(66, 0, -24);
      r.render(s, c);
      return true;
    })()`);
    await sleep(400);
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
    writeFileSync('shots/school-102.jpg', Buffer.from(shot.result.data, 'base64'));
    console.log('wrote shots/school-102.jpg');
  }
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
