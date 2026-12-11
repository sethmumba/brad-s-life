// Reads env vars once at server start and fails fast with a clear message, so a
// missing or malformed key never becomes a silent 401 or NaN later on.
// Secrets are never echoed: errors name the variable, never its value.

export interface Config {
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  llmMaxConcurrent: number;
  llmMaxOutputTokens: number;
  llmTimeoutMs: number;
  llmRetries: number;
  llmCallBudgetPerGameHour: number;
  llmDailyTokenSoftLimit: number;
  /** Send chat_template_kwargs.enable_thinking=false. LLM_THINKING=off|on. */
  llmThinking: boolean;
  smtpHost: string | undefined;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string | undefined;
  smtpPass: string | undefined;
  notifyFrom: string | undefined;
  notifyTo: string | undefined;
}

export type Env = Record<string, string | undefined>;

export class ConfigError extends Error {}

function required(env: Env, key: string): string {
  const value = env[key]?.trim();
  if (!value)
    throw new ConfigError(`Missing required env var ${key} (see .env.example).`);
  return value;
}

function integer(env: Env, key: string, fallback: number): number {
  const raw = env[key]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new ConfigError(
      `Env var ${key} must be a non-negative integer, got ${JSON.stringify(raw)}.`,
    );
  }
  return value;
}

function boolean(env: Env, key: string, fallback: boolean): boolean {
  const raw = env[key]?.trim().toLowerCase();
  if (!raw) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new ConfigError(
    `Env var ${key} must be "true" or "false", got ${JSON.stringify(raw)}.`,
  );
}

function optional(env: Env, key: string): string | undefined {
  return env[key]?.trim() || undefined;
}

/** LLM_THINKING=off|on. Off by default: measured faster and shorter (step 6.6). */
function thinkingMode(env: Env): boolean {
  const raw = env.LLM_THINKING?.trim().toLowerCase();
  if (!raw) return false;
  if (raw === 'on') return true;
  if (raw === 'off') return false;
  throw new ConfigError(
    `Env var LLM_THINKING must be "on" or "off", got ${JSON.stringify(raw)}.`,
  );
}

export function loadConfig(env: Env = process.env): Config {
  const llmBaseUrl = required(env, 'LLM_BASE_URL');
  try {
    new URL(llmBaseUrl);
  } catch {
    throw new ConfigError(
      `Env var LLM_BASE_URL is not a valid URL: ${JSON.stringify(llmBaseUrl)}.`,
    );
  }

  return {
    llmBaseUrl: llmBaseUrl.replace(/\/+$/, ''),
    llmApiKey: required(env, 'LLM_API_KEY'),
    llmModel: required(env, 'LLM_MODEL'),
    llmMaxConcurrent: integer(env, 'LLM_MAX_CONCURRENT', 4),
    llmMaxOutputTokens: integer(env, 'LLM_MAX_OUTPUT_TOKENS', 1500),
    llmTimeoutMs: integer(env, 'LLM_TIMEOUT_MS', 20000),
    llmRetries: integer(env, 'LLM_RETRIES', 2),
    llmCallBudgetPerGameHour: integer(env, 'LLM_CALL_BUDGET_PER_GAME_HOUR', 6),
    llmDailyTokenSoftLimit: integer(env, 'LLM_DAILY_TOKEN_SOFT_LIMIT', 20000000),
    llmThinking: thinkingMode(env),
    smtpHost: optional(env, 'SMTP_HOST'),
    smtpPort: integer(env, 'SMTP_PORT', 587),
    smtpSecure: boolean(env, 'SMTP_SECURE', false),
    smtpUser: optional(env, 'SMTP_USER'),
    smtpPass: optional(env, 'SMTP_PASS'),
    notifyFrom: optional(env, 'NOTIFY_FROM'),
    notifyTo: optional(env, 'NOTIFY_TO'),
  };
}
