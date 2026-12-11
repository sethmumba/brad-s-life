import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  IMPORTANT_CANDIDATES,
  RECENT_CANDIDATES,
  TOP_MEMORIES,
  mergeCandidates,
  rankMemories,
  retrieveMemories,
  scoreMemory,
  tokenize,
} from '../mind/retrieval.ts';
import type { MemoryCandidate, MemorySource } from '../mind/retrieval.ts';
import { SQLiteStore } from '../server/sqlite-store.ts';
import type { MemoryRow } from '../server/store.ts';

const DAY = 24 * 60 * 60 * 1000;
const NOW = 10 * DAY;

const mem = (overrides: Partial<MemoryCandidate> = {}): MemoryCandidate => ({
  at: NOW,
  text: 'something happened',
  importance: 5,
  type: 'event',
  people: [],
  places: [],
  ...overrides,
});

describe('tokenize', () => {
  it('lowercases and drops punctuation but keeps apostrophes', () => {
    expect(tokenize("Bought groceries at Mum's, again!")).toEqual([
      'bought',
      'groceries',
      'at',
      "mum's",
      'again',
    ]);
  });
});

describe('scoreMemory', () => {
  it('gives a fresh memory a higher recency than an old one', () => {
    const keywords = new Set<string>();
    const fresh = scoreMemory(mem({ at: NOW }), keywords, NOW);
    const old = scoreMemory(mem({ at: NOW - 8 * DAY }), keywords, NOW);
    expect(fresh.recency).toBeGreaterThan(0.99);
    expect(old.recency).toBeLessThan(0.1);
    expect(fresh.score).toBeGreaterThan(old.score);
  });

  it('raises relevance when the keywords appear in text, people or places', () => {
    const keywords = new Set(['park', 'mum']);
    const hit = scoreMemory(
      mem({ text: 'Walked in the park', people: ['Mum'] }),
      keywords,
      NOW,
    );
    const miss = scoreMemory(mem({ text: 'Paid a bill' }), keywords, NOW);
    expect(hit.relevance).toBe(1);
    expect(miss.relevance).toBe(0);
    expect(hit.score).toBeGreaterThan(miss.score);
  });
});

describe('rankMemories', () => {
  it('ranks a relevant memory above a fresher irrelevant one', () => {
    // The relevant one is a day old and trivial; the other is fresh and average.
    const days = rankMemories(
      [
        mem({ at: NOW, text: 'ate toast', importance: 2 }),
        mem({ at: NOW - DAY, text: 'argued about rent', importance: 2 }),
      ],
      NOW,
      ['rent'],
    );
    expect(days[0]?.memory.text).toBe('argued about rent');
  });

  it('ranks an important memory above a trivial one when both are old and irrelevant', () => {
    const ranked = rankMemories(
      [
        mem({ at: NOW - 2 * DAY, text: 'bought cling film', importance: 1 }),
        mem({ at: NOW - 2 * DAY, text: 'lost my job', importance: 10 }),
      ],
      NOW,
    );
    expect(ranked[0]?.memory.text).toBe('lost my job');
  });

  it('returns at most the limit, and defaults to the top ten', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      mem({ id: i + 1, at: NOW - i * 1000, text: `memory ${i}` }),
    );
    expect(rankMemories(many, NOW)).toHaveLength(TOP_MEMORIES);
    expect(rankMemories(many, NOW, [], 3)).toHaveLength(3);
  });

  it('is deterministic for a fully tied set (newer, then higher id)', () => {
    const tied = [
      mem({ id: 1, at: NOW, text: 'a' }),
      mem({ id: 2, at: NOW, text: 'b' }),
    ];
    const first = rankMemories(tied, NOW).map((r) => r.memory.id);
    const second = rankMemories(tied, NOW).map((r) => r.memory.id);
    expect(first).toEqual(second);
    expect(first[0]).toBe(2); // higher id breaks the tie
  });
});

describe('mergeCandidates', () => {
  it('unions the recent and important slices without duplicates', () => {
    const shared = mem({ id: 7, text: 'rent', importance: 9 });
    const merged = mergeCandidates(
      [mem({ id: 1, text: 'recent' }), shared],
      [shared, mem({ id: 3, text: 'important' })],
    );
    expect(merged.map((m) => m.id)).toEqual([1, 7, 3]);
  });

  it('dedupes rows with no id by timestamp and text', () => {
    const twin = mem({ at: 500, text: 'same' });
    expect(mergeCandidates([twin], [{ ...twin }])).toHaveLength(1);
  });
});

describe('retrieveMemories candidate set', () => {
  it('reads only the bounded recent and important slices, never the table', async () => {
    const calls: Array<{ limit?: number; orderBy?: string }> = [];
    const source: MemorySource = {
      async queryMemories(query) {
        calls.push({ ...(query.limit === undefined ? {} : { limit: query.limit }), ...(query.orderBy === undefined ? {} : { orderBy: query.orderBy }) });
        return [];
      },
    };
    await retrieveMemories(source, { lifeId: 'life-a', now: NOW });
    expect(calls).toEqual([
      { limit: RECENT_CANDIDATES, orderBy: 'recent' },
      { limit: IMPORTANT_CANDIDATES, orderBy: 'importance' },
    ]);
  });

  it('uses the importance slice to surface an old important memory', async () => {
    const recent = Array.from({ length: 5 }, (_, i) =>
      mem({ id: i + 1, at: NOW - i * 1000, text: `routine ${i}`, importance: 2 }),
    );
    const important = [mem({ id: 99, at: NOW - 5 * DAY, text: 'the rent is due', importance: 10 })];
    const source: MemorySource = {
      async queryMemories(query) {
        return query.orderBy === 'importance' ? important : recent;
      },
    };
    const ranked = await retrieveMemories(source, {
      lifeId: 'life-a',
      now: NOW,
      keywords: ['rent'],
    });
    expect(ranked[0]?.memory.id).toBe(99);
  });
});

describe('retrieval against the local store', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  it('returns the situation-relevant memories from real rows', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lifesim-retrieval-'));
    dirs.push(dir);
    const store = new SQLiteStore(join(dir, 'test.sqlite'));
    await store.migrate();
    const row = (overrides: Partial<MemoryRow>): MemoryRow => ({
      lifeId: 'life-a',
      at: NOW,
      text: 'x',
      importance: 5,
      type: 'event',
      people: [],
      places: [],
      ...overrides,
    });
    await store.appendMemories([
      row({ at: NOW - 1000, text: 'Had a meal at home.', importance: 2, places: ['home_alex'] }),
      row({ at: NOW - 2 * DAY, text: 'Felt overwhelmed by stress.', importance: 7 }),
      row({ at: NOW - 3 * DAY, text: 'Bought groceries at the supermarket.', importance: 3 }),
      row({ at: NOW - 4 * DAY, text: 'Worked at Brightwater Logistics.', importance: 2 }),
    ]);

    const ranked = await retrieveMemories(store, {
      lifeId: 'life-a',
      now: NOW,
      keywords: ['stress'],
    });
    expect(ranked).toHaveLength(4);
    expect(ranked[0]?.memory.text).toBe('Felt overwhelmed by stress.');

    // Another life sees none of it.
    expect(await retrieveMemories(store, { lifeId: 'life-b', now: NOW })).toEqual([]);
    await store.close();
  });
});
