// Measures how the provider answers the REAL day-plan prompt (step 6.6).
// The model is a reasoning model: it can spend the whole max_tokens budget on
// hidden reasoning and return no content at all. This script measures that
// instead of guessing.
//
//   node --env-file-if-exists=.env scripts/diagnose-plan-reply.mjs off=10 on=10
//
// Each arm runs the same prompt. "off" sends chat_template_kwargs
// {enable_thinking:false} (the only switch the provider honoured in probes);
// "on" sends the default. Prints shapes, lengths, pass rates and latency only —
// never the key or any secret value. Server-side script: calls the provider
// directly, so it needs LLM_BASE_URL/LLM_API_KEY in .env.
import { buildPrompt } from '../mind/prompt.ts';
import { validateReply } from '../mind/validator.ts';
import { parseModelJson } from '../mind/validator.ts';
import { createWorld } from '../sim/world.ts';
import { SimClock } from '../sim/clock.ts';
import { NEED_START } from '../sim/needs.ts';
import { nearbyObjects, openPlaces, locationNameAt, targetWorld } from '../mind/world-view.ts';

const base = process.env.LLM_BASE_URL ?? '';
const key = process.env.LLM_API_KEY ?? '';
const model = process.env.LLM_MODEL ?? '';
if (!base || !key || !model) {
  console.log('LLM_BASE_URL/LLM_API_KEY/LLM_MODEL missing: skipping.');
  process.exit(0);
}

const world = createWorld();
const VIEW = { graph: world.graph, registry: world.registry, locations: world.locations };
const target = targetWorld(VIEW);
const clock = new SimClock({ startMinutes: 7 * 60 }).state;
const built = buildPrompt({
  task: 'plan',
  state: {
    weekday: 1,
    hour: 7,
    minute: 0,
    season: 'spring',
    locationName: locationNameAt(VIEW, -46, -13),
    needs: { ...NEED_START },
    cash: 200,
    debt: 900,
    foodStock: 2,
    currentAction: null,
    trigger: 'morning: plan the day',
  },
  objects: nearbyObjects(VIEW, -46, -13),
  places: openPlaces(VIEW, clock),
});

const TIMEOUT_MS = 120000;

async function call({ thinking, maxTokens }) {
  const body = {
    model,
    messages: built.messages,
    max_tokens: maxTokens,
    ...(thinking ? {} : { chat_template_kwargs: { enable_thinking: false } }),
  };
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // not JSON: counted as a failure below
    }
    const choice = json?.choices?.[0] ?? {};
    const message = choice.message ?? {};
    const content = typeof message.content === 'string' ? message.content : '';
    const reasoning =
      typeof message.reasoning_content === 'string' ? message.reasoning_content : '';
    const usage = json?.usage ?? {};
    return {
      status: response.status,
      latencyMs: Date.now() - started,
      finish: choice.finish_reason ?? null,
      content,
      reasoningChars: reasoning.length,
      tokensOut: usage.completion_tokens ?? 0,
      reasoningTokens:
        usage.completion_tokens_details?.reasoning_tokens ??
        usage.reasoning_tokens ??
        null,
      error: json?.error ? String(json.error.code ?? json.error.message ?? 'error') : null,
    };
  } catch (error) {
    const cause = error?.cause?.code ?? error?.cause?.message ?? '';
    return {
      status: 0,
      latencyMs: Date.now() - started,
      finish: null,
      content: '',
      reasoningChars: 0,
      tokensOut: 0,
      reasoningTokens: null,
      error:
        error?.name === 'AbortError'
          ? 'timeout'
          : `${String(error?.message ?? error)}${cause ? ` (${cause})` : ''}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

const median = (values) => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

async function arm(label, { thinking, maxTokens, runs }) {
  const rows = [];
  for (let i = 1; i <= runs; i += 1) {
    const row = await call({ thinking, maxTokens });
    let jsonOk = false;
    let validatorOk = false;
    let why = '';
    if (row.content) {
      const parsed = parseModelJson(row.content);
      jsonOk = parsed !== null;
      if (jsonOk) {
        const result = validateReply(row.content, target);
        validatorOk = result.ok && result.shape === 'plan';
        if (!result.ok) why = result.reason;
        else if (result.shape !== 'plan') why = `shape=${result.shape}`;
      } else {
        why = 'unparseable';
      }
    }
    rows.push({ ...row, jsonOk, validatorOk });
    console.log(
      `  ${label} #${i} ${row.latencyMs} ms status=${row.status} finish=${row.finish}` +
        ` content=${row.content.length} reasoning=${row.reasoningChars}ch` +
        ` out=${row.tokensOut}tok${row.reasoningTokens === null ? '' : ` (reasoning ${row.reasoningTokens})`}` +
        `${row.error ? ` err=${row.error}` : ''} json=${jsonOk} plan=${validatorOk}` +
        `${why ? ` why=${why}` : ''}`,
    );
  }
  const latencies = rows.map((row) => row.latencyMs);
  const answered = rows.filter((row) => row.content.length > 0 && row.finish === 'stop');
  console.log(
    `\n== ${label} max_tokens=${maxTokens} thinking=${thinking ? 'on' : 'off'}\n` +
      ` content+stop: ${answered.length}/${rows.length}` +
      ` | valid JSON: ${rows.filter((row) => row.jsonOk).length}/${rows.length}` +
      ` | validator plan: ${rows.filter((row) => row.validatorOk).length}/${rows.length}` +
      ` | median ${median(latencies)} ms | worst ${Math.max(...latencies)} ms\n`,
  );
  return rows.filter((row) => row.validatorOk).length;
}

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [name, value] = arg.split('=');
    return [name, Number(value)];
  }),
);
const offRuns = args.off ?? 10;
const onRuns = args.on ?? 10;

console.log(`prompt ${built.estimatedTokens} tokens, model ${model}`);
if (offRuns > 0) await arm('thinking-off', { thinking: false, maxTokens: 4000, runs: offRuns });
if (onRuns > 0) await arm('thinking-on', { thinking: true, maxTokens: 8000, runs: onRuns });
