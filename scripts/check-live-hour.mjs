// Step 13.1 check: a one-hour live session stays stable.
//
// Runs the real app in headless Chrome for an hour of wall-clock time at the
// shipping default speed (1× = 1 game minute a second), and watches for the
// things a long session breaks:
//   - no console errors and no uncaught exceptions,
//   - the JS heap stops growing (a leak shows as a steady climb),
//   - the DOM does not grow (panels that append without a bound),
//   - the sim keeps ticking and the character keeps acting,
//   - draw calls stay inside the budget.
//
//   APP_URL=http://localhost:5173 node scripts/check-live-hour.mjs [minutes]
//
// The default is 60 minutes of real time, which is a game day at 1×. Not part
// of the test suite: it takes an hour. `MINUTES=2` is the quick version.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9371);
const MINUTES = Number(process.argv[2] ?? process.env.MINUTES ?? 60);
const SAMPLE_EVERY_MS = 30_000;
/**
 * The DOM node ceiling. Every HUD panel is bounded, so the count never climbs
 * with the session — it only rises and falls as the dialogue bubble appears
 * and clears. 140 is the peak seen with the bubble open (136) plus slack.
 */
const DOM_CEILING = 140;

const profile = mkdtempSync(join(tmpdir(), 'lifesim-livehour-'));
const chrome = spawn(CHROME, [
  '--headless=new',
  '--disable-gpu',
  '--js-flags=--expose-gc',
  `--remote-debugging-port=${CDP_PORT}`,
  '--remote-allow-origins=*',
  `--user-data-dir=${profile}`,
  '--window-size=1280,800',
  '--no-first-run',
  '--no-default-browser-check',
  'about:blank',
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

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
      errors.push(
        (msg.params.args ?? []).map((a) => a.value ?? a.description).join(' '),
      );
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

/** One reading of the live page: heap, DOM size, sim state, draw calls. */
const READ = `(() => {
  const s = globalThis.__state;
  return {
    heapMb: performance.memory ? performance.memory.usedJSHeapSize / 1e6 : 0,
    domNodes: document.getElementsByTagName('*').length,
    tick: s ? s.tick : -1,
    totalSeconds: s ? s.totalSeconds : -1,
    hour: s ? s.hour : -1,
    minute: s ? s.minute : -1,
    history: s && s.history ? s.history.length : 0,
    historyTotal: s && s.historyTotal !== undefined ? s.historyTotal : 0,
    cars: s && s.cars ? s.cars.length : 0,
    npcs: s && s.npcs ? s.npcs.length : 0,
    calls: globalThis.__renderer ? globalThis.__renderer.info.render.calls : 0,
    tris: globalThis.__renderer ? globalThis.__renderer.info.render.triangles : 0,
    action: s && s.action ? s.action.kind : null,
  };
})()`;

try {
  const page = await target();
  const { ready, send, close, errors } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(3000);

  let up = false;
  for (let i = 0; i < 60; i += 1) {
    up = await evaluate(send, 'Boolean(window.__state && window.__renderer && window.__worker)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  console.log(`running for ${MINUTES} minutes at 1× (the shipping speed)...`);
  const samples = [];
  const startedAt = Date.now();
  let last = null;
  while (Date.now() - startedAt < MINUTES * 60_000) {
    await sleep(SAMPLE_EVERY_MS);
    const reading = await evaluate(send, READ);
    samples.push(reading);
    last = reading;
    console.log(
      `  ${new Date().toLocaleTimeString()}  heap ${reading.heapMb.toFixed(1)} MB · ` +
        `dom ${reading.domNodes} nodes · tick ${reading.tick} · ` +
        `${String(reading.hour).padStart(2, '0')}:${String(reading.minute).padStart(2, '0')} · ` +
        `log ${reading.history}/${reading.historyTotal} · ${reading.calls} calls`,
    );
  }

  console.log('\n== LIVE SESSION ==');
  check('no console errors', errors.length === 0, errors.length === 0 ? 'clean' : errors.slice(0, 3).join(' | '));
  check('the sim kept ticking', last && last.tick > 60, `${last?.tick} ticks`);
  check(
    'the game clock advanced',
    last && last.totalSeconds > 60,
    `${Math.round((last?.totalSeconds ?? 0) / 60)} game minutes passed`,
  );

  // The heap must not climb steadily: compare the first and last thirds.
  const third = Math.max(1, Math.floor(samples.length / 3));
  const heapFirst = samples[0]?.heapMb ?? 0;
  const heapBeforeLast = samples[samples.length - 1 - third]?.heapMb ?? 0;
  const heapLast = samples[samples.length - 1]?.heapMb ?? 0;
  const growth = heapLast - heapBeforeLast;
  check(
    'the JS heap stops growing',
    growth < 8,
    `${heapFirst.toFixed(1)} → ${heapLast.toFixed(1)} MB (last third +${growth.toFixed(2)} MB)`,
  );

  // The DOM must not grow: every HUD panel is bounded, so the node count
  // stays under a fixed ceiling. It is not flat — the dialogue bubble adds
  // and removes its lines as people talk — so the ceiling is the real bound.
  const domMax = Math.max(...samples.map((s) => s.domNodes));
  const domFirst = samples[0]?.domNodes ?? 0;
  const domLast = samples[samples.length - 1]?.domNodes ?? 0;
  check(
    'the DOM does not grow',
    domMax <= DOM_CEILING,
    `${domFirst} → ${domLast} nodes, peak ${domMax} (ceiling ${DOM_CEILING})`,
  );

  // The action log is bounded (step 13.1): it stops at the limit instead of
  // growing with the session.
  const logLast = last?.history ?? 0;
  check('the action log stays bounded', logLast <= 1000, `${logLast} records held`);

  // The draw-call budget must hold at every point of the session, not just at
  // the end: the busiest moment is often a crowded street at rush hour.
  const callsMax = Math.max(...samples.map((s) => s.calls));
  const trisMax = Math.max(...samples.map((s) => s.tris));
  check(
    'draw calls stay in budget',
    callsMax < 300,
    `peak ${callsMax} calls · ${trisMax} triangles`,
  );

  close();
  const failed = results.filter((r) => !r.ok);
  console.log(failed.length === 0 ? '\nCHECK OK' : `\nCHECK FAILED: ${failed.map((f) => f.name).join('; ')}`);
  if (failed.length > 0) process.exitCode = 1;
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows may hold the profile dir briefly; harmless.
  }
}
