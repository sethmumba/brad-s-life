// Server config assembled for the proxy from env vars only. Wraps the strict
// loader so a missing key is a clean 503 with a named variable, never a crash
// and never a leaked value.

import { ConfigError, loadConfig } from './config.ts';
import type { ProxyConfig } from './llm-handler.ts';
import type { Env } from './config.ts';

export interface ProxyConfigResult {
  config: ProxyConfig;
  ready: boolean;
  missing: string[];
}

export function configFromEnv(env: Env = process.env): ProxyConfigResult {
  const missing: string[] = [];
  for (const key of ['LLM_BASE_URL', 'LLM_API_KEY', 'LLM_MODEL', 'APP_ACCESS_PASSWORD']) {
    if (!env[key]?.trim()) missing.push(key);
  }
  if (missing.length > 0) {
    // Return a placeholder config so callers can report the problem cleanly;
    // nothing may call the provider with it.
    return {
      config: {
        baseUrl: '',
        apiKey: '',
        model: '',
        maxOutputTokens: 0,
        timeoutMs: 0,
        thinking: false,
        appPassword: '',
      },
      ready: false,
      missing,
    };
  }
  try {
    const config = loadConfig(env);
    return {
      config: {
        baseUrl: config.llmBaseUrl,
        apiKey: config.llmApiKey,
        model: config.llmModel,
        maxOutputTokens: config.llmMaxOutputTokens,
        timeoutMs: config.llmTimeoutMs,
        thinking: config.llmThinking,
        maxConcurrent: config.llmMaxConcurrent,
        appPassword: env.APP_ACCESS_PASSWORD?.trim() ?? '',
      },
      ready: true,
      missing: [],
    };
  } catch (error) {
    return {
      config: {
        baseUrl: '',
        apiKey: '',
        model: '',
        maxOutputTokens: 0,
        timeoutMs: 0,
        thinking: false,
        appPassword: '',
      },
      ready: false,
      missing: [error instanceof ConfigError ? error.message : 'invalid configuration'],
    };
  }
}
