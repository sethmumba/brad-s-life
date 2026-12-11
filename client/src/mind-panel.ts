// Mind panel (instruction.md step 6.7): the trigger-mind counters, so the call
// budget is visible. DOM only; no Three.js. Touched at ~4 Hz like the others.
import type { MindState } from '../../sim/state.ts';

export function createMindPanel(): { update(state: { mind?: MindState }): void } {
  const panel = document.createElement('div');
  panel.id = 'mind';
  Object.assign(panel.style, {
    position: 'fixed',
    top: '8px',
    left: '8px',
    marginTop: '86px',
    padding: '6px 10px',
    font: '11px/1.5 ui-monospace, Consolas, monospace',
    color: '#dfefff',
    background: 'rgba(10, 20, 30, 0.55)',
    borderRadius: '4px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
  } satisfies Partial<CSSStyleDeclaration>);
  panel.textContent = 'mind: off';
  document.body.appendChild(panel);

  let last = '';
  return {
    update(state): void {
      const mind = state.mind;
      const text = mind
        ? `mind: calls ${mind.calls} · ${mind.usedThisHour}/${mind.perGameHour} this hour\n` +
          `cache ${mind.cacheHits} · budget skips ${mind.budgetSkips} · declines ${mind.declines}`
        : 'mind: off';
      if (text !== last) {
        last = text;
        panel.textContent = text;
      }
    },
  };
}
