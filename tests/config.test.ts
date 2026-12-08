import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../server/config.ts';

const base = {
  LLM_BASE_URL: 'https://example.test/v1',
  LLM_API_KEY: 'test-key',
  LLM_MODEL: 'test-model',
};

describe('loadConfig', () => {
  it('uses documented defaults when optional vars are absent', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      llmMaxConcurrent: 4,
      llmMaxOutputTokens: 1500,
      llmTimeoutMs: 20000,
      llmRetries: 2,
      llmCallBudgetPerGameHour: 6,
      llmDailyTokenSoftLimit: 20000000,
      smtpPort: 587,
      smtpSecure: false,
      smtpHost: undefined,
      notifyTo: undefined,
    });
  });

  it('parses provided values and strips trailing slash from the base URL', () => {
    const config = loadConfig({
      ...base,
      LLM_BASE_URL: 'https://example.test/v1/',
      LLM_MAX_CONCURRENT: '5',
      SMTP_SECURE: 'true',
      NOTIFY_TO: 'owner@example.test',
    });
    expect(config.llmBaseUrl).toBe('https://example.test/v1');
    expect(config.llmMaxConcurrent).toBe(5);
    expect(config.smtpSecure).toBe(true);
    expect(config.notifyTo).toBe('owner@example.test');
  });

  it('names the missing variable and never prints secrets', () => {
    const withoutKey = {
      LLM_BASE_URL: base.LLM_BASE_URL,
      LLM_MODEL: base.LLM_MODEL,
    };
    expect(() => loadConfig(withoutKey)).toThrow(ConfigError);
    expect(() => loadConfig(withoutKey)).toThrow(/LLM_API_KEY/);
  });

  it('rejects a blank required value', () => {
    expect(() => loadConfig({ ...base, LLM_MODEL: '   ' })).toThrow(/LLM_MODEL/);
  });

  it('rejects a non-URL base URL', () => {
    expect(() => loadConfig({ ...base, LLM_BASE_URL: 'not a url' })).toThrow(
      /LLM_BASE_URL/,
    );
  });

  it('rejects non-integer numbers', () => {
    expect(() => loadConfig({ ...base, LLM_TIMEOUT_MS: 'soon' })).toThrow(
      /LLM_TIMEOUT_MS/,
    );
    expect(() => loadConfig({ ...base, LLM_RETRIES: '-1' })).toThrow(/LLM_RETRIES/);
  });

  it('rejects an ambiguous boolean', () => {
    expect(() => loadConfig({ ...base, SMTP_SECURE: 'yes' })).toThrow(/SMTP_SECURE/);
  });
});
