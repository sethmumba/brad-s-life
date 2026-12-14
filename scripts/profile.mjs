// Step 12.1 profile: sim tick cost, memory, render cost and LLM spend.
// Prints a baseline report. Run manually:
//   node --env-file-if-exists=.env scripts/profile.mjs
//   APP_URL=http://localhost:5173 node --env-file-if-exists=.env scripts/profile.mjs
// Reads the local SQLite cost log (or Turso when the TURSO_* vars are set) and
// drives a headless Chrome for the render numbers. Not part of the test suite.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const CDP_PORT = Number(process.env.CDP_PORT ?? 9391);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- sim profile
async function profileSim() {
  const { CharacterAgent } = await import('../sim/agent.ts');
  const { SimClock } = await import('../sim/clock.ts');
  const { NEED_START } = await import('../sim/needs.ts');
  const { createWorld } = await import('../sim/world.ts');
  const { createRng } = await import('../sim/rng.ts');
  const { createCrossingGate } = await import('../sim/signals.ts');
  const { PlayerCar } = await import('../sim/car.ts');
  const { parkingSpots } = await import('../sim/parking.ts');
  const { Traffic, trafficTargetCount } = await import('../sim/traffic.ts');
  const { computeState } = await import('../sim/state.ts');
  const { createNpcs, npcStates } = await import('../sim/npcs.ts');
  const { createCrowdHubs, crowdStates } = await import('../sim/crowd.ts');
  const { PedestrianCrowd } = await import('../sim/pedestrians.ts');
  const { Animals } = await import('../sim/animals.ts');
  const { Dog, dogBowlPosition } = await import('../sim/dog.ts');
  const { SchoolBus } = await import('../sim/school.ts');
  const { weatherAt } = await import('../sim/weather.ts');
  const { MemoryWatcher } = await import('../sim/memory-events.ts');

  const world0 = createWorld();
  const clock = new SimClock({ startMinutes: 7 * 60 });
  clock.setSpeed(20);
  const agent = new CharacterAgent({ ...NEED_START }, { x: -45, z: -13 });
  const npcs = createNpcs(world0, clock.state);
  const crowdHubs = createCrowdHubs(world0);
  const crowdScratch = { counts: [], people: [] };
  const pedestrians = new PedestrianCrowd(world0.graph, 0x9ed2);
  const pedestrianScratch = [];
  const animals = new Animals(0xa419);
  const animalScratch = [];
  const dog = new Dog(dogBowlPosition(world0.home.footprint.door), createRng(0xd09));
  const traffic = new Traffic(world0.lanes.graph, world0.lanes.junctions, 1);
  const gate = createCrossingGate(world0.graph, world0.lanes.junctions, () => traffic.clockSeconds);
  const car = new PlayerCar(world0.lanes.graph, world0.lanes.junctions, parkingSpots(world0.lanes));
  const schoolBus = new SchoolBus();
  const watcher = new MemoryWatcher();
  const npcScratch = [];
  let weather;  const dogContext = {
    owner: { x: 0, z: 0, moving: false },
    home: world0.home.footprint.door,
    bowl: dogBowlPosition(world0.home.footprint.door),
    park: world0.park.footprint.door,
    takeMeal: () => agent.foodStock > 0,
  };
  const w = {
    registry: world0.registry,
    graph: world0.graph,
    clock: clock.state,
    locations: world0.locations,
    gate,
    car,
    parking: parkingSpots(world0.lanes),
    traffic: () => traffic.snapshots(),
  };
  let body = { x: -45, z: -13, heading: Math.PI, moving: false };
  let action;
  let tick = 0;

  // One fixed tick, in the worker's order, with each step timed.
  const parts = {
    agent: 0,
    npcs: 0,
    pedestrians: 0,
    dog: 0,
    traffic: 0,
    animals: 0,
    schoolBus: 0,
    crowd: 0,
    compute: 0,
  };
  // `compute` covers the memory watcher + computeState + the postMessage clone,
  // i.e. everything the worker does after the world has ticked.
  // 3 game days at 20x: 432 ticks a day, each 200 game seconds.
  const WARM = 300;
  const TICKS = 432 * 3;
  const tickTimes = [];
  const memStart = process.memoryUsage().heapUsed;
  const tStart = process.hrtime.bigint();

  for (let i = 0; i < WARM + TICKS; i += 1) {
    if (i === WARM) tickTimes.length = 0;
    const t0 = performance.now();
    clock.tick();
    w.clock = clock.state;
    weather = weatherAt(clock.state);
    const gm = 200 / 60;
    let tA = performance.now();
    agent.tick(gm, w);
    if (i >= WARM) parts.agent += performance.now() - tA;
    tA = performance.now();
    for (const npc of npcs) npc.tick(gm, clock.state);
    if (i >= WARM) parts.npcs += performance.now() - tA;
    tA = performance.now();
    pedestrians.tick(200, agent.position, clock.state, weather);
    if (i >= WARM) parts.pedestrians += performance.now() - tA;
    tA = performance.now();
    dogContext.owner.x = agent.position.x;
    dogContext.owner.z = agent.position.z;
    dogContext.owner.moving = agent.current?.bodySnapshot?.moving ?? false;
    dog.tick(gm, dogContext);
    if (i >= WARM) parts.dog += performance.now() - tA;
    tA = performance.now();
    traffic.setDensity(trafficTargetCount(clock.state));
    traffic.tick(200, clock.secondsOfDay);
    if (i >= WARM) parts.traffic += performance.now() - tA;
    tA = performance.now();
    animals.tick(200, clock.state, agent.position, traffic.snapshots());
    if (i >= WARM) parts.animals += performance.now() - tA;
    tA = performance.now();
    schoolBus.tick(200, clock.state.hour, clock.state.weekday, clock.state.minute, clock.state.dayOfYear);
    if (i >= WARM) parts.schoolBus += performance.now() - tA;
    tA = performance.now();
    const pos = agent.position;
    const snap = agent.current?.bodySnapshot;
    body = snap ?? { x: pos.x, z: pos.z, heading: body.heading, moving: false };
    action = agent.current
      ? { kind: agent.current.kind, ...(agent.current.targetId ? { targetId: agent.current.targetId } : {}) }
      : null;
    crowdStates(crowdHubs, clock.state, body, crowdScratch, weather);
    if (i >= WARM) parts.crowd += performance.now() - tA;
    tA = performance.now();
    watcher.observe({
      now: clock.totalSecondsElapsed * 1000,
      clock: clock.state,
      needs: agent.needs,
      cash: agent.ledger.cash,
      foodStock: agent.foodStock,
      history: agent.history,
      historyBase: agent.log.oldestIndex,
      historyTotal: agent.log.count,
      ...(agent.ledger.rentDay === undefined ? {} : { rentDay: agent.ledger.rentDay }),
    });
    if (i >= WARM) parts.compute += performance.now() - tA;
    tA = performance.now();
    const state = computeState(
      clock,
      tick,
      body,
      action,
      agent.needs,
      agent.history,
      agent.foodStock,
      agent.ledger,
      traffic.snapshots(),
      car.pose(),
      null,
      null,
      null,
      null,
      npcStates(npcs, npcScratch),
      undefined,
      undefined,
      dog.snapshot(),
      crowdScratch,
      pedestrians.snapshot(pedestrianScratch),
      animals.snapshot(animalScratch),
      weather,
      { phase: 'closed', bus: schoolBus.state },
      undefined,
      undefined,
      agent.log.oldestIndex,
      agent.log.count,
    );
    structuredClone(state);
    if (i >= WARM) parts.compute += performance.now() - tA;
    tick += 1;
    tickTimes.push(performance.now() - t0);
  }

  const elapsed = Number(process.hrtime.bigint() - tStart) / 1e6;
  const memEnd = process.memoryUsage().heapUsed;
  tickTimes.sort((a, b) => a - b);
  const sum = tickTimes.reduce((a, b) => a + b, 0);
  const p = (q) => tickTimes[Math.min(tickTimes.length - 1, Math.floor(q * tickTimes.length))];
  const perTick = sum / tickTimes.length;
  const daysPerSec = 3 / (elapsed / 1000);
  const share = Object.fromEntries(
    Object.entries(parts).map(([k, v]) => [k, ((v / sum) * 100).toFixed(1) + '%']),
  );
  console.log('\n== SIM (Node, 20x, 3 game days, 1296 ticks after 300 warm-up) ==');
  console.log(`wall time ${(elapsed / 1000).toFixed(2)} s → ${daysPerSec.toFixed(1)} game days/s`);
  console.log(`tick avg ${perTick.toFixed(2)} ms · p50 ${p(0.5).toFixed(2)} ms · p95 ${p(0.95).toFixed(2)} ms · max ${tickTimes[tickTimes.length - 1].toFixed(2)} ms`);
  console.log('per-part averages (ms/tick, share of total):');
  for (const [k, v] of Object.entries(parts)) {
    console.log(`  ${k.padEnd(12)} ${(v / tickTimes.length).toFixed(3)} ms  ${share[k]}`);
  }
  console.log(`heap used ${(memStart / 1e6).toFixed(1)} MB → ${(memEnd / 1e6).toFixed(1)} MB (Δ ${((memEnd - memStart) / 1e6).toFixed(1)} MB)`);
  return {
    tickAvgMs: perTick,
    tickP95Ms: p(0.95),
    tickMaxMs: tickTimes[tickTimes.length - 1],
    daysPerSec,
    parts,
    heapStartMb: memStart / 1e6,
    heapEndMb: memEnd / 1e6,
  };
}

// ------------------------------------------------------------ browser profile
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
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params?.exceptionDetails?.text ?? 'exception');
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
      errors.push((msg.params.args ?? []).map((a) => a.value ?? a.description).join(' '));
    }
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      const id = nextId++;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ready, send, close: () => ws.close(), errors };
}

async function evaluate(send, expression) {
  const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (res.result?.exceptionDetails) throw new Error(JSON.stringify(res.result.exceptionDetails));
  return res.result?.result?.value;
}

async function profileBrowser() {
  const profile = mkdtempSync(join(tmpdir(), 'lifesim-profile-'));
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
  try {
    let page = null;
    for (let i = 0; i < 60 && !page; i += 1) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
        page = list.find((t) => t.type === 'page');
      } catch {
        // Not up yet.
      }
      if (!page) await sleep(200);
    }
    if (!page) throw new Error('Chrome DevTools endpoint never came up');
    const { ready, send, close, errors } = cdp(page.webSocketDebuggerUrl);
    await ready;
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: APP_URL });
    await sleep(2500);

    let up = false;
    for (let i = 0; i < 40 && !up; i += 1) {
      up = await evaluate(send, 'Boolean(window.__state && window.__renderer && window.__cam)');
      if (!up) await sleep(250);
    }
    if (!up) throw new Error('app never became ready');
    await sleep(1500);
    await evaluate(send, 'window.__worker.postMessage({ speed: 0 })');
    await sleep(400);

    const counts = await evaluate(
      send,
      `(() => {
        let materials = new Set(), textures = new Set(), meshes = 0;
        window.__scene.traverse((o) => {
          if (!o.isMesh) return;
          meshes += 1;
          for (const m of [].concat(o.material)) {
            materials.add(m.uuid);
            for (const k of ['map', 'emissiveMap', 'alphaMap', 'normalMap', 'roughnessMap']) {
              if (m[k]) textures.add(m[k].uuid);
            }
          }
        });
        return { materials: materials.size, textures: textures.size, meshes, programs: window.__renderer.info.programs?.length ?? 0 };
      })()`,
    );

    // A fixed camera lets the same view be compared run to run.
    const VIEWS = [
      ['follow (spawn view)', null],
      ['overview (town)', "__rig.setMode('overview')"],
      ['residential street', '__cam.position.set(-30,9,9); __cam.lookAt(-45,0,-15)'],
      ['town centre', '__cam.position.set(30,10,25); __cam.lookAt(5,0,0)'],
      ['farm north', '__cam.position.set(-40,14,-80); __cam.lookAt(-20,0,-55)'],
      ['airport', '__cam.position.set(120,16,-95); __cam.lookAt(95,0,-80)'],
      ['indoors at home', 'window.__cutaway.update(-45,-15,{x:-45,z:-15,y:3}); __cam.position.set(-45,6,-15); __cam.lookAt(-45,0.5,-15.5)'],
      ['indoors at office', 'window.__cutaway.update(15,-15,{x:15,z:-15,y:3}); __cam.position.set(15,6,-15); __cam.lookAt(15,0.5,-15.5)'],
    ];

    const render = async (setup) => {
      await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
      if (setup) await evaluate(send, setup);
      // The frame loop is stopped here, so drive the chunk streamer (step 12.2)
      // for this view by hand; otherwise the LOD sets stay where the app left
      // them and every view would report the same draw calls.
      await evaluate(
        send,
        `window.__chunks?.update(window.__cam.position.x, window.__cam.position.z, window.__cam.position.y)`,
      );
      await sleep(300);
      await evaluate(send, 'window.__renderer.render(window.__scene, window.__cam)');
      await sleep(200);
      return evaluate(
        send,
        `({ calls: window.__renderer.info.render.calls, tris: window.__renderer.info.render.triangles, programs: window.__renderer.info.programs?.length ?? 0 })`,
      );
    };

    // Raw render throughput of one fixed view: the app's follow rig would
    // overwrite the camera every frame, so drive our own loop.
    const fps = async (setup) => {
      await evaluate(send, 'window.__renderer.setAnimationLoop(null)');
      if (setup) await evaluate(send, setup);
      await evaluate(
        send,
        `window.__chunks?.update(window.__cam.position.x, window.__cam.position.z, window.__cam.position.y)`,
      );
      await sleep(200);
      return evaluate(
        send,
        `new Promise((resolve) => {
          let n = 0; const t0 = performance.now(); const cam = window.__cam;
          const loop = () => {
            window.__renderer.render(window.__scene, cam);
            n += 1;
            if (performance.now() - t0 < 2000) requestAnimationFrame(loop);
            else resolve(Math.round(n / ((performance.now() - t0) / 1000)));
          };
          requestAnimationFrame(loop);
        })`,
      );
    };

    const out = { views: [], materials: counts, fps: {}, heapMb: 0, errors: [] };
    for (const [label, setup] of VIEWS) {
      const r = await render(setup);
      out.views.push({ label, ...r });
      console.log(`  ${label.padEnd(22)} ${String(r.calls).padStart(3)} calls  ${String(r.tris).padStart(7)} tris`);
    }
    out.fps.follow = await fps(null);
    out.fps.indoorsHome = await fps('window.__cutaway.update(-45,-15,{x:-45,z:-15,y:3}); window.__cam.position.set(-45,6,-15); window.__cam.lookAt(-45,0.5,-15.5)');
    // Leave the app in its normal follow mode for the heap read.
    await evaluate(send, 'window.__renderer.setAnimationLoop((t) => window.__renderer.render(window.__scene, window.__cam))');
    out.heapMb = (await evaluate(send, 'performance.memory ? performance.memory.usedJSHeapSize / 1e6 : 0')) ?? 0;
    out.errors = errors;
    console.log('\n== RENDER (headless Chrome, software GL, 1280x800, clock paused) ==');
    console.log(`materials ${counts.materials} · textures ${counts.textures} · meshes ${counts.meshes} · shader programs ${counts.programs}`);
    console.log(`fixed-view render throughput: follow ${out.fps.follow} fps, indoors at home ${out.fps.indoorsHome} fps (software GL, not real hardware)`);
    console.log(`JS heap ${out.heapMb.toFixed(1)} MB · console errors ${errors.length}`);
    close();
    return out;
  } finally {
    chrome.kill();
    await sleep(1200);
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // Windows may hold the profile dir briefly; harmless.
    }
  }
}

// -------------------------------------------------------------- LLM spend log
async function profileSpend() {
  const { storeFromEnv } = await import('../server/turso-store.ts');
  const store = storeFromEnv(process.env);
  try {
    await store.migrate();
    const rows = await store.recentCostLog({ lifeId: process.env.PROFILE_LIFE_ID ?? '', limit: 1000 }).catch(() => []);
    // lifeId '' finds nothing; read what the local log holds across lives instead.
    let all = rows;
    if (all.length === 0) {
      const dbFile = process.env.LIFESIM_DB_FILE ?? 'lifesim.sqlite';
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(dbFile, { readOnly: true });
      try {
        all = db
          .prepare('SELECT * FROM cost_log ORDER BY at DESC LIMIT 1000')
          .all()
          .map((r) => ({
            ok: Number(r.ok) === 1,
            tokensIn: Number(r.tokens_in),
            tokensOut: Number(r.tokens_out),
            latencyMs: Number(r.latency_ms),
            purpose: r.purpose,
          }));
      } finally {
        db.close();
      }
    }
    const calls = all.length;
    const tokensIn = all.reduce((a, r) => a + r.tokensIn, 0);
    const tokensOut = all.reduce((a, r) => a + r.tokensOut, 0);
    const latency = all.reduce((a, r) => a + r.latencyMs, 0);
    const fail = all.filter((r) => !r.ok).length;
    console.log('\n== LLM SPEND (local cost log, newest 1000 calls) ==');
    if (calls === 0) {
      console.log('no calls logged yet — the provider plan is free, so spend is 0; latency is the limit, not cost.');
    } else {
      console.log(`calls ${calls} · fail ${fail} · tokens ${tokensIn} in / ${tokensOut} out · avg latency ${Math.round(latency / calls)} ms`);
    }
    return { calls, tokensIn, tokensOut, avgLatencyMs: calls ? Math.round(latency / calls) : 0, fail };
  } finally {
    await store.close().catch(() => {});
  }
}

const sim = await profileSim();
const render = await profileBrowser();
const spend = await profileSpend();
console.log('\n== BASELINE (copy into FINDINGS.md) ==');
console.log(JSON.stringify({ sim, render, spend }, null, 2));

// Self-check: numbers that cannot be real mean the harness broke, not the app.
const bad = [];
if (!(sim.tickAvgMs > 0) || !(sim.daysPerSec > 0)) bad.push('sim produced no ticks');
if (render.views.length === 0) bad.push('no render views measured');
for (const v of render.views) {
  if (!(v.calls > 0) || !(v.tris > 0)) bad.push(`${v.label} rendered nothing`);
}
if (render.errors.length > 0) bad.push(`console errors: ${render.errors.join(' | ')}`);
if (bad.length > 0) {
  console.error(`PROFILE INVALID: ${bad.join('; ')}`);
  process.exitCode = 1;
} else {
  console.log('PROFILE OK');
}
