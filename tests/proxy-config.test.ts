import { describe, expect, it } from 'vitest';
import { configFromEnv } from '../server/proxy-config.ts';

describe('proxy config from env', () => {
  it('reports every missing required variable by name, never a value', () => {
    const result = configFromEnv({});
    expect(result.ready).toBe(false);
    expect(result.missing).toEqual([
      'LLM_BASE_URL',
      'LLM_API_KEY',
      'LLM_MODEL',
      'APP_ACCESS_PASSWORD',
    ]);
    expect(JSON.stringify(result)).not.toContain('sk-');
  });

  it('is ready with all four set and carries the non-secret defaults', () => {
    const result = configFromEnv({
      LLM_BASE_URL: 'https://llm.example/v1/',
      LLM_API_KEY: 'sk-abc',
      LLM_MODEL: 'deepseek-v4.1-flash-free',
      APP_ACCESS_PASSWORD: 'pw',
    });
    expect(result.ready).toBe(true);
    expect(result.config.baseUrl).toBe('https://llm.example/v1');
    expect(result.config.maxOutputTokens).toBe(1500);
    expect(result.config.timeoutMs).toBe(20000);
    expect(result.config.thinking).toBe(false); // LLM_THINKING defaults off
    expect(result.config.appPassword).toBe('pw');
  });

  it('honours LLM_THINKING=on and rejects a bad value by name', () => {
    const base = {
      LLM_BASE_URL: 'https://llm.example/v1',
      LLM_API_KEY: 'sk-abc',
      LLM_MODEL: 'm',
      APP_ACCESS_PASSWORD: 'pw',
    };
    expect(configFromEnv({ ...base, LLM_THINKING: 'on' }).config.thinking).toBe(true);
    expect(configFromEnv({ ...base, LLM_THINKING: 'OFF' }).config.thinking).toBe(false);
    const bad = configFromEnv({ ...base, LLM_THINKING: 'maybe' });
    expect(bad.ready).toBe(false);
    expect(bad.missing.join(' ')).toMatch(/LLM_THINKING/);
  });

  it('turns a broken URL into a not-ready result with a message', () => {
    const result = configFromEnv({
      LLM_BASE_URL: 'not a url',
      LLM_API_KEY: 'sk-abc',
      LLM_MODEL: 'm',
      APP_ACCESS_PASSWORD: 'pw',
    });
    expect(result.ready).toBe(false);
    expect(result.missing.join(' ')).toMatch(/LLM_BASE_URL/);
  });
});
