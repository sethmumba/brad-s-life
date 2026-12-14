// Click-to-inspect card (instruction.md step 11.4): one small panel that names
// whatever was clicked — a person, a car, an animal, Alex, or a building — with
// the facts the sim already posts. Visuals are skins over sim data: this only
// reads SimState and the world index, and never invents state. No Three.js.
import type { SimState } from '../../sim/state.ts';
import { ACTION_LABELS } from './action-labels.ts';
import { hudButton, hudPanel } from './hud-root.ts';
import type { WorldIndex } from './world-index.ts';

export type InspectTarget =
  | { kind: 'alex' }
  | { kind: 'npc'; id: string }
  | { kind: 'car'; id: number }
  | { kind: 'playerCar' }
  | { kind: 'animal'; id: number }
  | { kind: 'dog' }
  | { kind: 'building'; id: string };

export interface Inspector {
  show(target: InspectTarget): void;
  /** Empty the card (Esc, or after Alex walks away). */
  clear(): void;
  /** Re-read the latest SimState so an open card tracks. */
  update(state: SimState): void;
  /** What is being shown, for checks and the hint card. */
  current(): InspectTarget | null;
}

const MAX_TITLE = 28;

/**
 * The card's text for one target and state, or null when the thing is gone
 * (despawned, walked away). Pure, so it is testable without a DOM.
 */
export function inspectText(
  target: InspectTarget,
  state: SimState,
  index: WorldIndex,
  npcInfo: (id: string) => { name: string; job: string } | undefined,
): { heading: string; lines: string[] } | null {
  const lines: string[] = [];
  let heading = '';
  switch (target.kind) {
    case 'alex': {
      heading = 'Alex Morgan';
      const action = state.action;
      lines.push(action ? `Alex · ${ACTION_LABELS[action.kind]}` : 'IDLE');
      if (state.cash !== undefined) lines.push(`cash ¤${Math.round(state.cash)}`);
      break;
    }
    case 'npc': {
      const npc = state.npcs?.find((n) => n.id === target.id);
      if (!npc) return null;
      const info = npcInfo(target.id);
      heading = info?.name ?? npc.name;
      if (info?.job) lines.push(info.job);
      lines.push(npc.moving ? 'WALKING' : npc.action ? ACTION_LABELS[npc.action] : 'IDLE');
      break;
    }
    case 'car': {
      const car = state.cars?.find((c) => c.id === target.id);
      if (!car) return null;
      heading = 'CAR';
      lines.push(`${car.speed.toFixed(1)} m/s`);
      lines.push(`${car.from} → ${car.to}`);
      break;
    }
    case 'playerCar':
      heading = "ALEX'S CAR";
      lines.push(state.playerCar?.phase ?? 'gone');
      break;
    case 'animal': {
      const animal = state.animals?.find((a) => a.id === target.id);
      if (!animal) return null;
      heading = animal.species.toUpperCase();
      lines.push(animal.activity);
      break;
    }
    case 'dog':
      heading = 'Biscuit';
      lines.push(state.dog?.mood ?? 'unknown');
      break;
    case 'building': {
      const building = index.buildings.find((b) => b.id === target.id);
      if (!building) return null;
      heading = building.name;
      lines.push(building.kind);
      if (building.detail) lines.push(building.detail);
      break;
    }
  }
  return { heading, lines };
}

export function createInspector(
  host: HTMLElement,
  index: WorldIndex,
  npcInfo: (id: string) => { name: string; job: string } | undefined,
): Inspector {
  const panel = hudPanel();
  panel.id = 'inspector';
  panel.style.minWidth = '180px';
  panel.style.maxWidth = '260px';
  panel.style.display = 'none';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.justifyContent = 'space-between';
  header.style.gap = '8px';
  const title = document.createElement('span');
  title.style.fontWeight = '600';
  const close = hudButton('×');
  close.title = 'Close (Esc)';
  header.append(title, close);
  panel.appendChild(header);

  const body = document.createElement('div');
  body.className = 'hud-muted';
  body.style.marginTop = '4px';
  body.style.whiteSpace = 'pre-line';
  panel.appendChild(body);

  host.appendChild(panel);

  let current: InspectTarget | null = null;

  function clear(): void {
    current = null;
    panel.style.display = 'none';
  }
  close.addEventListener('click', clear);
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !current) return;
    clear();
  });

  function show(target: InspectTarget): void {
    current = target;
    panel.style.display = 'block';
  }

  function update(state: SimState): void {
    const target = current;
    if (!target) return;
    const text = inspectText(target, state, index, npcInfo);
    if (!text) {
      clear();
      return;
    }
    title.textContent =
      text.heading.length > MAX_TITLE ? `${text.heading.slice(0, MAX_TITLE - 1)}…` : text.heading;
    body.textContent = text.lines.join('\n');
  }

  return { show, clear, update, current: () => current };
}
