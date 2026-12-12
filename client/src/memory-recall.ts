// Prompt-side memory retrieval (instruction.md step 7.4): read the two bounded
// memory slices through /api/memories (step 7.3's candidate set), rank them for
// the current situation, and return prompt lines. If the server is unreachable,
// locked or answers with an error, the browser's local cache is ranked instead,
// so a prompt still carries what the character remembers from this session.
// No Three.js, no DOM.

import { rankMemories, retrieveMemories } from '../../mind/retrieval.ts';
import type { MemoryCandidate, MemorySource } from '../../mind/retrieval.ts';
import type { MemoryDraft } from './memory-sync.ts';

export interface MemoryRecallOptions {
  /** The app password (memory only). Missing → locked, no server read. */
  getPassword: () => string;
  /** Where to GET. Default '/api/memories'. */
  url?: string;
  /** The life to read (step 7.6: follows the running life). */
  getLifeId?: () => string | undefined;
  fetchFn?: typeof fetch;
  /** Local cache, used when the server read fails. */
  local?: () => readonly MemoryDraft[];
}

export interface MemoryRecallQuery {
  /** Current game time in epoch ms. */
  now: number;
  keywords?: readonly string[];
  limit?: number;
}

function toCandidate(value: unknown): MemoryCandidate | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.text !== 'string' || typeof row.at !== 'number') return null;
  const list = (field: unknown): string[] =>
    Array.isArray(field) ? field.filter((item): item is string => typeof item === 'string') : [];
  return {
    ...(typeof row.id === 'number' ? { id: row.id } : {}),
    at: row.at,
    text: row.text,
    importance: typeof row.importance === 'number' ? row.importance : 5,
    type: typeof row.type === 'string' ? row.type : 'event',
    people: list(row.people),
    places: list(row.places),
  };
}

/** One bounded slice read: `GET {url}?limit=…&order=…`. */
async function fetchSlice(
  url: string,
  password: string,
  lifeId: string | undefined,
  limit: number,
  orderBy: 'recent' | 'importance',
  fetchFn: typeof fetch,
): Promise<MemoryCandidate[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (lifeId) params.set('life', lifeId);
  if (orderBy === 'importance') params.set('order', 'importance');
  const response = await fetchFn(`${url}?${params.toString()}`, {
    headers: { 'x-app-password': password },
  });
  if (!response.ok) throw new Error(`memories ${response.status}`);
  const body = (await response.json()) as { rows?: unknown };
  if (!Array.isArray(body.rows)) return [];
  return body.rows
    .map(toCandidate)
    .filter((candidate): candidate is MemoryCandidate => candidate !== null);
}

function localCandidates(drafts: readonly MemoryDraft[]): MemoryCandidate[] {
  return drafts.map((draft) => ({
    at: draft.at,
    text: draft.text,
    importance: draft.importance,
    type: draft.type,
    people: draft.people ?? [],
    places: draft.places ?? [],
  }));
}

/**
 * The most relevant memories for the current situation, as prompt lines.
 * Never throws: an unreachable server falls back to the local cache.
 */
export async function recallMemoryLines(
  options: MemoryRecallOptions,
  query: MemoryRecallQuery,
): Promise<string[]> {
  const url = options.url ?? '/api/memories';
  const password = options.getPassword();
  const lifeId = options.getLifeId?.();
  const fetchFn = options.fetchFn ?? fetch;

  if (password) {
    const source: MemorySource = {
      queryMemories: ({ limit, orderBy }) =>
        fetchSlice(
          url,
          password,
          lifeId,
          limit ?? 200,
          orderBy ?? 'recent',
          fetchFn,
        ),
    };
    try {
      const ranked = await retrieveMemories(source, {
        lifeId: lifeId ?? 'main',
        now: query.now,
        ...(query.keywords === undefined ? {} : { keywords: query.keywords }),
        ...(query.limit === undefined ? {} : { limit: query.limit }),
      });
      return ranked.map((entry) => entry.memory.text);
    } catch {
      // Store offline, network down, 401: fall through to the local cache.
    }
  }

  const local = localCandidates(options.local?.() ?? []);
  if (local.length === 0) return [];
  return rankMemories(local, query.now, query.keywords ?? [], query.limit ?? 10).map(
    (entry) => entry.memory.text,
  );
}
