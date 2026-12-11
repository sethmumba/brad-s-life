// Needs bars panel (instruction.md step 3.7). Reads the needs the sim posts in
// SimState and draws one bar per need. DOM only, drawn at ~5 Hz, and only
// touching a bar whose value changed.
//
// Every bar means the same thing: full is good. Stress is stored the other way
// round, so it is drawn inverted; when it is drawn full, things are fine.
import { NEED_KEYS } from '../../sim/needs.ts';
import type { NeedKey } from '../../sim/needs.ts';
import type { SimState } from '../../sim/state.ts';
import { hudButton, hudPanel } from './hud-root.ts';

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

// Stress is the one need where a high value is bad, so its bar inverts.
const INVERTED: ReadonlySet<NeedKey> = new Set(['stress']);

// Money is shown as cash and debt in the clock panel, not as a bar (a 0..100
// "financial security" bar reads as a need and is easy to misread).
const BARS = NEED_KEYS.filter((key) => key !== 'money');

const GREEN = '#5fbf6b';
const AMBER = '#e0b23c';
const RED = '#d9594c';

/** How good the need is, 0..100, so full always means good. */
export function goodness(key: NeedKey, value: number): number {
  return INVERTED.has(key) ? 100 - value : value;
}

export function barColour(good: number): string {
  if (good >= 60) return GREEN;
  if (good >= 30) return AMBER;
  return RED;
}

export function createNeedsPanel(host: HTMLElement): { update(state: SimState): void } {
  const panel = hudPanel();
  panel.id = 'needs';
  panel.style.width = '200px';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.justifyContent = 'space-between';
  header.style.marginBottom = '4px';

  const title = document.createElement('span');
  title.textContent = 'needs';
  title.className = 'hud-muted';

  const toggle = hudButton('–');
  toggle.title = 'Collapse or expand the needs panel';
  header.append(title, toggle);
  panel.appendChild(header);

  const rows = document.createElement('div');
  panel.appendChild(rows);

  // Build the rows once; updates only mutate the fill width and colour.
  const fills = new Map<NeedKey, HTMLDivElement>();
  const rowElements = new Map<NeedKey, HTMLDivElement>();
  const shown = new Map<NeedKey, number>();
  for (const key of BARS) {
    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.alignItems = 'center';
    row.style.gap = '6px';
    row.style.marginTop = key === BARS[0] ? '0' : '3px';

    const label = document.createElement('span');
    label.textContent = LABELS[key];
    label.style.width = '56px';
    label.style.opacity = '0.85';

    const track = document.createElement('div');
    track.style.flex = '1';
    track.style.height = '8px';
    track.style.background = 'rgba(255,255,255,0.12)';
    track.style.borderRadius = '4px';
    track.style.overflow = 'hidden';

    const fill = document.createElement('div');
    fill.style.height = '100%';
    fill.style.borderRadius = '4px';
    fill.style.width = '0%';
    track.appendChild(fill);

    row.append(label, track);
    rows.appendChild(row);
    fills.set(key, fill);
    rowElements.set(key, row);
  }

  let collapsed = false;
  function applyCollapsed(): void {
    rows.style.display = collapsed ? 'none' : 'block';
    toggle.textContent = collapsed ? '+' : '–';
  }
  toggle.addEventListener('click', () => {
    collapsed = !collapsed;
    applyCollapsed();
  });

  host.appendChild(panel);

  function update(state: SimState): void {
    const needs = state.needs;
    if (!needs) return;
    for (const key of BARS) {
      const value = Math.round(needs[key]);
      if (shown.get(key) === value) continue;
      shown.set(key, value);
      const good = Math.floor(goodness(key, value));
      const fill = fills.get(key);
      if (fill) {
        fill.style.width = `${good}%`;
        fill.style.background = barColour(good);
      }
      // Exact value when hovering, since the bar is only a rough shape.
      const row = rowElements.get(key);
      if (row) row.title = `${LABELS[key]}: ${value} / 100`;
    }
  }

  return { update };
}
