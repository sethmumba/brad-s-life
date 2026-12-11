// Plain request handler for the LLM proxy (instruction.md step 6.2). Used by
// the local dev server today and by the Vercel wrapper in `api/` later, so
// neither copy of the logic can drift.
//
// Responsibilities:
//  - require the app password in `x-app-password` (constant time, 401 otherwise)
//  - validate the message list, then call the provider adapter once
//  - best-effort per-IP rate limit and a per-day call cap
//  - never log or return the API key or the password
//
// It does NOT retry: the mind layer owns retry/backoff and falls back to the
// utility AI (CLAUDE.md §1). A provider failure here is one clean typed error.

import { passwordMatches } from './auth.ts';
import { callLLM } from './llm-adapter.ts';
import type { AdapterConfig, AdapterReply, FetchLike } from './llm-adapter.ts';
import { LLMError, estimateMessagesTokens } from '../mind/llm.ts';
import type { LLMMessage } from '../mind/llm.ts';

export interface ProxyRequest {
  method: string;
  /** Lower-cased header lookup is the caller's job, or use the plain record. */
  headers: Record<string, string | string[] | undefined>;
  /** Raw body text, already size-limited by the transport. */
  body: string;
  /** Client address for the per-IP limit; best effort only. */
  ip?: string;
}

export interface ProxyResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export interface ProxyConfig extends AdapterConfig {
  appPassword: string;
}

export interface RateLimits {
  /** Max calls from one IP per rolling minute. */
  perIpPerMinute: number;
  /** Max calls per UTC day across the app. */
  perDay: number;
}

export const DEFAULT_RATE_LIMITS: RateLimits = { perIpPerMinute: 30, perDay: 400 };

/**
 * In-memory, best-effort counters. Serverless instances do not share memory, so
 * nothing here is a correctness guarantee (the real budget is enforced in the
 * mind layer with LLM_CALL_BUDGET_PER_GAME_HOUR). It only stops a runaway loop.
 */
export class MemoryCounters {
  private readonly perIp = new Map<string, { windowStart: number; count: number }>();
  private day = '';
  private dayCount = 0;

  /** Record one accepted call; returns false when a limit is exceeded. */
  tryAcquire(ip: string, limits: RateLimits, now = Date.now()): boolean {
    const today = new Date(now).toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.dayCount = 0;
    }
    if (this.dayCount >= limits.perDay) return false;

    const minute = Math.floor(now / 60000);
    const entry = this.perIp.get(ip);
    if (!entry || entry.windowStart !== minute) {
      this.perIp.set(ip, { windowStart: minute, count: 1 });
    } else {
      if (entry.count >= limits.perIpPerMinute) return false;
      entry.count += 1;
    }
    // Keep the map from growing without bound.
    if (this.perIp.size > 5000) this.perIp.clear();
    this.dayCount += 1;
    return true;
  }
}

export interface HandlerDeps {
  config: ProxyConfig;
  fetchFn?: FetchLike;
  limits?: RateLimits;
  counters?: MemoryCounters;
  now?: () => number;
  /** Called after each call for the cost log (step 6.3). */
  onCall?: (record: CostRecord) => void;
}

export interface CostRecord {
  at: number;
  ip: string;
  purpose: string;
  model?: string;
  ok: boolean;
  tokensIn: number;
  tokensOut: number;
  /** Completion tokens spent on hidden reasoning (subset of tokensOut). */
  reasoningTokens?: number;
  latencyMs: number;
  quotaRemaining?: number;
  errorKind?: string;
  status?: number;
}

const MAX_BODY_BYTES = 256 * 1024;
const MAX_MESSAGES = 24;
const MAX_CHARS_PER_MESSAGE = 24000;

function header(headers: ProxyRequest['headers'], name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function bad(status: number, error: string): ProxyResponse {
  return { status, body: { error } };
}

function parseMessages(raw: string): LLMMessage[] | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const messages = (data as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return null;
  }
  const parsed: LLMMessage[] = [];
  for (const item of messages) {
    if (!item || typeof item !== 'object') return null;
    const role = (item as { role?: unknown }).role;
    const content = (item as { content?: unknown }).content;
    if (role !== 'system' && role !== 'user' && role !== 'assistant') return null;
    if (typeof content !== 'string' || content.length > MAX_CHARS_PER_MESSAGE) return null;
    parsed.push({ role, content });
  }
  return parsed;
}

function redact(message: string, config: ProxyConfig): string {
  let safe = message.replace(/Bearer\s+\S+/gi, 'Bearer <redacted>');
  // A provider may echo the key it was given; mask it and the password.
  for (const secret of [config.apiKey, config.appPassword]) {
    if (secret && secret.length >= 4) safe = safe.split(secret).join('<redacted>');
  }
  return safe;
}

/** Convert one adapter reply to an HTTP response body (no provider secrets). */
function replyBody(reply: AdapterReply, latencyMs: number): Record<string, unknown> {
  return {
    text: reply.text,
    model: reply.model,
    tokensIn: reply.tokensIn,
    tokensOut: reply.tokensOut,
    latencyMs,
    ...(reply.quotaRemaining === undefined ? {} : { quotaRemaining: reply.quotaRemaining }),
  };
}

/**
 * Handle `POST /api/llm`. Pure: every dependency (config, fetch, clock) is
 * injected, so tests drive every branch with a stub transport.
 */
export async function handleLlmRequest(
  request: ProxyRequest,
  deps: HandlerDeps,
): Promise<ProxyResponse> {
  const { config } = deps;
  const ip = request.ip ?? 'unknown';
  const now = deps.now ?? Date.now;

  if (!passwordMatches(config.appPassword, header(request.headers, 'x-app-password'))) {
    return bad(401, 'unauthorized');
  }
  if (request.method !== 'POST') {
    return { status: 405, body: { error: 'method not allowed' }, headers: { allow: 'POST' } };
  }
  if (request.body.length > MAX_BODY_BYTES) return bad(413, 'request body too large');

  const messages = parseMessages(request.body);
  if (!messages) return bad(400, 'invalid messages');

  const counters = deps.counters ?? new MemoryCounters();
  const limits = deps.limits ?? DEFAULT_RATE_LIMITS;
  if (!counters.tryAcquire(ip, limits, now())) {
    return { status: 429, body: { error: 'rate_limited' }, headers: { 'retry-after': '60' } };
  }

  let purpose = 'chat';
  let maxOutputTokens: number | undefined;
  try {
    const meta = JSON.parse(request.body) as { purpose?: unknown; maxOutputTokens?: unknown };
    if (typeof meta.purpose === 'string' && meta.purpose.length <= 32) purpose = meta.purpose;
    if (typeof meta.maxOutputTokens === 'number' && meta.maxOutputTokens > 0) {
      maxOutputTokens = Math.floor(meta.maxOutputTokens);
    }
  } catch {
    // Body already parsed once above; this cannot fail, but never crash on it.
  }

  const startedAt = now();
  const report = (record: Omit<CostRecord, 'at' | 'ip' | 'purpose'>): void => {
    deps.onCall?.({ at: startedAt, ip, purpose, ...record });
  };

  try {
    const reply = await callLLM(
      config,
      { messages, ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }) },
      deps.fetchFn ?? fetch,
    );
    const latencyMs = now() - startedAt;
    report({
      ok: true,
      model: reply.model,
      tokensIn: reply.tokensIn || estimateMessagesTokens(messages),
      tokensOut: reply.tokensOut,
      ...(reply.reasoningTokens === undefined ? {} : { reasoningTokens: reply.reasoningTokens }),
      latencyMs,
      ...(reply.quotaRemaining === undefined ? {} : { quotaRemaining: reply.quotaRemaining }),
    });
    return { status: 200, body: replyBody(reply, latencyMs) };
  } catch (error) {
    const typed = error instanceof LLMError ? error : null;
    report({
      ok: false,
      tokensIn: estimateMessagesTokens(messages),
      tokensOut: 0,
      latencyMs: now() - startedAt,
      errorKind: typed?.kind ?? 'unknown',
      ...(typed?.status === undefined ? {} : { status: typed.status }),
    });
    if (!typed) return bad(500, 'internal error');
    // Surface the kind (the mind layer switches on it) but never provider internals.
    return {
      status: typed.kind === 'timeout' ? 504 : typed.kind === 'auth' ? 502 : 502,
      body: {
        error: typed.kind,
        message: redact(typed.message, config),
        ...(typed.retryAfterMs === undefined ? {} : { retryAfterMs: typed.retryAfterMs }),
        ...(typed.resetAt === undefined ? {} : { resetAt: typed.resetAt }),
      },
    };
  }
}

