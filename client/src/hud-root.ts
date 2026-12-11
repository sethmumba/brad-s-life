// One place for the HUD's four corner containers and the styles they share.
// Panels never position themselves: a panel dropped into a corner stacks with
// its neighbours, so no two can overlap at any window size.
export type HudCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

const STYLE_ID = 'hud-style';

// Dark, readable, no blur: blur is a full-screen compositing cost every frame.
const CSS = `
.hud-corner {
  position: fixed;
  z-index: 10;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
  max-width: 44vw;
}
.hud-top-left { top: 8px; left: 8px; align-items: flex-start; }
.hud-top-right { top: 8px; right: 8px; align-items: flex-end; }
.hud-bottom-left { bottom: 8px; left: 8px; align-items: flex-start; }
.hud-bottom-right { bottom: 8px; right: 8px; align-items: flex-end; }
.hud-panel {
  pointer-events: auto;
  background: rgba(10, 20, 30, 0.72);
  border-radius: 8px;
  padding: 8px 10px;
  font: 12px/1.45 ui-monospace, Consolas, monospace;
  color: #eaf4ff;
  user-select: none;
}
.hud-button {
  font: inherit;
  color: inherit;
  cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.08);
  padding: 2px 8px;
}
.hud-button:hover { background: rgba(255, 255, 255, 0.16); }
.hud-muted { color: #9fb2c4; }
.hud-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
  pointer-events: auto;
  font: 13px/1.5 ui-monospace, Consolas, monospace;
}
.hud-modal {
  display: flex;
  flex-direction: column;
  gap: 10px;
  background: #16222e;
  color: #eaf4ff;
  border-radius: 8px;
  padding: 14px 16px;
  min-width: 260px;
}
.hud-modal input {
  font: inherit;
  color: inherit;
  background: #0d1720;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  padding: 6px 8px;
}
.hud-modal-actions { display: flex; gap: 8px; justify-content: flex-end; }
`;

export function createHudRoot(): Record<HudCorner, HTMLDivElement> {
  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const corners = {} as Record<HudCorner, HTMLDivElement>;
  for (const corner of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const) {
    const element = document.createElement('div');
    element.className = `hud-corner hud-${corner}`;
    document.body.appendChild(element);
    corners[corner] = element;
  }
  return corners;
}

/** A styled panel element. Corners stack panels with a gap, so no positioning. */
export function hudPanel(extra = ''): HTMLDivElement {
  const element = document.createElement('div');
  element.className = extra ? `hud-panel ${extra}` : 'hud-panel';
  return element;
}

/** A small button in the shared HUD style. */
export function hudButton(label: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hud-button';
  button.textContent = label;
  return button;
}
