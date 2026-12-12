// Browser memory client (instruction.md step 7.1). The sim produces memories;
// this collects them, keeps a local cache of recent ones, and pushes them to
// /api/memories in batches about once per game-hour. A save that fails (network,
// store offline, 5xx) stays queued and is retried with backoff, so no memory is
// lost if the network drops or the database is briefly unreachable.
// No Three.js, no DOM.

export interface MemoryDraft {
  /** Epoch ms. */
  at: number;
  text: string;
  /** 1–10. */
  importance: number;
  /** 'event' | 'reflection' | 'conversation' | … */
  type: string;
  people?: readonly string[];
  places?: readonly string[];
}

export interface MemorySyncOptions {
  /** Where to POST/GET. Default '/api/memories'. */
  url?: string;
  /** Supplies the app password (memory only). Missing → locked, batches stay queued. */
  getPassword: () => string;
  /**
   * Life id this save belongs to (step 7.6: a new game changes it). Omit to let
   * the server use its configured default.
   */
  getLifeId?: () => string | undefined;
  /** Flush a partial batch once it holds this many. Default 20. */
  batchSize?: number;
  /** Soft cap on the local cache of recent memories. Default 200. */
  cacheSize?: number;
  /** Retry backoff base, ms. Doubles per failed try, capped. Default 5000. */
  retryBaseMs?: number;
  fetchFn?: typeof fetch;
}

const MAX_QUEUE = 500;
const MAX_BACKOFF_MS = 5 * 60 * 1000;

/**
 * Collects memory drafts, keeps a bounded recent cache, and flushes them to the
 * server in batches. A flush that fails keeps the batch at the front of the
 * queue and schedules a retry; a flush that is refused as invalid drops the
 * batch (retrying a malformed row forever would block everything behind it).
 */
export class MemorySync {
  private readonly url: string;
  private readonly getPassword: () => string;
  private readonly getLifeId: () => string | undefined;
  private readonly batchSize: number;
  private readonly cacheSize: number;
  private readonly retryBaseMs: number;
  private readonly fetchFn: typeof fetch;

  /** Not yet acknowledged by the server, oldest first. */
  private queue: MemoryDraft[] = [];
  /** Bounded recent cache, newest last. */
  private cache: MemoryDraft[] = [];
  private flushing: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;

  /** Stats for the debug UI. */
  readonly stats = { queued: 0, saved: 0, dropped: 0, failures: 0, lastError: '' };

  constructor(options: MemorySyncOptions) {
    this.url = options.url ?? '/api/memories';
    this.getPassword = options.getPassword;
    this.getLifeId = options.getLifeId ?? (() => undefined);
    this.batchSize = Math.max(1, options.batchSize ?? 20);
    this.cacheSize = Math.max(1, options.cacheSize ?? 200);
    this.retryBaseMs = Math.max(1000, options.retryBaseMs ?? 5000);
    this.fetchFn = options.fetchFn ?? fetch;
  }

  /** Add one memory. It appears in the cache at once and is queued for saving. */
  add(draft: MemoryDraft): void {
    const clean: MemoryDraft = {
      at: Math.trunc(draft.at),
      text: draft.text.trim(),
      importance: Math.min(10, Math.max(1, Math.round(draft.importance))),
      type: draft.type.trim() || 'event',
      people: [...(draft.people ?? [])],
      places: [...(draft.places ?? [])],
    };
    if (!clean.text) return;
    this.cache.push(clean);
    if (this.cache.length > this.cacheSize) this.cache.splice(0, this.cache.length - this.cacheSize);
    this.queue.push(clean);
    if (this.queue.length > MAX_QUEUE) {
      // Oldest drop first; the branch above is a safety net, not the norm.
      const lost = this.queue.length - MAX_QUEUE;
      this.queue.splice(0, lost);
      this.stats.dropped += lost;
    }
    this.stats.queued = this.queue.length;
    if (this.queue.length >= this.batchSize) void this.flush();
  }

  /** Recent memories, newest last (a shallow copy). */
  recent(limit = this.cacheSize): MemoryDraft[] {
    return this.cache.slice(-limit);
  }

  get pending(): number {
    return this.queue.length;
  }

  /** Try to send everything queued. Safe to call often; one flush at a time. */
  async flush(): Promise<void> {
    if (this.flushing) await this.flushing;
    if (this.queue.length === 0) return;
    const password = this.getPassword();
    if (!password) return; // locked: keep everything queued, no retry storm
    const batch = this.queue.slice(0, this.batchSize);
    this.flushing = this.send(batch, password);
    await this.flushing;
    this.flushing = null;
  }

  private async send(batch: MemoryDraft[], password: string): Promise<void> {
    const lifeId = this.getLifeId();
    let response: Response;
    try {
      response = await this.fetchFn(this.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-app-password': password },
        body: JSON.stringify({
          ...(lifeId ? { lifeId } : {}),
          memories: batch,
        }),
      });
    } catch {
      this.onFailure('network');
      return;
    }
    if (response.status === 401) {
      this.onFailure('unauthorized');
      return;
    }
    if (!response.ok) {
      // 4xx other than 401: the row itself is bad, retrying will not help.
      if (response.status >= 400 && response.status < 500) {
        this.dropFront(batch.length);
        return;
      }
      this.onFailure(`http ${response.status}`);
      return;
    }
    let body: { saved?: unknown; storeOffline?: unknown } = {};
    try {
      body = (await response.json()) as typeof body;
    } catch {
      // A 200 with no JSON is treated as saved; the rows are in the request.
    }
    if (body.storeOffline === true) {
      this.onFailure('store offline');
      return;
    }
    const saved = typeof body.saved === 'number' ? body.saved : batch.length;
    this.dropFront(Math.min(saved, batch.length));
    this.stats.saved += Math.min(saved, batch.length);
    this.failures = 0;
    this.stats.lastError = '';
    this.stats.queued = this.queue.length;
    // More still queued? Keep going.
    if (this.queue.length > 0) void this.flush();
  }

  private dropFront(count: number): void {
    this.queue.splice(0, count);
    this.stats.queued = this.queue.length;
  }

  private onFailure(reason: string): void {
    this.failures += 1;
    this.stats.failures += 1;
    this.stats.lastError = reason;
    this.scheduleRetry();
  }

  private scheduleRetry(): void {
    if (this.retryTimer) return;
    const delay = Math.min(this.retryBaseMs * 2 ** (this.failures - 1), MAX_BACKOFF_MS);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flush();
    }, delay);
    this.retryTimer.unref?.();
  }

  dispose(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}
