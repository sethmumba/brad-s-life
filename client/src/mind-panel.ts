// Mind panel (instruction.md step 6.7): the trigger-mind counters, so the call
// budget is visible. DOM only; no Three.js. Lives in the collapsible debug
// panel and only writes when the numbers changed.
import type { MindState } from '../../sim/state.ts';

export function createMindPanel(host: HTMLElement): { update(state: { mind?: MindState }): void } {
  const panel = document.createElement('div');
  panel.id = 'mind';
  panel.style.whiteSpace = 'pre';
  panel.textContent = 'mind: off';
  host.appendChild(panel);

  let last = '';
  return {
    update(state): void {
      const mind = state.mind;
      // "Fallback used" is every decide the mind could not answer for: a bad
      // reply or failure (declines) or a watchdog abandonment (fallbacks). Both
      // mean the utility AI drove the character (step 6.8).
      const used = (mind?.declines ?? 0) + (mind?.fallbacks ?? 0);
      const text = mind
        ? `mind: ${mind.calls} calls · ${mind.cacheHits} cache · ${mind.usedThisHour}/${mind.perGameHour} this h\n` +
          `budget skips ${mind.budgetSkips} · declines ${mind.declines} · fallback used ${used}` +
          `${mind.lastFallback ? ` (${mind.lastFallback})` : ''}`
        : 'mind: off';
      if (text !== last) {
        last = text;
        panel.textContent = text;
      }
    },
  };
}
