// LLM client interface for the mind layer (instruction.md step 6.1). No DOM, no
// Three.js: the same interface runs headless in tests and in the sim worker.
//
// The real provider is reached through our own server proxy (step 6.2), so the
// browser never holds the API key. This module owns the shared vocabulary:
// messages, responses, typed errors, the timeout/retry policy, and a MockLLM.

export type LLMRole = 'system' | 'user' | 'assistant';

export interface LLMMessage {
  role: LLMRole;
  content: string;
}

export interface LLMRequestOptions {
  /** Token cap for the reply. The server clamps it to LLM_MAX_OUTPUT_TOKENS. */
  maxOutputTokens?: number;
  /** Abort the request after this long. Default DEFAULT_LLM_TIMEOUT_MS. */
  timeoutMs?: number;
  /** Tag for the cost log: 'plan', 'decision', 'dialogue', 'reflection', … */
  purpose?: string;
}

export interface LLMResponse {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  /** Value of x-quota-remaining from the provider, when it sent one. */
  quotaRemaining?: number;
}

/** Why a call failed. The caller decides whether to fall back. */
export type LLMErrorKind =
  | 'timeout'
  | 'rate_limit'
  | 'daily_quota'
  | 'upstream'
  | 'auth'
  | 'context_length'
  | 'network'
  | 'invalid_response';

export class LLMError extends Error {
  readonly kind: LLMErrorKind;
  /** Provider told us to wait this long (Retry-After), in ms. */
  readonly retryAfterMs: number | undefined;
  /** Daily quota resets at this epoch ms (00:00 UTC), when known. */
  readonly resetAt: number | undefined;
  readonly status: number | undefined;

  constructor(
    kind: LLMErrorKind,
    message: string,
    extra: { retryAfterMs?: number; resetAt?: number; status?: number } = {},
  ) {
    super(message);
    this.name = 'LLMError';
    this.kind = kind;
    this.retryAfterMs = extra.retryAfterMs;
    this.resetAt = extra.resetAt;
    this.status = extra.status;
  }
}

export interface LLMClient {
  complete(messages: readonly LLMMessage[], options?: LLMRequestOptions): Promise<LLMResponse>;
}

export const DEFAULT_LLM_TIMEOUT_MS = 20000;
/** Base backoff for a retried call; doubles each attempt, capped. */
export const RETRY_BASE_MS = 400;
export const RETRY_CAP_MS = 8000;

/** Rough token count (both providers bill ~4 characters per token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export function estimateMessagesTokens(messages: readonly LLMMessage[]): number {
  let total = 0;
  for (const message of messages) total += estimateTokens(message.content) + 4;
  return total;
}

/** Only these failures are worth another attempt; the rest fall back at once. */
export function isRetryable(kind: LLMErrorKind): boolean {
  return kind === 'timeout' || kind === 'rate_limit' || kind === 'upstream' || kind === 'network';
}

/** Wait before attempt `attempt` (0-based): the provider's Retry-After wins. */
export function retryDelayMs(attempt: number, error: LLMError): number {
  if (error.retryAfterMs !== undefined) return error.retryAfterMs;
  return Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** attempt);
}

export interface RetryPolicy {
  /** Extra attempts after the first one. 0 means a single try. */
  retries: number;
  sleep?: (ms: number) => Promise<void>;
  /** Called before each wait, for the cost log / inspector. */
  onRetry?: (attempt: number, error: LLMError, delayMs: number) => void;
}

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run a call with the §7b retry rules: session limits, saturation, upstream
 * errors, timeouts and network failures retry with backoff; daily quota, auth,
 * context length and garbage responses return immediately so the caller can use
 * the fallback AI (or shorten the prompt) without wasting the budget.
 */
export async function completeWithRetry(
  client: LLMClient,
  messages: readonly LLMMessage[],
  options: LLMRequestOptions,
  policy: RetryPolicy,
): Promise<LLMResponse> {
  const sleep = policy.sleep ?? realSleep;
  let attempt = 0;
  for (;;) {
    try {
      return await client.complete(messages, options);
    } catch (error) {
      if (!(error instanceof LLMError)) throw error;
      if (attempt >= policy.retries || !isRetryable(error.kind)) throw error;
      const delay = retryDelayMs(attempt, error);
      policy.onRetry?.(attempt, error, delay);
      attempt += 1;
      await sleep(delay);
    }
  }
}

/** A client that retries another client (used by the worker's proxy client). */
export class RetryingLLMClient implements LLMClient {
  private readonly inner: LLMClient;
  private readonly policy: RetryPolicy;

  constructor(inner: LLMClient, policy: RetryPolicy) {
    this.inner = inner;
    this.policy = policy;
  }

  complete(messages: readonly LLMMessage[], options: LLMRequestOptions = {}): Promise<LLMResponse> {
    return completeWithRetry(this.inner, messages, options, this.policy);
  }
}

/**
 * Deterministic client for tests and for running with the LLM off. Replies are
 * served in order; once the list is empty the last good reply repeats. A queued
 * LLMError is thrown instead, so retry/fallback paths are testable.
 */
export class MockLLM implements LLMClient {
  readonly calls: LLMMessage[][] = [];
  readonly options: LLMRequestOptions[] = [];
  private readonly replies: (string | LLMError)[];
  private lastGood = '{"action":null}';
  private callCount = 0;

  constructor(replies: readonly (string | LLMError)[] = []) {
    this.replies = [...replies];
  }

  get callsMade(): number {
    return this.callCount;
  }

  async complete(
    messages: readonly LLMMessage[],
    options: LLMRequestOptions = {},
  ): Promise<LLMResponse> {
    this.callCount += 1;
    this.calls.push(messages.map((message) => ({ ...message })));
    this.options.push({ ...options });
    const reply = this.replies.shift();
    if (reply instanceof LLMError) throw reply;
    if (typeof reply === 'string') this.lastGood = reply;
    const text = typeof reply === 'string' ? reply : this.lastGood;
    const tokensIn = estimateMessagesTokens(messages);
    const tokensOut = estimateTokens(text);
    return { text, model: 'mock', tokensIn, tokensOut, latencyMs: 0 };
  }
}

/** A client that always fails the same way (network down, key revoked, …). */
export class FailingLLM implements LLMClient {
  readonly error: LLMError;
  calls = 0;

  constructor(error: LLMError) {
    this.error = error;
  }

  async complete(): Promise<LLMResponse> {
    this.calls += 1;
    throw this.error;
  }
}
