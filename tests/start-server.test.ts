import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleApiRequest } from '../server/api-router.ts';
import type { ApiRouteDeps } from '../server/api-router.ts';
import { CostLog } from '../server/cost-log.ts';
import { MemoryCounters } from '../server/llm-handler.ts';
import { createStaticHandler } from '../server/static.ts';
import type { Store } from '../server/store.ts';

// The production start script wires the same two pieces together: the API
// router and the static handler. This test checks the wiring and the edges
// that matter (auth, unknown route, path traversal, SPA fallback).

function fakeStore(): Store {
  return {
    async migrate() {},
    async appendCostLog() {},
    async recentCostLog() {
      return [];
    },
    async appendMemories() {},
    async queryMemories() {
      return [];
    },
    async saveGame() {},
    async loadSave() {
      return null;
    },
    async saveRelationships() {},
    async loadRelationships() {
      return [];
    },
    async close() {},
  };
}

function deps(): ApiRouteDeps {
  const store = fakeStore();
  return {
    store,
    lifeId: 'test-life',
    appPassword: 'secret',
    llmConfig: {
      baseUrl: 'http://127.0.0.1:1',
      apiKey: 'k',
      model: 'm',
      maxOutputTokens: 10,
      timeoutMs: 100,
      thinking: false,
      appPassword: 'secret',
    },
    ready: true,
    missing: [],
    counters: new MemoryCounters(),
    costLog: new CostLog(store),
  };
}

let server: Server;
let root: string;
let base: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'lifesim-start-'));
  await mkdir(join(root, 'assets'));
  await writeFile(join(root, 'index.html'), '<!doctype html><title>LifeSim</title>');
  await writeFile(join(root, 'assets', 'app.js'), 'console.log(1)');
  const routeDeps = deps();
  const serveStatic = createStaticHandler(root);
  server = createServer(async (req, res) => {
    if (await handleApiRequest(req, res, routeDeps)) return;
    await serveStatic(req, res);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  await rm(root, { recursive: true, force: true });
});

describe('start server', () => {
  it('serves the built index.html and hashed assets', async () => {
    const page = await fetch(`${base}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(await page.text()).toContain('<title>LifeSim</title>');

    const asset = await fetch(`${base}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('cache-control')).toContain('immutable');
  });

  it('falls back to index.html for an unknown non-api path', async () => {
    const page = await fetch(`${base}/some/deep/route`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<title>LifeSim</title>');
  });

  it('answers /api without the password with 401, and 404 for unknown api paths', async () => {
    const unauth = await fetch(`${base}/api/memories?life=test-life`);
    expect(unauth.status).toBe(401);

    const unknown = await fetch(`${base}/api/nope`, {
      headers: { 'x-app-password': 'secret' },
    });
    expect(unknown.status).toBe(404);
  });

  it('does not serve files outside the build folder', async () => {
    const traversal = await fetch(`${base}/..%2f..%2fpackage.json`);
    // Traversal is refused or falls back to index.html, never the real file.
    const text = await traversal.text();
    expect(text).not.toContain('"devDependencies"');
  });
});
