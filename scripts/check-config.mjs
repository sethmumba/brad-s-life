// Smoke check: `node --env-file=.env scripts/check-config.mjs`
// Prints which non-secret settings loaded, never the key itself.
import { loadConfig } from '../server/config.ts';

try {
  const config = loadConfig();
  console.log('config ok');
  console.log({
    llmBaseUrl: config.llmBaseUrl,
    llmModel: config.llmModel,
    llmApiKey: config.llmApiKey ? '<set>' : '<empty>',
    llmMaxConcurrent: config.llmMaxConcurrent,
    smtpConfigured: Boolean(config.smtpHost && config.notifyTo),
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
