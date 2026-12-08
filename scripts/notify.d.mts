export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string | undefined;
  pass: string | undefined;
  from: string | undefined;
  to: string;
}

export function smtpConfigFromEnv(
  env?: Record<string, string | undefined>,
): SmtpConfig | null;
