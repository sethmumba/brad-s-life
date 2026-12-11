// Brain inspector (instruction.md step 6.9, world.md §12): drives, plan, last
// prompt, last response and the fallback flag, so the player can see exactly
// why the character did something. DOM only; no Three.js.
import type { NeedKey, Needs } from '../../sim/needs.ts';
import { NEED_KEYS } from '../../sim/needs.ts';
import type { BrainExchange, MindState, PlanState, SimState } from '../../sim/state.ts';

// Stress is stored high-is-bad, so it ranks by its own value; every other need
// is high-is-good. Mirrors the needs panel's inverted stress bar.
function badness(needs: Needs, key: NeedKey): number {
  return key === 'stress' ? needs[key] : 100 - needs[key];
}

/** The needs pressing hardest right now, e.g. "hunger 18, stress 62". */
export function describeDrives(needs: Needs, count = 3): string {
  const ranked = [...NEED_KEYS]
    .sort((a, b) => badness(needs, b) - badness(needs, a))
    .slice(0, count);
  return ranked.map((key) => `${key} ${Math.round(needs[key])}`).join(', ');
}

/** One line per plan block, e.g. "9-17 work". Empty without a plan. */
export function planLines(plan: PlanState | undefined): string[] {
  return (plan?.blocks ?? []).map((b) => `${b.startHour}-${b.endHour} ${b.label}`);
}

export interface BrainInspector {
  update(state: SimState): void;
  /** The last LLM exchange; the worker posts it only when it changes. */
  setExchange(exchange: BrainExchange): void;
}

const PRE_STYLE = 'max-height:160px;overflow:auto;margin:4px 0 0;white-space:pre-wrap;';

export function createBrainInspector(host: HTMLElement): BrainInspector {
  const root = document.createElement('div');
  root.id = 'brain';

  const head = document.createElement('div');
  head.style.whiteSpace = 'pre';
  root.appendChild(head);

  const promptDetails = document.createElement('details');
  const promptSummary = document.createElement('summary');
  promptSummary.textContent = 'last prompt';
  const promptPre = document.createElement('pre');
  promptPre.style.cssText = PRE_STYLE;
  promptDetails.append(promptSummary, promptPre);

  const responseDetails = document.createElement('details');
  const responseSummary = document.createElement('summary');
  responseSummary.textContent = 'last response';
  const responsePre = document.createElement('pre');
  responsePre.style.cssText = PRE_STYLE;
  responseDetails.append(responseSummary, responsePre);

  root.append(promptDetails, responseDetails);
  host.appendChild(root);

  let lastText = '';

  return {
    update(state): void {
      const lines: string[] = ['brain'];
      if (state.needs) lines.push(`drives: ${describeDrives(state.needs, 3)}`);
      const plan = state.plan;
      lines.push(
        plan
          ? `plan: ${plan.source}${plan.reason ? ` (${plan.reason})` : ''}`
          : 'plan: default routine',
      );
      lines.push(...planLines(plan));

      const mind = state.mind;
      if (mind !== undefined) appendMind(lines, mind);
      appendReflection(lines, state);

      const text = lines.join('\n');
      if (text !== lastText) {
        lastText = text;
        head.textContent = text;
      }
    },

    setExchange(exchange): void {
      if (promptPre.textContent !== exchange.prompt) promptPre.textContent = exchange.prompt;
      if (responsePre.textContent !== exchange.response) responsePre.textContent = exchange.response;
      promptSummary.textContent = `last prompt${exchange.trigger ? ` — ${exchange.trigger}` : ''}`;
      responseSummary.textContent = 'last response';
    },
  };
}

function appendReflection(lines: string[], state: SimState): void {
  const reflection = state.reflection;
  if (reflection === undefined) return;
  lines.push(
    `beliefs: ${reflection.source}` +
      (reflection.reason ? ` (${reflection.reason})` : '') +
      (reflection.beliefs.length > 0 ? ` — ${reflection.beliefs.join(' / ')}` : ''),
  );
}

function appendMind(lines: string[], mind: MindState): void {
  // The counters from the old mind panel (step 6.7), now one panel with the rest.
  lines.push(
    `mind: ${mind.calls} calls · ${mind.usedThisHour}/${mind.perGameHour} this h · ` +
      `${mind.cacheHits} cache · ${mind.budgetSkips} budget skips · ${mind.declines} declines`,
  );
  if (mind.lastTrigger) lines.push(`last trigger: ${mind.lastTrigger}`);
  // Declines and watchdog abandonments both mean the utility AI drove.
  const used = mind.declines + (mind.fallbacks ?? 0);
  lines.push(`fallback used ${used}${mind.lastFallback ? ` (${mind.lastFallback})` : ''}`);
}
