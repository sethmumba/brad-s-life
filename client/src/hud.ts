// Clock HUD: date/time display and speed controls. Driven by SimState messages
// from the sim worker. No Three.js here — just DOM updates and worker messages.
//
// The HUD is cheap to touch (~4 Hz) so it never competes with the frame loop.
import { SPEEDS } from '../../sim/clock.ts';
import type { SimState } from '../../sim/state.ts';

const SPEED_LABELS: Record<number, string> = {
  0: 'Pause',
  1: '1×',
  2: '2×',
  5: '5×',
  20: '20×',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function createHud(worker: Worker): {
  update(state: SimState): void;
  dispose(): void;
} {
  const panel = document.createElement('div');
  panel.id = 'hud';
  Object.assign(panel.style, {
    position: 'fixed',
    top: '8px',
    right: '8px',
    padding: '10px 14px',
    font: '13px/1.5 ui-monospace, Consolas, monospace',
    color: '#eaf4ff',
    background: 'rgba(10, 20, 30, 0.6)',
    borderRadius: '6px',
    pointerEvents: 'auto',
    userSelect: 'none',
  } satisfies Partial<CSSStyleDeclaration>);

  const timeLine = document.createElement('div');
  timeLine.style.fontSize = '16px';
  timeLine.style.fontWeight = '600';
  panel.appendChild(timeLine);

  const dateLine = document.createElement('div');
  dateLine.style.opacity = '0.85';
  panel.appendChild(dateLine);

  // Wallet line: real money, not the 0..100 security bar (Step 4.5).
  const walletLine = document.createElement('div');
  walletLine.style.opacity = '0.85';
  panel.appendChild(walletLine);

  const bar = document.createElement('div');
  bar.style.marginTop = '8px';
  bar.style.display = 'flex';
  bar.style.gap = '6px';
  panel.appendChild(bar);

  const buttons = new Map<number, HTMLButtonElement>();
  for (const speed of SPEEDS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    const label = SPEED_LABELS[speed] ?? String(speed);
    btn.textContent = label;
    btn.title = `Set speed ${SPEED_LABELS[speed]}`;
    btn.style.padding = '4px 10px';
    btn.style.font = 'inherit';
    btn.style.cursor = 'pointer';
    btn.style.borderRadius = '4px';
    btn.style.border = '1px solid rgba(255,255,255,0.35)';
    btn.style.background = 'rgba(255,255,255,0.08)';
    btn.style.color = '#eaf4ff';
    btn.addEventListener('click', () => worker.postMessage({ speed }));
    bar.appendChild(btn);
    buttons.set(speed, btn);
  }

  document.body.appendChild(panel);

  let lastUpdate = -1;
  let lastSpeed = -1;

  function update(state: SimState): void {
    // A speed change must repaint at once: the post that carries it is the only
    // one sent while paused, so throttling it would leave the active button
    // wrong. The clock only changes speed on a click, so this is rare.
    const speedChanged = state.speed !== lastSpeed;
    const now = performance.now();
    if (!speedChanged && now - lastUpdate < 250) return;
    lastUpdate = now;
    lastSpeed = state.speed;

    timeLine.textContent = `${state.hour.toString().padStart(2, '0')}:${state.minute
      .toString()
      .padStart(2, '0')}:${state.second.toString().padStart(2, '0')}`;

    const dayOfYear = Math.floor(state.totalSeconds / 86400) + 1;
    dateLine.textContent = `${WEEKDAYS[state.weekday]} · day ${dayOfYear} · ${state.season}`;

    walletLine.textContent =
      state.cash === undefined
        ? ''
        : `¤${Math.round(state.cash)} cash${state.debt ? ` · ¤${Math.round(state.debt)} debt` : ''}`;

    for (const [speed, btn] of buttons) {
      const active = speed === state.speed;
      btn.style.opacity = active ? '1' : '0.55';
      btn.style.borderColor = active ? '#ffd76b' : 'rgba(255,255,255,0.35)';
      btn.style.background = active ? 'rgba(255,215,107,0.25)' : 'rgba(255,255,255,0.08)';
    }
  }

  function dispose(): void {
    panel.remove();
  }

  return { update, dispose };
}

export { SPEEDS };
