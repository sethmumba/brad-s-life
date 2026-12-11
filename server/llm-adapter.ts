// The ONE place that knows the LLM provider (CLAUDE.md §7b). Everything here is
// server-only: the base URL, the model name and the API key never reach the
// browser. Swap providers by rewriting this file, nothing else.
//
// OpenAI-compatible request: POST {baseUrl}/chat/completions with Bearer auth.
// JSON mode is not documented, so this adapter does not ask for it; the mind
// layer prompts for JSON and validates it (step 6.4).

import { LLMError } from '../mind/llm.ts';
import type { LLMMessage } from '../mind/llm.ts';

export interface AdapterConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  maxOutputTokens: number;
  timeoutMs: number;
}

export interface AdapterRequest {
  messages: readonly LLMMessage[];
  maxOutputTokens?: number;
}

export interface AdapterReply {
  text: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  /** x-quota-remaining when the provider sent it. */
  quotaRemaining?: number;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

interface ProviderErrorBody {
  error?: { code?: string; message?: string; reset_at?: string | number };
  code?: string;
  message?: string;
  reset_at?: string | number;
}

/** Provider body → typed error the mind layer can act on. */
function errorFor(status: number, body: ProviderErrorBody, retryAfter: string | null): LLMError {
  const code = body.error?.code ?? body.code ?? '';
  const message = body.error?.message ?? body.message ?? `HTTP ${status}`;
  const retryHeader = retryAfter ? Number(retryAfter) : NaN;
  const retryAfterMs = Number.isFinite(retryHeader) ? retryHeader * 1000 : undefined;
  const resetRaw = body.error?.reset_at ?? body.reset_at;
  const resetAt =
    resetRaw === undefined
      ? undefined
      : typeof resetRaw === 'number'
        ? resetRaw < 1e12
          ? resetRaw * 1000
          : resetRaw
        : Date.parse(resetRaw);

  if (status === 401 || status === 403) {
    return new LLMError('auth', `provider rejected the key: ${message}`, { status });
  }
  if (status === 429) {
    if (code === 'daily_quota_exceeded') {
      const midnightUtc = new Date();
      midnightUtc.setUTCHours(24, 0, 0, 0);
      return new LLMError('daily_quota', `daily quota used up: ${message}`, {
        status,
        resetAt: Number.isNaN(resetAt as number) ? midnightUtc.getTime() : resetAt,
      });
    }
    return new LLMError('rate_limit', `provider busy: ${code || message}`, {
      status,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }
  if (status === 503) {
    return new LLMError('upstream', `provider saturated: ${code || message}`, {
      status,
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
  }
  if (status === 502) {
    return new LLMError('upstream', `provider upstream error: ${message}`, { status });
  }
  if (status === 400 && /context_length_exceeded/.test(code || message)) {
    return new LLMError('context_length', `prompt too long: ${message}`, { status });
  }
  return new LLMError('upstream', `provider HTTP ${status}: ${message}`, { status });
}

async function readJson(response: Response): Promise<ProviderErrorBody & Record<string, unknown>> {
  try {
    return (await response.json()) as ProviderErrorBody & Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * One call, no retries (the mind layer owns the retry policy and the fallback).
 * Every failure becomes an `LLMError`; this never lets a provider detail leak
 * to the caller's logs except status and code.
 */
export async function callLLM(
  config: AdapterConfig,
  request: AdapterRequest,
  fetchFn: FetchLike = fetch,
): Promise<AdapterReply> {
  const body = {
    model: config.model,
    messages: request.messages,
    max_tokens: Math.min(
      request.maxOutputTokens ?? config.maxOutputTokens,
      config.maxOutputTokens,
    ),
  };

  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), config.timeoutMs);
  let response: Response;
  try {
    try {
      response = await fetchFn(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: deadline.signal,
      });
    } catch (error) {
      if (deadline.signal.aborted) {
        throw new LLMError('timeout', `provider did not answer within ${config.timeoutMs} ms`);
      }
      const reason = error instanceof Error ? error.name : 'unknown';
      throw new LLMError('network', `could not reach provider (${reason})`);
    }

    if (!response.ok) {
      throw errorFor(response.status, await readJson(response), response.headers.get('retry-after'));
    }

    const json = (await readJson(response)) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = json.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || text.length === 0) {
      throw new LLMError('invalid_response', 'provider returned no message content');
    }
    const quotaHeader = response.headers.get('x-quota-remaining');
    const quota = quotaHeader === null ? NaN : Number(quotaHeader);
    return {
      text,
      model: json.model ?? config.model,
      tokensIn: json.usage?.prompt_tokens ?? 0,
      tokensOut: json.usage?.completion_tokens ?? 0,
      ...(Number.isFinite(quota) ? { quotaRemaining: quota } : {}),
    };
  } finally {
    clearTimeout(timer);
  }
}
