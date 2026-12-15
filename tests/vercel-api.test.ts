import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  firstHeaderValue,
  resetStoreDeps,
  storeDeps,
  toHandlerRequest,
  toResponse,
} from '../server/vercel.ts';

// Step 13.4: the shared Vercel adapter and the thin `/api/*` wrappers must pass
// the platform request through unchanged and answer like the local server.

let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'lifesim-vercel-'));
  await resetStoreDeps();
});

afterEach(async () => {
  await resetStoreDeps();
  await rm(dir, { recursive: true, force: true });
});

describe('Vercel adapter', () => {
  it('turns a platform request into the handler shape', async () => {
    const request = await toHandlerRequest(
      new Request('https://app.test/api/memories?life=life-a&limit=5', {
        method: 'POST',
        headers: { 'x-app-password': 'pw', 'content-type': 'application/json' },
        body: '{"a":1}',
      }),
    );
    expect(request.method).toBe('POST');
    expect(request.query).toEqual({ life: 'life-a', limit: '5' });
    expect(request.headers['x-app-password']).toBe('pw');
    expect(request.body).toBe('{"a":1}');
  });

  it('leaves the body out of a GET', async () => {
    const request = await toHandlerRequest(new Request('https://app.test/api/saves?life=x'));
    expect(request.body).toBeUndefined();
  });

  it('turns a handler result into a JSON response', async () => {
    const response = toResponse({ status: 201, body: { saved: 1 }, headers: { allow: 'GET' } });
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('application/json');
    expect(response.headers.get('allow')).toBe('GET');
    expect(await response.json()).toEqual({ saved: 1 });
  });

  it('reads the first forwarded address', () => {
    expect(firstHeaderValue('1.2.3.4, 5.6.7.8')).toBe('1.2.3.4');
    expect(firstHeaderValue(undefined)).toBeUndefined();
  });

  it('falls back to an offline store when the store cannot open', async () => {
    // A directory is not a database file, so opening it throws.
    const deps = await storeDeps({
      APP_ACCESS_PASSWORD: 'pw',
      LIFESIM_DB_FILE: dir,
    });
    await expect(deps.store.loadSave('x')).rejects.toThrow(/store not configured/);
  });
});

describe('Vercel wrappers', () => {
  it('answers /api/memories like the local server', async () => {
    process.env.APP_ACCESS_PASSWORD = 'pw';
    process.env.LIFESIM_DB_FILE = join(dir, 'memories.sqlite');
    await resetStoreDeps();
    const { default: handler } = await import('../api/memories.ts');

    const denied = await handler(new Request('https://app.test/api/memories?life=life-a'));
    expect(denied.status).toBe(401);

    const write = await handler(
      new Request('https://app.test/api/memories', {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({
          lifeId: 'life-a',
          memories: [{ at: 1, text: 'hello', importance: 5, type: 'test' }],
        }),
      }),
    );
    expect(write.status).toBe(200);
    expect((await write.json()).saved).toBe(1);

    const read = await handler(
      new Request('https://app.test/api/memories?life=life-a', {
        headers: { 'x-app-password': 'pw' },
      }),
    );
    const body = await read.json();
    expect(body.rows).toHaveLength(1);
    expect(body.rows[0].text).toBe('hello');
  });

  it('answers /api/saves like the local server', async () => {
    process.env.APP_ACCESS_PASSWORD = 'pw';
    process.env.LIFESIM_DB_FILE = join(dir, 'saves.sqlite');
    await resetStoreDeps();
    const { default: handler } = await import('../api/saves.ts');

    const empty = await handler(
      new Request('https://app.test/api/saves?life=life-a', {
        headers: { 'x-app-password': 'pw' },
      }),
    );
    expect(empty.status).toBe(200);
    expect((await empty.json()).save).toBeNull();
  });
});
