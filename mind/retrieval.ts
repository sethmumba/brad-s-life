// Memory retrieval (instruction.md step 7.3): pick the ~10 memories worth
// putting in a prompt, ranked by recency + importance + relevance.
//
// The provider has no embeddings endpoint, so relevance is keyword matching.
// The candidate set is bounded on purpose: the 200 most recent plus the 100
// most important, both served by the memories indexes, and the ranking happens
// in code. The whole table is never scanned (Turso bills rows scanned).
// No Three.js, no DOM.

/** The fields retrieval needs; `MemoryRow` from the server satisfies it. */
export interface MemoryCandidate {
  id?: number;
  /** Epoch ms (game time). */
  at: number;
  text: string;
  /** 1–10. */
  importance: number;
  type: string;
  people: readonly string[];
  places: readonly string[];
}

/** The bounded read this module needs from a store (structural match with Store). */
export interface MemorySource {
  queryMemories(query: {
    lifeId: string;
    limit?: number;
    since?: number;
    minImportance?: number;
    orderBy?: 'recent' | 'importance';
  }): Promise<readonly MemoryCandidate[]>;
}

export interface RetrievalQuery {
  lifeId: string;
  /** Current game time in epoch ms. */
  now: number;
  /** Words that matter right now: place, people, needs, trigger. */
  keywords?: readonly string[];
  /** How many memories to return. Default 10. */
  limit?: number;
}

export interface RankedMemory {
  memory: MemoryCandidate;
  /** 0–1 combined rank. */
  score: number;
  recency: number;
  relevance: number;
}

/** Recent-slice size, matching the (life_id, at) index. */
export const RECENT_CANDIDATES = 200;
/** Important-slice size, matching the (life_id, importance) index. */
export const IMPORTANT_CANDIDATES = 100;
export const TOP_MEMORIES = 10;
/** A memory this old counts half as recent as a fresh one. */
export const RECENCY_HALF_LIFE_MS = 2 * 24 * 60 * 60 * 1000;

const WEIGHT_RECENCY = 0.45;
const WEIGHT_IMPORTANCE = 0.3;
const WEIGHT_RELEVANCE = 0.25;

/** Lowercase words, so keyword matching ignores case and punctuation. */
export function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
}

/** Normalise caller keywords the same way memory text is tokenised. */
function keywordSet(keywords: readonly string[]): Set<string> {
  const set = new Set<string>();
  for (const keyword of keywords) for (const word of tokenize(keyword)) set.add(word);
  return set;
}

/** Score one memory against the current situation. */
export function scoreMemory(
  memory: MemoryCandidate,
  keywords: ReadonlySet<string>,
  now: number,
): { recency: number; relevance: number; score: number } {
  const age = Math.max(0, now - memory.at);
  const recency = Math.pow(0.5, age / RECENCY_HALF_LIFE_MS);

  let relevance = 0;
  if (keywords.size > 0) {
    const haystack = new Set<string>([
      ...tokenize(memory.text),
      ...memory.people.flatMap(tokenize),
      ...memory.places.flatMap(tokenize),
    ]);
    let hits = 0;
    for (const keyword of keywords) if (haystack.has(keyword)) hits += 1;
    relevance = hits / keywords.size;
  }

  const score =
    WEIGHT_RECENCY * recency +
    WEIGHT_IMPORTANCE * (Math.min(10, Math.max(0, memory.importance)) / 10) +
    WEIGHT_RELEVANCE * relevance;
  return { recency, relevance, score };
}

/** Union of the two slices, one entry per memory (dedupe by id, else at+text). */
export function mergeCandidates(
  recent: readonly MemoryCandidate[],
  important: readonly MemoryCandidate[],
): MemoryCandidate[] {
  const seen = new Set<number | string>();
  const merged: MemoryCandidate[] = [];
  for (const memory of [...recent, ...important]) {
    const key =
      memory.id === undefined ? `${memory.at}\u0000${memory.text}` : memory.id;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(memory);
  }
  return merged;
}

/** Rank candidates and return the top `limit`. Deterministic on ties. */
export function rankMemories(
  candidates: readonly MemoryCandidate[],
  now: number,
  keywords: readonly string[] = [],
  limit = TOP_MEMORIES,
): RankedMemory[] {
  const words = keywordSet(keywords);
  return candidates
    .map((memory) => {
      const scored = scoreMemory(memory, words, now);
      return {
        memory,
        score: scored.score,
        recency: scored.recency,
        relevance: scored.relevance,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.memory.at - a.memory.at ||
        (b.memory.id ?? 0) - (a.memory.id ?? 0),
    )
    .slice(0, Math.max(1, Math.floor(limit)));
}

/**
 * Read the two bounded candidate slices and rank them. Two LIMIT queries, so
 * the cost stays flat no matter how long the life runs.
 */
export async function retrieveMemories(
  source: MemorySource,
  query: RetrievalQuery,
): Promise<RankedMemory[]> {
  const [recent, important] = await Promise.all([
    source.queryMemories({
      lifeId: query.lifeId,
      limit: RECENT_CANDIDATES,
      orderBy: 'recent',
    }),
    source.queryMemories({
      lifeId: query.lifeId,
      limit: IMPORTANT_CANDIDATES,
      orderBy: 'importance',
    }),
  ]);
  return rankMemories(
    mergeCandidates(recent, important),
    query.now,
    query.keywords ?? [],
    query.limit ?? TOP_MEMORIES,
  );
}
