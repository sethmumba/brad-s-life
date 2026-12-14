// Headless browser check for Step 10.1: does the north look like working farms?
// Reads the farm data, the crop-field colours, the livestock in SimState and the
// farmer at her shop, then screenshots the farmland.
//   APP_URL=http://localhost:5201 node scripts/check-farm.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9351);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-farm-'));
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

const READ = `(() => {
  const s = window.__state;
  const farm = window.__farm;
  const species = {};
  for (const a of s?.animals ?? []) species[a.species] = (species[a.species] ?? 0) + 1;
  return {
    time: s ? String(s.hour).padStart(2,'0') + ':' + String(s.minute).padStart(2,'0') : null,
    season: s?.season ?? null,
    paddocks: farm?.farm.paddocks.length ?? -1,
    fields: farm?.farm.fields.length ?? -1,
    fieldColours: (farm?.farm.fields ?? []).map((f) => f.crop),
    species,
    farmerAt: (s?.npcs ?? []).find((n) => n.id === 'npc_farmer')?.action ?? null,
    dayCafes: (s?.crowd?.counts ?? []).length,
    calls: window.__renderer?.info.render.calls,
    tris: window.__renderer?.info.render.triangles,
  };
})()`;

async function shot(send) {
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
  return res.result?.data ?? '';
}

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
    up = await evaluate(send, 'Boolean(window.__state && window.__worker && window.__farm)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  const first = await evaluate(send, READ);
  console.log('first ', JSON.stringify(first));

  // Does a season change re-colour the fields? Step 12.3: fields are instanced
  // slabs tinted per instance on the shared atlas material, so read the
  // instance colour (RGB, hex-normalised) rather than a per-material colour.
  const colours = await evaluate(
    send,
    `(() => {
      const farm = window.__farm;
      const read = () => {
        const out = [];
        farm.fields.group.traverse((o) => {
          // Only the field slabs are tagged; tracks and chunks are skipped.
          if (!o.isInstancedMesh || !o.userData.field || !o.instanceColor) return;
          const a = o.instanceColor.array;
          out.push(Math.round(a[0] * 255).toString(16).padStart(2, '0')
            + Math.round(a[1] * 255).toString(16).padStart(2, '0')
            + Math.round(a[2] * 255).toString(16).padStart(2, '0'));
        });
        return out;
      };
      const out = {};
      for (const season of ['spring', 'summer', 'autumn', 'winter']) {
        farm.fields.setSeason(season);
        out[season] = read();
      }
      // Put it back to the live season.
      farm.fields.setSeason(window.__state.season);
      return out;
    })()`,
  );
  const winterAllBare = new Set(colours.winter).size === 1;
  const autumnDiffers = JSON.stringify(colours.autumn) !== JSON.stringify(colours.winter);
  console.log('seasons', JSON.stringify(colours));

  // Frame the farmland from above, so the screenshot shows fields and farms.
  const shotBefore = await shot(send);
  await evaluate(
    send,
    `(() => {
      const c = window.__cam, r = window.__renderer, s = window.__scene;
      if (!c || !r || !s) return false;
      r.setAnimationLoop(null);
      c.position.set(-45, 55, 10);
      c.lookAt(-45, 0, -60);
      r.render(s, c);
      return true;
    })()`,
  );
  await sleep(500);
  const farmShot = await shot(send);
  console.log(`shot ${shotBefore.length} bytes, farm shot ${farmShot.length} bytes`);

  const species = first.species ?? {};
  const livestock = (species.cow ?? 0) + (species.sheep ?? 0) + (species.pig ?? 0) + (species.chicken ?? 0);
  const ok =
    first.paddocks === 4 &&
    first.fields === 4 &&
    livestock === 14 &&
    winterAllBare &&
    autumnDiffers &&
    (first.calls ?? 999) < 300;
  console.log(
    ok
      ? `PASS: 4 farms, 4 fields, ${livestock} livestock in SimState, crops ${JSON.stringify(first.fieldColours)}, winter all bare, autumn differs, ${first.calls} calls, ${first.tris} tris, farmer action ${first.farmerAt}`
      : 'FAIL',
  );
  if (!(first.paddocks === 4)) console.log('  paddocks', first.paddocks);
  if (!(first.fields === 4)) console.log('  fields', first.fields);
  if (!(livestock === 14)) console.log('  livestock', livestock, species);
  if (!winterAllBare) console.log('  winter not bare', colours.winter);
  if (!autumnDiffers) console.log('  autumn == winter', colours.autumn);
  if (!((first.calls ?? 999) < 300)) console.log('  too many draw calls', first.calls);

  close();
} finally {
  chrome.kill();
  await sleep(1200);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Windows keeps the profile dir locked a moment after kill; harmless.
  }
}
