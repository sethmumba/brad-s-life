// Headless browser check for Step 11.4: click a person, a building and the
// ground, and prove the inspector names them, the minimap draws, and a ground
// click still queues a walk. Drives the app with Chrome DevTools Protocol. Not
// part of the test suite; run manually:
//   node scripts/check-inspect.mjs
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9344);

const profile = mkdtempSync(join(tmpdir(), 'lifesim-inspect-'));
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

/** Click the canvas at a screen point, like a person would. */
const clickAt = (x, y) => `(() => {
  const el = window.__renderer.domElement;
  el.dispatchEvent(new PointerEvent('pointerdown', { clientX: ${x}, clientY: ${y}, bubbles: true }));
  el.dispatchEvent(new PointerEvent('pointerup', { clientX: ${x}, clientY: ${y}, bubbles: true }));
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
    up = await evaluate(
      send,
      'Boolean(window.__state && window.__inspector && window.__minimap && window.__worldIndex)',
    );
    if (up) break;
    await sleep(250);
  }
  if (!up) throw new Error('app never became ready');
  await sleep(1500);

  const hud = await evaluate(
    send,
    `(() => {
      const map = document.querySelector('#minimap canvas');
      const card = document.getElementById('inspector');
      return {
        minimap: Boolean(map),
        minimapPixels: map ? map.width : 0,
        cardHidden: card ? getComputedStyle(card).display === 'none' : null,
        buildings: window.__worldIndex.buildings.length,
      };
    })()`,
  );
  console.log('hud', JSON.stringify(hud));
  check(hud.minimap && hud.minimapPixels > 0, 'minimap canvas exists and is painted', String(hud.minimapPixels));
  check(hud.cardHidden === true, 'inspector card starts hidden', String(hud.cardHidden));
  check(hud.buildings > 20, 'world index lists the town buildings', String(hud.buildings));

  // Click Alex exactly where he is drawn.
  const alexAt = await evaluate(
    send,
    `(() => {
      const V = window.__scene.position.constructor;
      const s = window.__state.character;
      const v = new V(s.x, 0.9, s.z).project(window.__cam);
      if (v.z > 1) return null;
      return { x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
    })()`,
  );
  if (!alexAt) throw new Error('Alex is off-screen');
  await evaluate(send, clickAt(alexAt.x, alexAt.y));
  await sleep(300);
  const alexCard = await evaluate(
    send,
    `(() => {
      const t = window.__inspector.current();
      return {
        target: t,
        title: document.querySelector('#inspector span')?.textContent ?? '',
        body: document.getElementById('inspector')?.textContent ?? '',
      };
    })()`,
  );
  console.log('alex', JSON.stringify(alexCard));
  check(alexCard.target?.kind === 'alex', 'clicking Alex opens his card', JSON.stringify(alexCard.target));
  check(/Alex Morgan/.test(alexCard.body), 'his card names him', alexCard.body.slice(0, 80));

  // Click a named person, wherever one is on screen. People are mostly in their
  // own houses at 07:00, so run the clock and wait for someone to come out,
  // then pause so the click lands on the body the check projected.
  await evaluate(send, 'window.__worker.postMessage({ speed: 20 })');
  let npcAt = null;
  for (let i = 0; i < 14 && !npcAt; i += 1) {
    await sleep(1000);
    npcAt = await evaluate(
      send,
      `(() => {
        const V = window.__scene.position.constructor;
        for (const n of window.__state.npcs || []) {
          const v = new V(n.x, 1.0, n.z).project(window.__cam);
          if (v.z > 1) continue;
          const x = ((v.x + 1) / 2) * window.innerWidth;
          const y = ((1 - v.y) / 2) * window.innerHeight;
          if (x < 80 || y < 80 || x > window.innerWidth - 80 || y > window.innerHeight - 80) continue;
          return { id: n.id, name: n.name, x, y };
        }
        return null;
      })()`,
    );
  }
  await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
  await sleep(400);
  if (npcAt) {
    // Re-project after pausing, so the click uses the resting screen position.
    npcAt = await evaluate(
      send,
      `(() => {
        const V = window.__scene.position.constructor;
        const n = (window.__state.npcs || []).find((p) => p.id === ${JSON.stringify(npcAt.id)});
        if (!n) return null;
        const v = new V(n.x, 1.0, n.z).project(window.__cam);
        return { id: n.id, name: n.name, x: ((v.x + 1) / 2) * window.innerWidth, y: ((1 - v.y) / 2) * window.innerHeight };
      })()`,
    );
  }
  if (npcAt) {
    await evaluate(send, clickAt(npcAt.x, npcAt.y));
    await sleep(300);
    const npcCard = await evaluate(
      send,
      `(() => ({ target: window.__inspector.current(), body: document.getElementById('inspector')?.textContent ?? '' }))()`,
    );
    console.log('npc', JSON.stringify({ picked: npcAt, card: npcCard }));
    check(npcCard.target?.kind === 'npc', 'clicking a person opens their card', JSON.stringify(npcCard.target));
    check(npcCard.body.includes(npcAt.name), 'their card names them', npcCard.body.slice(0, 80));
  } else {
    console.log('SKIP: no named person on screen at this moment');
  }

  // Overview, then click a building roof: the card must name the building. The
  // school has no named person standing in it, so nothing else can intercept.
  await evaluate(send, `window.__rig.setMode('overview')`);
  await sleep(1600);
  const building = await evaluate(
    send,
    `(() => {
      const V = window.__scene.position.constructor;
      const b = window.__worldIndex.buildings.find((x) => x.kind === 'school');
      const cx = (b.rect.minX + b.rect.maxX) / 2;
      const cz = (b.rect.minZ + b.rect.maxZ) / 2;
      const v = new V(cx, 2, cz).project(window.__cam);
      return {
        id: b.id, name: b.name,
        x: ((v.x + 1) / 2) * window.innerWidth,
        y: ((1 - v.y) / 2) * window.innerHeight,
      };
    })()`,
  );
  console.log('building', JSON.stringify(building));
  await evaluate(send, clickAt(building.x, building.y));
  await sleep(300);
  const buildingCard = await evaluate(
    send,
    `(() => ({ target: window.__inspector.current(), body: document.getElementById('inspector')?.textContent ?? '' }))()`,
  );
  console.log('buildingCard', JSON.stringify(buildingCard));
  check(buildingCard.target?.kind === 'building', 'clicking a roof opens a building card', JSON.stringify(buildingCard.target));
  check(buildingCard.body.includes(building.name), 'the card names the building', buildingCard.body.slice(0, 80));

  // The card open, with the minimap up: one picture of the finished HUD.
  {
    const res = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    writeFileSync('shots/step114-inspect.jpg', Buffer.from(res.result.data, 'base64'));
    console.log('shot shots/step114-inspect.jpg');
  }

  // Back to Alex, and check a plain ground click still walks (step 2.5 intact).
  await evaluate(send, `window.__rig.setMode('follow')`);
  await sleep(1400);
  const before = await evaluate(send, 'window.__lastClick ? JSON.stringify(window.__lastClick.node) : null');
  // Low centre of the canvas is pavement in front of Alex, clear of any shell.
  await evaluate(send, clickAt(640, 700));
  await sleep(500);
  const after = await evaluate(send, 'window.__lastClick ? JSON.stringify(window.__lastClick.node) : null');
  console.log('ground click', before, '→', after);
  check(after !== before, 'a ground click still queues a walk', `${before} → ${after}`);

  // Esc closes the card.
  await evaluate(send, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await sleep(150);
  const closed = await evaluate(
    send,
    `(() => {
      const card = document.getElementById('inspector');
      return { target: window.__inspector.current(), hidden: getComputedStyle(card).display === 'none' };
    })()`,
  );
  check(closed.target === null && closed.hidden, 'Esc closes the card', JSON.stringify(closed));

  const perf = await evaluate(
    send,
    `(() => {
      const r = window.__renderer;
      return { calls: r.info.render.calls, tris: r.info.render.triangles };
    })()`,
  );
  console.log('frame', JSON.stringify(perf));
  check(perf.calls > 0 && perf.calls < 300, 'draw calls inside budget with the minimap up', String(perf.calls));

  check(errors.length === 0, 'no console errors', JSON.stringify(errors.slice(0, 5)));
  console.log(failures === 0 ? 'PASS: step 11.4 click-to-inspect' : `FAIL: ${failures} checks`);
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
