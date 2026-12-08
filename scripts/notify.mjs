#!/usr/bin/env node
// Working-protocol notifier: `node scripts/notify.mjs "message"`.
// Sends email when SMTP_HOST and NOTIFY_TO are set; otherwise prints and
// appends to notifications.log and exits 0. Credentials are never printed.
import { appendFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export function smtpConfigFromEnv(env = process.env) {
  const host = env.SMTP_HOST?.trim();
  const to = env.NOTIFY_TO?.trim();
  if (!host || !to) return null;
  const port = Number(env.SMTP_PORT ?? 587);
  return {
    host,
    port: Number.isInteger(port) ? port : 587,
    secure: env.SMTP_SECURE?.trim().toLowerCase() === 'true',
    user: env.SMTP_USER?.trim() || undefined,
    pass: env.SMTP_PASS || undefined,
    from: env.NOTIFY_FROM?.trim() || env.SMTP_USER?.trim() || undefined,
    to,
  };
}

function logFallback(message) {
  const line = `[${new Date().toISOString()}] ${message}`;
  console.log(line);
  appendFileSync(new URL('../notifications.log', import.meta.url), line + '\n');
}

async function main() {
  const message = process.argv.slice(2).join(' ') || '(empty message)';
  const smtp = smtpConfigFromEnv();
  if (!smtp) {
    logFallback(message);
    return;
  }

  try {
    const { createTransport } = await import('nodemailer');
    const transport = createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    });
    const info = await transport.sendMail({
      from: smtp.from,
      to: smtp.to,
      subject: 'LifeSim notification',
      text: message,
    });
    console.log(`sent: ${info.messageId}`);
  } catch (error) {
    // SMTP failure must not break the build protocol; fall back to the log.
    console.error(`smtp failed, logged instead: ${error?.message ?? error}`);
    logFallback(message);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main();
}
