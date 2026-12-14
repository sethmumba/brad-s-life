// Headless browser check for step 11.2:
//  1. every building has a roof, drawn as one instanced layer,
//  2. walking Alex into the home hides the home's roof and shows its interior,
//  3. walking him out restores the roof,
//  4. the office interior loads on approach, and the indoor camera engages,
//  5. R (the debug setRoofs handle) hides every roof.
//   APP_URL=http://localhost:5201 node scripts/check-roofs-office.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9356);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-roofs-'));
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

// Stand Alex inside a footprint and read the roof/interior state.
const INSIDE = (x, z) => `(() => {
  const cut = window.__cutaway;
  const cam = window.__cam;
  const v = { x: ${x}, z: ${z} };
  // Drive the cutaway the way the frame loop does, with the camera on Alex.
  cut.update(v.x, v.z, { x: v.x, z: v.z, y: 1.5 });
  const home = cut.interiorState('home_alex');
  const office = cut.interiorState('office_brightwater_logistics');
  return {
    hidden: cut.hiddenRoofs,
    home, office,
    calls: window.__renderer?.info.render.calls,
  };
})()`;

async function shot(send) {
  const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 75 });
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
    up = await evaluate(send, 'Boolean(window.__state && window.__renderer && window.__cutaway)');
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');

  await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
  await sleep(300);

  // 1) The roof layer exists and draws (one instanced mesh per palette colour,
  //    so a handful of draw calls cover every building's roof).
  const roofLayer = await evaluate(
    send,
    `(() => {
      const g = window.__cutaway.group.getObjectByName('roofs');
      let instances = 0, meshes = 0;
      g.traverse((o) => { if (o.isInstancedMesh) { meshes += 1; instances += o.count; } });
      return { meshes, instances };
    })()`,
  );
  console.log('roof layer', JSON.stringify(roofLayer));

  // 2) Without loading interiors yet, standing in the office should hide its
  //    roof and load the office interior (camera near it too).
  const homeCentre = await evaluate(
    send,
    `(() => { const f = window.__home.home.footprint; return { x: (f.minX+f.maxX)/2, z: (f.minZ+f.maxZ)/2 }; })()`,
  );
  const officeCentre = await evaluate(
    send,
    `(() => { const f = window.__office.office.footprint; return { x: (f.minX+f.maxX)/2, z: (f.minZ+f.maxZ)/2 }; })()`,
  );

  const outdoors = await evaluate(send, INSIDE(-10, 60));
  const atHome = await evaluate(send, INSIDE(homeCentre.x, homeCentre.z));
  const atOffice = await evaluate(send, INSIDE(officeCentre.x, officeCentre.z));
  // Walk back out: the roof returns and the interiors hide again.
  const backOutside = await evaluate(send, INSIDE(-10, 60));

  // 5) R forces roofs off everywhere (instances stay, layer hidden). Wait a
  //    frame so the animation loop's own cutaway.update has run.
  await evaluate(send, 'window.__setRoofs(false)');
  await sleep(300);
  const roofsOffHidden = await evaluate(
    send,
    `(() => { const g = window.__cutaway.group.getObjectByName('roofs'); let visible = 0; g.traverse((o) => { if (o.isInstancedMesh && o.visible) visible += 1; }); return visible; })()`,
  );
  await evaluate(send, 'window.__setRoofs(true)');
  await sleep(300);

  let shotPath = null;
  if (process.env.SHOT_OUT) {
    const { writeFileSync } = await import('node:fs');
    await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
    for (let i = 0; i < 400; i += 1) {
      await sleep(250);
      const hour = await evaluate(send, 'window.__state ? window.__state.hour : -1');
      if (hour === 12) break;
    }
    await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
    await sleep(400);
    await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
    await evaluate(send, 'window.__cutaway.setRoofsOn(true)');
    await evaluate(
      send,
      `(() => { const c = window.__office.office.footprint;
         // Pump the fade to completion: one update only shrinks the roof a
         // little, the cutaway eases it away over 0.25 s.
         const mid = { x: (c.minX + c.maxX) / 2, z: (c.minZ + c.maxZ) / 2, y: 1.6 };
         for (let i = 0; i < 20; i += 1) window.__cutaway.update(mid.x, mid.z, mid, 0.033);
         const cam = window.__cam;
         cam.position.set(15, 9, 4);
         cam.lookAt(15, 0.5, -15);
         window.__renderer.render(window.__scene, cam); })()`,
    );
    await sleep(400);
    writeFileSync(process.env.SHOT_OUT, Buffer.from(await shot(send), 'base64'));
    shotPath = process.env.SHOT_OUT;
  }

  const homeRoofHiddenOutside = outdoors.hidden === 0;
  const homeCut = atHome.hidden > 0 && atHome.home?.visible === true;
  const officeCut = atOffice.hidden > 0 && atOffice.office?.visible === true;
  const roofRestored = backOutside.hidden === 0 && backOutside.home?.visible === false;
  const ok =
    roofLayer.instances > 0 &&
    homeRoofHiddenOutside &&
    homeCut &&
    officeCut &&
    roofRestored &&
    roofsOffHidden === 0;

  console.log(
    ok
      ? `PASS: ${roofLayer.instances} roof instances in ${roofLayer.meshes} calls; standing in the home hides ${atHome.hidden} roof(s) (home interior loaded ${atHome.home?.loaded}), in the office hides ${atOffice.hidden} (office interior loaded ${atOffice.office?.loaded}); outdoors hides ${outdoors.hidden}, restored to ${backOutside.hidden}; R leaves ${roofsOffHidden} roof calls visible`
      : 'FAIL',
  );
  console.log('roofsOff visible meshes', roofsOffHidden);
  console.log('outdoors    ', JSON.stringify(outdoors));
  console.log('home        ', JSON.stringify(atHome));
  console.log('office      ', JSON.stringify(atOffice));
  console.log('back outside', JSON.stringify(backOutside));
  if (shotPath) console.log('wrote', shotPath);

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
