import { describe, expect, it } from 'vitest';
import {
  INTERACTIONS,
  MAX_RELATIONSHIP_NOTES,
  applyInteraction,
  clampRelationship,
  describeRelationship,
  newRelationship,
  normaliseRelationshipNote,
} from '../sim/relationships.ts';
import { RelationshipBook } from '../sim/relationships-book.ts';
import { RelationshipClient } from '../client/src/relationship-sync.ts';
import { handleRelationshipsRequest } from '../server/relationships.ts';
import {
  clampRelationshipLimit,
  joinRelationshipNotes,
  normaliseRelationshipInput,
  StoreUnavailableError,
} from '../server/store.ts';
import type { RelationshipRow, Store } from '../server/store.ts';

describe('relationship arithmetic (step 8.3)', () => {
  it('a chat warms the score and leaves a note', () => {
    const before = newRelationship('npc_mother', 40);
    const after = applyInteraction(before, 'chat', 5000);
    expect(after.score).toBe(40 + INTERACTIONS.chat.delta);
    expect(after.notes).toEqual([INTERACTIONS.chat.note]);
    expect(after.lastAt).toBe(5000);
    // Pure: the input is untouched.
    expect(before.notes).toEqual([]);
  });

  it('an argument cools it and scores stay clamped to -100..100', () => {
    let relationship = newRelationship('npc_boss', 95);
    relationship = applyInteraction(relationship, 'argument', 10);
    expect(relationship.score).toBe(85);
    relationship = applyInteraction(relationship, 'argument', 20);
    relationship = applyInteraction(relationship, 'argument', 30);
    expect(relationship.score).toBe(65);
    expect(clampRelationship(-500)).toBe(-100);
    expect(clampRelationship(500)).toBe(100);
    expect(clampRelationship(Number.NaN)).toBe(0);
  });

  it('keeps only the newest notes', () => {
    let relationship = newRelationship('npc_friend');
    for (let i = 0; i < MAX_RELATIONSHIP_NOTES + 5; i += 1) {
      relationship = applyInteraction(relationship, 'greet', i);
    }
    expect(relationship.notes).toHaveLength(MAX_RELATIONSHIP_NOTES);
    expect(relationship.lastAt).toBe(MAX_RELATIONSHIP_NOTES + 4);
  });

  it('rejects an unknown interaction kind', () => {
    expect(() =>
      applyInteraction(newRelationship('x'), 'snooze' as never, 0),
    ).toThrow(/unknown interaction/);
  });

  it('describes a score in one word', () => {
    expect(describeRelationship(-60)).toBe('rival');
    expect(describeRelationship(0)).toBe('stranger');
    expect(describeRelationship(30)).toBe('friend');
    expect(describeRelationship(90)).toBe('close');
  });

  it('validates a note from outside the sim', () => {
    expect(normaliseRelationshipNote('  had a chat  ')).toBe('had a chat');
    expect(() => normaliseRelationshipNote('   ')).toThrow(/empty/);
    expect(() => normaliseRelationshipNote(7)).toThrow(/text/);
  });
});

describe('RelationshipBook', () => {
  it('starts the three named people with their starter scores', () => {
    const book = new RelationshipBook();
    expect(book.get('npc_mother').score).toBe(60);
    expect(book.get('npc_friend').score).toBe(45);
    expect(book.get('npc_boss').score).toBe(10);
    // An unknown person is a stranger, created on first ask.
    expect(book.get('npc_mailman').score).toBe(0);
  });

  it('an interaction changes the value and marks only that person dirty', () => {
    const book = new RelationshipBook();
    // A fresh book has nothing to save: the starter scores are defaults.
    expect(book.drainChanged()).toEqual([]);
    const after = book.interact('npc_boss', 'chat', 1000);
    expect(after.score).toBe(10 + INTERACTIONS.chat.delta);
    expect(book.drainChanged()).toEqual(['npc_boss']);
    expect(book.drainChanged()).toEqual([]);
  });

  it('changed() returns the rows to persist, strongest first', () => {
    const book = new RelationshipBook();
    book.drainChanged();
    book.interact('npc_boss', 'argument', 5);
    const rows = book.changed();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.npcId).toBe('npc_boss');
    expect(book.all()[0]?.npcId).toBe('npc_mother');
  });

  it('a failed write can be retried with markChanged', () => {
    const book = new RelationshipBook();
    book.drainChanged();
    book.interact('npc_friend', 'greet', 1);
    const changed = book.changed();
    book.markChanged(changed.map((row) => row.npcId));
    expect(book.drainChanged()).toEqual(['npc_friend']);
  });

  it('turns new talk_to actions into interactions, once each', () => {
    const book = new RelationshipBook();
    const history = [
      { at: '09:00', kind: 'eat' as const, targetId: 'fridge_home_alex' },
      { at: '09:20', kind: 'talk_to' as const, targetId: 'npc_mother' },
      { at: '09:40', kind: 'talk_to' as const, targetId: 'npc_friend' },
    ];
    const seen = book.observeHistory(history, 0, 1000);
    expect(seen).toBe(3);
    expect(book.get('npc_mother').score).toBe(60 + INTERACTIONS.chat.delta);
    // Nothing new: no second application.
    expect(book.observeHistory(history, seen, 2000)).toBe(3);
    expect(book.get('npc_friend').score).toBe(45 + INTERACTIONS.chat.delta);
  });

  it('ignores a talk_to without a person id', () => {
    const book = new RelationshipBook();
    book.observeHistory([{ at: '09:00', kind: 'talk_to' }], 0, 0);
    expect(book.drainChanged()).toEqual([]);
  });

  it('keeps up with a log that is trimmed as it grows (step 13.1)', () => {
    const book = new RelationshipBook();
    const history = [
      { at: '09:00', kind: 'talk_to' as const, targetId: 'npc_mother' },
      { at: '09:20', kind: 'talk_to' as const, targetId: 'npc_friend' },
    ];
    // The consumer has read up to index 5; the log now holds indices 5 and 6.
    const seen = book.observeHistory(history, 5, 1000, 5);
    expect(seen).toBe(7);
    expect(book.get('npc_mother').score).toBe(60 + INTERACTIONS.chat.delta);
    expect(book.get('npc_friend').score).toBe(45 + INTERACTIONS.chat.delta);
    // Nothing new: the same window again changes nothing.
    book.observeHistory(history, seen, 2000, 5);
    expect(book.get('npc_mother').score).toBe(60 + INTERACTIONS.chat.delta);
  });

  it('starts again from the oldest record when the log is replaced', () => {
    const book = new RelationshipBook();
    book.observeHistory(
      [{ at: '09:00', kind: 'talk_to', targetId: 'npc_mother' }],
      0,
      1000,
      0,
    );
    // A new life: the log restarts at 0, so the old "seen" index is ahead of it.
    const seen = book.observeHistory(
      [{ at: '08:00', kind: 'talk_to', targetId: 'npc_friend' }],
      50,
      2000,
      0,
    );
    expect(seen).toBe(1);
    expect(book.get('npc_friend').score).toBe(45 + INTERACTIONS.chat.delta);
  });

  it('starts again at the oldest record when it falls out of the window', () => {
    const book = new RelationshipBook();
    // The consumer has read up to index 1, but the log now holds only 5, 6, 7.
    // The chat it missed is gone for good, so it starts again at the oldest
    // record the log holds — and that one it does apply.
    const seen = book.observeHistory(
      [{ at: '09:00', kind: 'talk_to', targetId: 'npc_mother' }],
      1,
      1000,
      5,
    );
    expect(seen).toBe(6);
    expect(book.get('npc_mother').score).toBe(60 + INTERACTIONS.chat.delta);
  });

  it('restores stored scores and reset() returns to the starter scores', () => {
    const book = new RelationshipBook();
    book.restore([
      { npcId: 'npc_mother', score: 12, notes: ['an old row'], lastAt: 99 },
    ]);
    expect(book.get('npc_mother').score).toBe(12);
    expect(book.get('npc_mother').notes).toEqual(['an old row']);
    expect(book.drainChanged()).toEqual([]);
    book.reset();
    expect(book.get('npc_mother').score).toBe(60);
    expect(book.drainChanged()).not.toHaveLength(0);
  });
});

function fakeStore(): Store & { relationships: Map<string, RelationshipRow> } {
  const relationships = new Map<string, RelationshipRow>();
  return {
    relationships,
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
    async saveRelationships(batch) {
      for (const entry of batch) relationships.set(`${entry.lifeId}/${entry.npcId}`, { ...entry });
    },
    async loadRelationships(lifeId, limit) {
      return [...relationships.values()]
        .filter((r) => r.lifeId === lifeId)
        .sort((a, b) => b.score - a.score)
        .slice(0, clampRelationshipLimit(limit));
    },
    async close() {},
  };
}

describe('relationship endpoint (step 8.3)', () => {
  it('requires the password', async () => {
    const res = await handleRelationshipsRequest(
      { method: 'GET', headers: {}, query: {} },
      { store: fakeStore(), appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(401);
  });

  it('saves scores for the default life and reads them back strongest first', async () => {
    const store = fakeStore();
    const write = await handleRelationshipsRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({
          relationships: [
            { npcId: 'npc_boss', score: 20, notes: ['had a chat'], lastAt: 100 },
            { npcId: 'npc_mother', score: 70, notes: [], lastAt: 200 },
          ],
        }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(write.status).toBe(200);
    expect(write.body.saved).toBe(2);

    const read = await handleRelationshipsRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: {} },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    const rows = read.body.rows as RelationshipRow[];
    expect(rows.map((r) => r.npcId)).toEqual(['npc_mother', 'npc_boss']);
    expect(rows[1]?.notes).toEqual(['had a chat']);
  });

  it('refuses a bad score without writing anything', async () => {
    const store = fakeStore();
    const res = await handleRelationshipsRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ relationships: [{ npcId: 'npc_boss', score: 'warm' }] }),
      },
      { store, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(res.status).toBe(400);
    expect(store.relationships.size).toBe(0);
  });

  it('reports storeOffline instead of failing when the store is down', async () => {
    const down: Store = {
      ...fakeStore(),
      saveRelationships: async () => {
        throw new StoreUnavailableError('down');
      },
      loadRelationships: async () => {
        throw new StoreUnavailableError('down');
      },
    };
    const write = await handleRelationshipsRequest(
      {
        method: 'POST',
        headers: { 'x-app-password': 'pw' },
        body: JSON.stringify({ relationships: [{ npcId: 'npc_boss', score: 1, lastAt: 1 }] }),
      },
      { store: down, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(write.status).toBe(200);
    expect(write.body.storeOffline).toBe(true);
    const read = await handleRelationshipsRequest(
      { method: 'GET', headers: { 'x-app-password': 'pw' }, query: {} },
      { store: down, appPassword: 'pw', defaultLifeId: 'life-a' },
    );
    expect(read.body.storeOffline).toBe(true);
    expect(read.body.rows).toEqual([]);
  });
});

describe('relationship rows at the trust boundary', () => {
  it('clamps score, length and note count', () => {
    const clean = normaliseRelationshipInput({
      lifeId: 'life-a',
      npcId: 'npc_boss',
      score: 999,
      lastAt: 5.7,
      notes: Array.from({ length: 30 }, () => 'x'.repeat(300)),
    });
    expect(clean.score).toBe(100);
    expect(clean.lastAt).toBe(5);
    expect(clean.notes).toHaveLength(20);
    expect(clean.notes[0]).toHaveLength(120);
    expect(() =>
      normaliseRelationshipInput({ lifeId: 'life-a', npcId: '', score: 1, lastAt: 0, notes: [] }),
    ).toThrow(/npc id/);
  });

  it('round-trips notes through the newline column form', () => {
    const notes = ['said hello', 'bought them coffee, no milk'];
    expect(joinRelationshipNotes(notes).split('\n')).toEqual(notes);
  });

  it('clamps the read limit', () => {
    expect(clampRelationshipLimit(undefined)).toBe(50);
    expect(clampRelationshipLimit(0)).toBe(50);
    expect(clampRelationshipLimit(5000)).toBe(200);
  });
});

describe('RelationshipClient (browser)', () => {
  const row = (overrides: Partial<RelationshipRow> = {}): RelationshipRow => ({
    lifeId: 'life-a',
    npcId: 'npc_boss',
    score: 12,
    notes: ['had a chat'],
    lastAt: 100,
    ...overrides,
  });

  it('posts the changed rows with the life id and password', async () => {
    const seen: { url: string; body: unknown; password: string } = {
      url: '',
      body: null,
      password: '',
    };
    const client = new RelationshipClient({
      getPassword: () => 'pw',
      getLifeId: () => 'life-a',
      fetchFn: async (url, init) => {
        seen.url = String(url);
        seen.body = JSON.parse(String(init?.body));
        seen.password = (init?.headers as Record<string, string>)['x-app-password'] ?? '';
        return new Response(JSON.stringify({ saved: 1, storeOffline: false }), { status: 200 });
      },
    });
    const ok = await client.push([row()]);
    expect(ok).toBe(true);
    expect(seen.password).toBe('pw');
    expect((seen.body as { lifeId: string }).lifeId).toBe('life-a');
    expect((seen.body as { relationships: unknown[] }).relationships).toHaveLength(1);
  });

  it('does nothing while locked and reports failure for a retry', async () => {
    const client = new RelationshipClient({
      getPassword: () => '',
      getLifeId: () => 'life-a',
    });
    expect(await client.push([row()])).toBe(false);
    expect(await client.load()).toEqual([]);
  });

  it('reads the stored scores, treating a store outage as empty', async () => {
    const client = new RelationshipClient({
      getPassword: () => 'pw',
      getLifeId: () => 'life-a',
      fetchFn: async () =>
        new Response(JSON.stringify({ rows: [row()], storeOffline: false }), { status: 200 }),
    });
    const rows = await client.load();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.npcId).toBe('npc_boss');

    const down = new RelationshipClient({
      getPassword: () => 'pw',
      fetchFn: async () => new Response('nope', { status: 500 }),
    });
    expect(await down.load()).toEqual([]);
  });
});
