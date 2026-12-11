import { describe, expect, it, vi } from 'vitest';
import {
  FailingLLM,
  LLMError,
  MockLLM,
  RETRY_BASE_MS,
  RETRY_CAP_MS,
  RetryingLLMClient,
  completeWithRetry,
  estimateMessagesTokens,
  estimateTokens,
  isRetryable,
  retryDelayMs,
} from '../mind/llm.ts';
import type { LLMResponse } from '../mind/llm.ts';

const messages = [{ role: 'user' as const, content: 'plan my day' }];

describe('mock llm', () => {
  it('returns canned JSON in order and records each call', async () => {
    const llm = new MockLLM(['{"a":1}', '{"b":2}']);
    const first = await llm.complete(messages, { purpose: 'plan' });
    const second = await llm.complete(messages);
    expect(first.text).toBe('{"a":1}');
    expect(second.text).toBe('{"b":2}');
    expect(llm.callsMade).toBe(2);
    expect(llm.calls[0]).toEqual(messages);
    expect(llm.options[0]?.purpose).toBe('plan');
  });

  it('repeats the last good reply once its list runs out', async () => {
    const llm = new MockLLM(['{"only":true}']);
    expect((await llm.complete(messages)).text).toBe('{"only":true}');
    expect((await llm.complete(messages)).text).toBe('{"only":true}');
  });

  it('counts tokens and reports zero latency', async () => {
    const llm = new MockLLM(['abcdefgh']);
    const reply = await llm.complete(messages);
    expect(reply.tokensIn).toBe(estimateMessagesTokens(messages));
    expect(reply.tokensOut).toBe(2);
    expect(reply.latencyMs).toBe(0);
  });

  it('throws a queued error instead of replying', async () => {
    const llm = new MockLLM([new LLMError('timeout', 'slow'), '{"ok":true}']);
    await expect(llm.complete(messages)).rejects.toBeInstanceOf(LLMError);
    expect((await llm.complete(messages)).text).toBe('{"ok":true}');
  });
});

describe('retry policy', () => {
  it('retries only the transient kinds', () => {
    expect(isRetryable('timeout')).toBe(true);
    expect(isRetryable('rate_limit')).toBe(true);
    expect(isRetryable('upstream')).toBe(true);
    expect(isRetryable('network')).toBe(true);
    expect(isRetryable('daily_quota')).toBe(false);
    expect(isRetryable('auth')).toBe(false);
    expect(isRetryable('context_length')).toBe(false);
    expect(isRetryable('invalid_response')).toBe(false);
  });

  it('backs off exponentially, capped, and honours Retry-After', () => {
    const e = new LLMError('upstream', 'x');
    expect(retryDelayMs(0, e)).toBe(RETRY_BASE_MS);
    expect(retryDelayMs(1, e)).toBe(RETRY_BASE_MS * 2);
    expect(retryDelayMs(20, e)).toBe(RETRY_CAP_MS);
    const told = new LLMError('upstream', 'saturated', { retryAfterMs: 1234 });
    expect(retryDelayMs(0, told)).toBe(1234);
  });

  it('retries a transient failure then succeeds, without real waiting', async () => {
    const llm = new MockLLM([new LLMError('upstream', '502'), '{"ok":1}']);
    const sleeps: number[] = [];
    const reply = await completeWithRetry(llm, messages, {}, {
      retries: 2,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    expect(reply.text).toBe('{"ok":1}');
    expect(sleeps).toEqual([RETRY_BASE_MS]);
    expect(llm.callsMade).toBe(2);
  });

  it('gives up after the retry budget and reports how many tries were made', async () => {
    const llm = new MockLLM([
      new LLMError('timeout', '1'),
      new LLMError('timeout', '2'),
      new LLMError('timeout', '3'),
    ]);
    const onRetry = vi.fn();
    await expect(
      completeWithRetry(llm, messages, {}, {
        retries: 2,
        sleep: async () => {},
        onRetry,
      }),
    ).rejects.toBeInstanceOf(LLMError);
    expect(llm.callsMade).toBe(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('does not retry a non-retryable failure or a non-LLM error', async () => {
    const daily = new MockLLM([new LLMError('daily_quota', 'out')]);
    await expect(completeWithRetry(daily, messages, {}, { retries: 5 })).rejects.toBeInstanceOf(
      LLMError,
    );
    expect(daily.callsMade).toBe(1);

    const broken: { complete: () => Promise<LLMResponse> } = {
      complete: async () => {
        throw new Error('garbage');
      },
    };
    await expect(completeWithRetry(broken, messages, {}, { retries: 5 })).rejects.toThrow(
      'garbage',
    );
  });

  it('a RetryingLLMClient applies the same policy behind the LLMClient interface', async () => {
    const inner = new FailingLLM(new LLMError('network', 'offline'));
    const client = new RetryingLLMClient(inner, { retries: 1, sleep: async () => {} });
    await expect(client.complete(messages)).rejects.toBeInstanceOf(LLMError);
    expect(inner.calls).toBe(2);
  });
});

describe('token estimate', () => {
  it('roughly four characters per token, plus per-message overhead', () => {
    expect(estimateTokens('')).toBe(0);
    expect(estimateTokens('abcd')).toBe(1);
    expect(estimateTokens('abcde')).toBe(2);
    expect(estimateMessagesTokens([{ role: 'user', content: 'abcd' }])).toBe(5);
  });
});
