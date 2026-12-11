import { describe, expect, it } from 'vitest';
import { recallMemoryLines } from '../client/src/memory-recall.ts';
import type { MemoryDraft } from '../client/src/memory-sync.ts';

const NOW = 10 * 24 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

/** A fake fetch that answers GET /api/memories with the two expected slices. */
function fakeFetch(slices: {
  recent?: Array<Record<string, unknown>>;
  important?: Array<Record<string, unknown>>;
}): { fetchFn: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetchFn = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const important = url.includes('order=importance');
    const rows = important ? (slices.important ?? []) : (slices.recent ?? []);
    return new Response(JSON.stringify({ rows, storeOffline: false }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const row = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 1,
  at: NOW - 1000,
  text: 'Had a meal at home.',
  importance: 3,
  type: 'event',
  people: [],
  places: ['home_alex'],
  ...overrides,
});

describe('recallMemoryLines', () => {
  it('reads the two bounded slices and returns ranked prompt lines', async () => {
    const { fetchFn, calls } = fakeFetch({
      recent: [row({ id: 1, text: 'Ate toast.', at: NOW - 1000 })],
      important: [row({ id: 9, at: NOW - 5 * DAY, text: 'Missed the rent deadline.', importance: 10 })],
    });
    const lines = await recallMemoryLines(
      { getPassword: () => 'pw', fetchFn },
      { now: NOW, keywords: ['rent'] },
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('Missed the rent deadline.');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toContain('limit=200');
    expect(calls[1]).toContain('order=importance');
  });

  it('sends the app password in the header', async () => {
    let header: string | undefined;
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
      header = (init?.headers as Record<string, string>)['x-app-password'];
      void input;
      return new Response(JSON.stringify({ rows: [] }), { status: 200 });
    }) as typeof fetch;
    await recallMemoryLines({ getPassword: () => 'sekret', fetchFn }, { now: NOW });
    expect(header).toBe('sekret');
  });

  it('falls back to the local cache when the server read fails', async () => {
    const fetchFn = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const local: MemoryDraft[] = [
      { at: NOW - 1000, text: 'Walked in the park.', importance: 4, type: 'event' },
      { at: NOW - 4 * DAY, text: 'Argued about rent.', importance: 8, type: 'event' },
    ];
    const lines = await recallMemoryLines(
      { getPassword: () => 'pw', fetchFn, local: () => local },
      { now: NOW, keywords: ['rent'] },
    );
    expect(lines[0]).toBe('Argued about rent.');
    expect(lines).toHaveLength(2);
  });

  it('uses only the local cache when locked (no password)', async () => {
    const fetchFn = (async () => {
      throw new Error('should not be called');
    }) as unknown as typeof fetch;
    const local: MemoryDraft[] = [
      { at: NOW, text: 'Only local.', importance: 5, type: 'event' },
    ];
    const lines = await recallMemoryLines(
      { getPassword: () => '', fetchFn, local: () => local },
      { now: NOW },
    );
    expect(lines).toEqual(['Only local.']);
  });

  it('returns nothing when the server is empty and there is no cache', async () => {
    const { fetchFn } = fakeFetch({});
    expect(await recallMemoryLines({ getPassword: () => 'pw', fetchFn }, { now: NOW })).toEqual([]);
  });
});
