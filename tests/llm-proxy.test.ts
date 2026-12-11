import { describe, expect, it } from 'vitest';
import { passwordMatches } from '../server/auth.ts';
import { callLLM } from '../server/llm-adapter.ts';
import type { AdapterConfig } from '../server/llm-adapter.ts';
import {
  DEFAULT_RATE_LIMITS,
  MemoryCounters,
  handleLlmRequest,
} from '../server/llm-handler.ts';
import type { CostRecord, ProxyRequest } from '../server/llm-handler.ts';
import { LLMError } from '../mind/llm.ts';
import { ProxyLLMClient } from '../mind/proxy-client.ts';

const config: AdapterConfig & { appPassword: string } = {
  baseUrl: 'https://llm.example/v1',
  apiKey: 'sk-SECRET-do-not-echo',
  model: 'deepseek-v4.1-flash-free',
  maxOutputTokens: 1500,
  timeoutMs: 20000,
  appPassword: 'letmein-pw',
};

const body = JSON.stringify({ messages: [{ role: 'user', content: 'hello' }], purpose: 'plan' });

function request(overrides: Partial<ProxyRequest> = {}): ProxyRequest {
  return {
    method: 'POST',
    headers: { 'x-app-password': config.appPassword },
    body,
    ip: '1.2.3.4',
    ...overrides,
  };
}

function jsonResponse(value: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

const okBody = {
  model: 'deepseek-v4.1-flash-free',
  choices: [{ message: { content: '{"action":null}' } }],
  usage: { prompt_tokens: 12, completion_tokens: 3 },
};

describe('password check', () => {
  it('accepts the exact password, rejects missing, wrong and empty', () => {
    expect(passwordMatches('pw', 'pw')).toBe(true);
    expect(passwordMatches('pw', 'nope')).toBe(false);
    expect(passwordMatches('pw', '')).toBe(false);
    expect(passwordMatches('pw', undefined)).toBe(false);
    expect(passwordMatches(undefined, 'pw')).toBe(false);
    // Different lengths must not throw (hashing equalises them).
    expect(passwordMatches('a', 'aaaaaaaaaaaaaaaaaaaa')).toBe(false);
  });
});

describe('llm proxy handler', () => {
  it('returns 401 without or with a wrong password, before touching the provider', async () => {
    let fetched = 0;
    const deps = {
      config,
      fetchFn: async () => {
        fetched += 1;
        return jsonResponse(okBody);
      },
    };
    expect((await handleLlmRequest(request({ headers: {} }), deps)).status).toBe(401);
    expect(
      (await handleLlmRequest(request({ headers: { 'x-app-password': 'wrong' } }), deps)).status,
    ).toBe(401);
    expect(fetched).toBe(0);
  });

  it('rejects the wrong method and an oversized body', async () => {
    const deps = { config };
    expect((await handleLlmRequest(request({ method: 'GET' }), deps)).status).toBe(405);
    const huge = request({ body: 'x'.repeat(300 * 1024) });
    expect((await handleLlmRequest(huge, deps)).status).toBe(413);
  });

  it('rejects a malformed message list', async () => {
    const deps = { config };
    for (const bad of [
      'not json',
      JSON.stringify({}),
      JSON.stringify({ messages: [] }),
      JSON.stringify({ messages: [{ role: 'system', content: 5 }] }),
      JSON.stringify({ messages: [{ role: 'tool', content: 'x' }] }),
    ]) {
      expect((await handleLlmRequest(request({ body: bad }), deps)).status).toBe(400);
    }
  });

  it('proxies a good call and never echoes the secret', async () => {
    const seen: string[] = [];
    const deps = {
      config,
      fetchFn: async (url: string, init: RequestInit) => {
        seen.push(String(url));
        expect((init.headers as Record<string, string>).authorization).toBe(
          'Bearer sk-SECRET-do-not-echo',
        );
        return jsonResponse(okBody, 200, { 'x-quota-remaining': '98765' });
      },
    };
    const res = await handleLlmRequest(request(), deps);
    expect(res.status).toBe(200);
    expect(res.body.text).toBe('{"action":null}');
    expect(res.body.quotaRemaining).toBe(98765);
    expect(seen[0]).toBe('https://llm.example/v1/chat/completions');
    expect(JSON.stringify(res.body)).not.toContain('SECRET');
    expect(JSON.stringify(res.body)).not.toContain('letmein');
  });

  it('maps provider errors to typed kinds and hides the key', async () => {
    const cases: Array<[number, Record<string, unknown>, string]> = [
      [401, { error: { message: 'bad key sk-SECRET-do-not-echo' } }, 'auth'],
      [429, { error: { code: 'session_limit_reached', message: 'busy' } }, 'rate_limit'],
      [429, { error: { code: 'daily_quota_exceeded', message: 'out', reset_at: '2026-12-12T00:00:00Z' } }, 'daily_quota'],
      [503, { error: { code: 'upstream_saturated', message: 'sat' } }, 'upstream'],
      [502, { error: { code: 'upstream_error', message: 'up' } }, 'upstream'],
      [400, { error: { code: 'context_length_exceeded', message: 'long' } }, 'context_length'],
    ];
    for (const [status, payload, kind] of cases) {
      const deps = { config, fetchFn: async () => jsonResponse(payload, status) };
      const res = await handleLlmRequest(request(), deps);
      expect(res.body.error).toBe(kind);
      expect(JSON.stringify(res.body)).not.toContain('SECRET');
    }
  });

  it('reports a timeout as a timeout kind', async () => {
    const deps = {
      config: { ...config, timeoutMs: 5 },
      fetchFn: (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    };
    const res = await handleLlmRequest(request(), deps);
    expect(res.status).toBe(504);
    expect(res.body.error).toBe('timeout');
  });

  it('applies the per-IP and per-day caps', async () => {
    const counters = new MemoryCounters();
    const deps = {
      config,
      fetchFn: async () => jsonResponse(okBody),
      counters,
      limits: { perIpPerMinute: 2, perDay: 3 },
      now: () => 1_000_000,
    };
    expect((await handleLlmRequest(request(), deps)).status).toBe(200);
    expect((await handleLlmRequest(request(), deps)).status).toBe(200);
    const third = await handleLlmRequest(request(), deps);
    expect(third.status).toBe(429);
    expect(third.body.error).toBe('rate_limited');
    // A different IP still has the day's remaining slot.
    const other = await handleLlmRequest(request({ ip: '5.6.7.8' }), deps);
    expect(other.status).toBe(200);
    const capped = await handleLlmRequest(request({ ip: '9.9.9.9' }), deps);
    expect(capped.status).toBe(429);
    expect(DEFAULT_RATE_LIMITS.perDay).toBeGreaterThan(0);
  });

  it('reports each call to the cost log without secrets', async () => {
    const records: CostRecord[] = [];
    const deps = {
      config,
      fetchFn: async () => jsonResponse(okBody, 200, { 'x-quota-remaining': '5' }),
      onCall: (record: CostRecord) => records.push(record),
    };
    await handleLlmRequest(request(), deps);
    expect(records).toHaveLength(1);
    expect(records[0]?.purpose).toBe('plan');
    expect(records[0]?.ok).toBe(true);
    expect(records[0]?.tokensIn).toBe(12);
    expect(records[0]?.quotaRemaining).toBe(5);
    expect(JSON.stringify(records)).not.toContain('SECRET');
  });
});

describe('adapter direct', () => {
  it('throws a typed error on a non-JSON error body', async () => {
    const deps = async () => new Response('oops', { status: 500 });
    await expect(callLLM(config, { messages: [] }, deps)).rejects.toBeInstanceOf(LLMError);
  });

  it('throws invalid_response when the provider sends no content', async () => {
    const deps = async () => jsonResponse({ choices: [] });
    await expect(callLLM(config, { messages: [] }, deps)).rejects.toMatchObject({
      kind: 'invalid_response',
    });
  });

  it('names a length-capped reasoning reply instead of using reasoning_content', async () => {
    const deps = async () =>
      jsonResponse({
        choices: [
          {
            finish_reason: 'length',
            message: { content: null, reasoning_content: 'thinking hard for a long time' },
          },
        ],
      });
    await expect(callLLM(config, { messages: [] }, deps)).rejects.toMatchObject({
      kind: 'invalid_response',
      message: expect.stringContaining('token cap'),
    });
  });

  it('never runs more provider calls at once than maxConcurrent', async () => {
    let active = 0;
    let peak = 0;
    const deps = {
      config: { ...config, maxConcurrent: 2 },
      fetchFn: async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return jsonResponse(okBody);
      },
    };
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        handleLlmRequest(request({ ip: `10.0.0.${i}` }), deps),
      ),
    );
    expect(peak).toBeLessThanOrEqual(2);
  });

  it('carries the reasoning token count from usage', async () => {
    const deps = async () =>
      jsonResponse({
        model: 'm',
        choices: [{ finish_reason: 'stop', message: { content: '{"action":null}' } }],
        usage: {
          prompt_tokens: 5,
          completion_tokens: 40,
          completion_tokens_details: { reasoning_tokens: 33 },
        },
      });
    const reply = await callLLM(config, { messages: [] }, deps);
    expect(reply.reasoningTokens).toBe(33);
  });

  it('asks the provider not to think first when LLM_THINKING=off', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const capture = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      return jsonResponse(okBody);
    }) as unknown as typeof fetch;
    await callLLM({ ...config, thinking: false }, { messages: [] }, capture);
    await callLLM({ ...config, thinking: true }, { messages: [] }, capture);
    expect(bodies[0]?.chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(bodies[1]).not.toHaveProperty('chat_template_kwargs');
  });
});

describe('proxy llm client (mind layer)', () => {
  it('queues calls so no more than maxConcurrent run at once', async () => {
    let active = 0;
    let peak = 0;
    const client = new ProxyLLMClient({
      password: 'pw',
      maxConcurrent: 2,
      fetchFn: (async () => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        return jsonResponse({ text: 'ok', model: 'm', tokensIn: 1, tokensOut: 1 });
      }) as unknown as typeof fetch,
    });
    await Promise.all(
      Array.from({ length: 6 }, () => client.complete([{ role: 'user', content: 'x' }], {})),
    );
    expect(peak).toBe(2);
  });

  it('sends the password header and parses the reply', async () => {
    let sentHeader: string | undefined;
    const client = new ProxyLLMClient({
      password: 'pw-secret',
      fetchFn: (async (_url: string, init: RequestInit) => {
        sentHeader = (init.headers as Record<string, string>)['x-app-password'];
        return jsonResponse({
          text: '{"a":1}',
          model: 'deepseek',
          tokensIn: 4,
          tokensOut: 2,
          latencyMs: 9,
          quotaRemaining: 42,
        });
      }) as unknown as typeof fetch,
    });
    const reply = await client.complete([{ role: 'user', content: 'x' }], { purpose: 'chat' });
    expect(sentHeader).toBe('pw-secret');
    expect(reply.text).toBe('{"a":1}');
    expect(reply.quotaRemaining).toBe(42);
  });

  it('stops calling after the daily quota is exhausted, until reset', async () => {
    let clock = 1_000_000;
    let calls = 0;
    const client = new ProxyLLMClient({
      password: 'pw',
      now: () => clock,
      fetchFn: (async () => {
        calls += 1;
        return jsonResponse(
          { error: 'daily_quota', resetAt: clock + 60_000 },
          429,
        );
      }) as unknown as typeof fetch,
    });
    await expect(
      client.complete([{ role: 'user', content: 'x' }], {}),
    ).rejects.toMatchObject({ kind: 'daily_quota' });
    expect(client.quotaBlocked).toBe(true);
    // A second call is refused locally without hitting the network.
    await expect(
      client.complete([{ role: 'user', content: 'x' }], {}),
    ).rejects.toMatchObject({ kind: 'daily_quota' });
    expect(calls).toBe(1);
    clock += 120_000;
    expect(client.quotaBlocked).toBe(false);
  });
});
