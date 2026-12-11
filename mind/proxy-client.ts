// Mind-layer client that talks to OUR proxy (/api/llm), never the provider.
// Holds the app password for the session only, keeps the provider's parallel
// limit with a queue, and remembers a daily-quota reset so it stops calling
// until then (CLAUDE.md §7b). No secrets here: the API key stays server-side.

import { LLMError } from './llm.ts';
import type { LLMClient, LLMMessage, LLMRequestOptions, LLMResponse } from './llm.ts';

export interface ProxyClientOptions {
  /** Where the proxy lives. Default '/api/llm'. */
  url?: string;
  /** The app password, kept in memory for this session only. */
  password: string;
  /** Provider allows 5 parallel requests; LLM_MAX_CONCURRENT defaults to 4. */
  maxConcurrent?: number;
  /** Client-side timeout; must sit below the server's LLM_TIMEOUT_MS. */
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  now?: () => number;
}

/** Simple counting semaphore: callers queue until a slot frees. */
export class LimitQueue {
  private readonly max: number;
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(max: number) {
    this.max = Math.max(1, Math.floor(max));
  }

  get pending(): number {
    return this.waiting.length + this.active;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await task();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.waiting.push(() => {
        this.active += 1;
        resolve();
      });
    });
  }

  private release(): void {
    this.active -= 1;
    const next = this.waiting.shift();
    if (next) next();
  }
}

/** Typed error from the proxy's JSON body, so the mind layer can switch on it. */
export function errorFromBody(status: number, body: Record<string, unknown>): LLMError {
  const kind = typeof body.error === 'string' ? body.error : '';
  const message = typeof body.message === 'string' ? body.message : kind || `HTTP ${status}`;
  const retryAfterMs = typeof body.retryAfterMs === 'number' ? body.retryAfterMs : undefined;
  const resetAt = typeof body.resetAt === 'number' ? body.resetAt : undefined;
  const extra = {
    ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    ...(resetAt === undefined ? {} : { resetAt }),
    status,
  };
  switch (kind) {
    case 'timeout':
      return new LLMError('timeout', message, extra);
    case 'rate_limit':
      return new LLMError('rate_limit', message, extra);
    case 'daily_quota':
      return new LLMError('daily_quota', message, extra);
    case 'auth':
      return new LLMError('auth', message, extra);
    case 'context_length':
      return new LLMError('context_length', message, extra);
    case 'invalid_response':
      return new LLMError('invalid_response', message, extra);
    default:
      return new LLMError('upstream', message, extra);
  }
}

/**
 * Client for `/api/llm`. One instance per session. Never persists the password,
 * never sees the API key, and refuses to send while the daily quota is spent.
 */
export class ProxyLLMClient implements LLMClient {
  private readonly url: string;
  private password: string;
  private readonly queue: LimitQueue;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly now: () => number;
  /** Epoch ms the quota resets; calls are refused until then. */
  private blockedUntil = 0;

  constructor(options: ProxyClientOptions) {
    this.url = options.url ?? '/api/llm';
    this.password = options.password;
    this.queue = new LimitQueue(options.maxConcurrent ?? 4);
    this.timeoutMs = options.timeoutMs ?? 18000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.now = options.now ?? Date.now;
  }

  /** Replace the in-memory password after the user re-enters it (401/403). */
  setPassword(password: string): void {
    this.password = password;
  }

  /** True while the daily provider quota is exhausted. */
  get quotaBlocked(): boolean {
    return this.now() < this.blockedUntil;
  }

  /** Milliseconds until calls may resume; 0 when not blocked. */
  get blockedForMs(): number {
    return Math.max(0, this.blockedUntil - this.now());
  }

  complete(
    messages: readonly LLMMessage[],
    options: LLMRequestOptions = {},
  ): Promise<LLMResponse> {
    return this.queue.run(() => this.call(messages, options));
  }

  private async call(
    messages: readonly LLMMessage[],
    options: LLMRequestOptions,
  ): Promise<LLMResponse> {
    if (this.quotaBlocked) {
      throw new LLMError('daily_quota', 'daily quota still exhausted', {
        resetAt: this.blockedUntil,
      });
    }
    const startedAt = this.now();
    const controller = new AbortController();
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      try {
        response = await this.fetchFn(this.url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-app-password': this.password,
          },
          body: JSON.stringify({
            messages,
            ...(options.maxOutputTokens === undefined
              ? {}
              : { maxOutputTokens: options.maxOutputTokens }),
            ...(options.purpose === undefined ? {} : { purpose: options.purpose }),
          }),
          signal: controller.signal,
        });
      } catch {
        if (controller.signal.aborted) {
          throw new LLMError('timeout', `no answer within ${timeoutMs} ms`);
        }
        throw new LLMError('network', 'could not reach the LLM proxy');
      }
    } finally {
      clearTimeout(timer);
    }

    let body: Record<string, unknown>;
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      body = {};
    }

    if (!response.ok) {
      const error = errorFromBody(response.status, body);
      if (error.kind === 'daily_quota') {
        this.blockedUntil = error.resetAt ?? this.now() + 24 * 60 * 60 * 1000;
      }
      throw error;
    }

    const text = typeof body.text === 'string' ? body.text : '';
    if (!text) throw new LLMError('invalid_response', 'proxy returned no text');
    return {
      text,
      model: typeof body.model === 'string' ? body.model : 'unknown',
      tokensIn: typeof body.tokensIn === 'number' ? body.tokensIn : 0,
      tokensOut: typeof body.tokensOut === 'number' ? body.tokensOut : 0,
      latencyMs:
        typeof body.latencyMs === 'number' ? body.latencyMs : this.now() - startedAt,
      ...(typeof body.quotaRemaining === 'number' ? { quotaRemaining: body.quotaRemaining } : {}),
    };
  }
}
