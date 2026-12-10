// Needs bars panel (instruction.md step 3.7). Reads the needs the sim posts in
// SimState and draws one bar per need. DOM only, drawn at ~4 Hz so it never
// competes with the frame loop.
import { NEED_KEYS } from '../../sim/needs.ts';
import type { NeedKey } from '../../sim/needs.ts';
import type { SimState } from '../../sim/state.ts';

const LABELS: Record<NeedKey, string> = {
  hunger: 'hunger',
  energy: 'energy',
  hygiene: 'hygiene',
  social: 'social',
  fun: 'fun',
  bladder: 'bladder',
  stress: 'stress',
  mood: 'mood',
  health: 'health',
  money: 'money',
};

// Stress is the one need where a high value is bad, so its bar colour inverts.
const INVERTED: ReadonlySet<NeedKey> = new Set(['stress']);

function barColour(key: NeedKey, value: number): string {
  const good = INVERTED.has(key) ? 100 - value : value;
  if (good >= 60) return '#66c46b';
  if (good >= 30) return '#e0b23c';
  return '#d9594c';
}

export function createNeedsPanel(): { update(state: SimState): void } {
  const panel = document.createElement('div');
  panel.id = 'needs';
  Object.assign(panel.style, {
    position: 'fixed',
    top: '96px',
    left: '8px',
    padding: '8px 10px',
    width: '190px',
    font: '11px/1.35 ui-monospace, Consolas, monospace',
    color: '#eaf4ff',
    background: 'rgba(10, 20, 30, 0.55)',
    borderRadius: '4px',
    pointerEvents: 'none',
    userSelect: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(panel);

  // Build the rows once; updates only mutate the fill width and colour.
  const fills = new Map<NeedKey, HTMLDivElement>();
  for (const key of NEED_KEYS) {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.gap = '6px';
    row.style.marginTop = key === NEED_KEYS[0] ? '0' : '3px';

    const label = document.createElement('span');
    label.textContent = LABELS[key];
    label.style.width = '52px';
    label.style.opacity = '0.85';

    const track = document.createElement('div');
    track.style.flex = '1';
    track.style.height = '7px';
    track.style.background = 'rgba(255,255,255,0.12)';
    track.style.borderRadius = '3px';
    track.style.overflow = 'hidden';

    const fill = document.createElement('div');
    fill.style.height = '100%';
    fill.style.borderRadius = '3px';
    fill.style.width = '0%';
    track.appendChild(fill);

    row.append(label, track);
    panel.appendChild(row);
    fills.set(key, fill);
  }

  let lastUpdate = -1;

  function update(state: SimState): void {
    const needs = state.needs;
    if (!needs) return;
    const now = performance.now();
    if (now - lastUpdate < 250) return;
    lastUpdate = now;
    for (const key of NEED_KEYS) {
      const fill = fills.get(key);
      if (!fill) continue;
      const value = needs[key];
      fill.style.width = `${Math.round(value)}%`;
      fill.style.background = barColour(key, value);
    }
  }

  return { update };
}
