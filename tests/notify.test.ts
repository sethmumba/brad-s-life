import { describe, expect, it } from 'vitest';
import { smtpConfigFromEnv } from '../scripts/notify.mjs';

describe('smtpConfigFromEnv', () => {
  it('returns null when SMTP is not configured', () => {
    expect(smtpConfigFromEnv({})).toBeNull();
    expect(smtpConfigFromEnv({ SMTP_HOST: 'smtp.test' })).toBeNull();
    expect(smtpConfigFromEnv({ NOTIFY_TO: 'a@b.test' })).toBeNull();
  });

  it('uses defaults and falls back to SMTP_USER for the sender', () => {
    const config = smtpConfigFromEnv({
      SMTP_HOST: 'smtp.test',
      SMTP_USER: 'u@test',
      SMTP_PASS: 'secret',
      NOTIFY_TO: 'owner@test',
    });
    expect(config).toMatchObject({
      host: 'smtp.test',
      port: 587,
      secure: false,
      user: 'u@test',
      pass: 'secret',
      from: 'u@test',
      to: 'owner@test',
    });
  });

  it('reads port and secure, preferring NOTIFY_FROM', () => {
    const config = smtpConfigFromEnv({
      SMTP_HOST: 'smtp.test',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      NOTIFY_FROM: 'bot@test',
      NOTIFY_TO: 'owner@test',
    });
    expect(config).toMatchObject({ port: 465, secure: true, from: 'bot@test' });
  });

  it('never includes secrets in a missing-config result', () => {
    expect(smtpConfigFromEnv({ SMTP_PASS: 'secret' })).toBeNull();
  });
});
