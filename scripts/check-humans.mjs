// Headless browser check for Step 11.3 (low-poly humans, baked VAT, instanced).
// Not part of the test suite; run manually:
//   APP_URL=http://localhost:5202 node scripts/check-humans.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9355);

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
  const errors = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.text + ' ' + (msg.params.exceptionDetails.exception?.description ?? ''));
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

const run = async (send) => {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: APP_URL });
  await sleep(2500);
};

const shot = async (send, path) => {
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
  writeFileSync(path, Buffer.from(res.result.data, 'base64'));
  console.log('shot', path);
};

const READ = `(() => {
  const r = window.__renderer;
  const people = window.__pedestrians;
  return {
    hour: window.__state ? window.__state.hour + ':' + String(window.__state.minute).padStart(2,'0') : null,
    calls: r.info.render.calls,
    tris: r.info.render.triangles,
    programs: r.info.programs ? r.info.programs.length : -1,
    materials: r.info.memory ? r.info.memory.textures : -1,
    pedestrians: people ? people.visible() : -1,
    npcs: window.__npcs ? window.__npcs.ids().length : -1,
    crowd: window.__crowd ? window.__crowd.visible() : -1,
    characterClip: (() => {
      const g = window.__character;
      const mesh = g && g.children[0];
      const a = mesh && mesh.geometry && mesh.geometry.attributes.aAnim;
      return a ? { row: a.array[0], phase: +a.array[1].toFixed(2) } : null;
    })(),
  };
})()`;

let failures = 0;
const check = (ok, label, detail) => {
  console.log(ok ? `PASS: ${label}` : `FAIL: ${label}`, detail ?? '');
  if (!ok) failures += 1;
};

try {
  const page = await target();
  const { ready, send, close, errors } = cdp(page.webSocketDebuggerUrl);
  await ready;
  await run(send);

  let up = false;
  for (let i = 0; i < 40; i += 1) {
    up = await evaluate(
      send,
      'Boolean(window.__state && window.__pedestrians && window.__worker && window.__officePeople)',
    );
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  await sleep(2000);
  const street = await evaluate(send, READ);
  console.log('street', JSON.stringify(street));
  check(street.calls > 0, 'scene renders', `${street.calls} calls, ${street.tris} tris`);
  check(
    street.characterClip !== null && street.characterClip.row >= 0,
    'character body is a human VAT instance',
    JSON.stringify(street.characterClip),
  );

  // A full day's daytime crowd: run the sim fast, then look at the park.
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  await sleep(7000);
  const busy = await evaluate(send, READ);
  console.log('busy', JSON.stringify(busy));
  await shot(send, 'shots/step113-street.jpg');

  // Close-up of Alex: pin the camera near him and check the body reads as a
  // person (one VAT instance, distinct head/torso/legs instead of a capsule).
  const closeUp = `(() => {
    const c = window.__cam, r = window.__renderer, p = window.__character.position;
    r.setAnimationLoop(null);
    c.position.set(p.x + 1.4, 1.35, p.z + 1.9);
    c.lookAt(p.x, 0.95, p.z);
    r.render(window.__scene, c);
    return true;
  })()`;
  await evaluate(send, closeUp);
  await sleep(400);
  await shot(send, 'shots/step113-alex.jpg');
  await evaluate(send, closeUp); // the loop is pinned, so draw once more for the shot
  await sleep(120);
  await shot(send, 'shots/step113-alex-close.jpg');

  // Office coworkers exist and sit.
  const office = await evaluate(
    send,
    `(() => {
      const o = window.__officePeople;
      const g = o.mesh.geometry;
      return { count: g.instanceCount, animRow: g.attributes.aAnim.array[0], name: o.mesh.name };
    })()`,
  );
  console.log('office', JSON.stringify(office));
  check(office.count === 2, 'two coworkers seated in the office', JSON.stringify(office));
  // The 'sit' clip row, from the shared clip order.
  check(office.animRow === 32, 'coworkers play the sit clip', String(office.animRow));

  // The old capsule *people* must be gone from the scene; animals still use
  // capsules, so count only the four people groups.
  const capsules = await evaluate(
    send,
    `(() => {
      let n = 0;
      const roots = [window.__character, window.__npcs?.group, window.__crowd?.group, window.__pedestrians?.group];
      for (const root of roots) {
        root?.traverse((o) => {
          if (o.geometry && o.geometry.type === 'CapsuleGeometry') n += 1;
        });
      }
      return n;
    })()`,
  );
  check(capsules === 0, 'no capsule people left in the scene', String(capsules));

  const shaderErrors = errors.filter((e) => /shader|glsl|compile|program/i.test(e));
  check(shaderErrors.length === 0, 'no shader errors in the console', JSON.stringify(shaderErrors));
  if (errors.length) console.log('console errors:', JSON.stringify(errors.slice(0, 5), null, 1));

  console.log(failures === 0 ? 'PASS: step 11.3 humans' : `FAIL: ${failures} checks`);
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
