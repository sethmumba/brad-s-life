// Clock HUD: date/time display, speed controls and the app-password lock.
// Driven by SimState messages from the sim worker. No Three.js here — just DOM
// updates and worker messages.
//
// The HUD is cheap to touch (~4 Hz) so it never competes with the frame loop.
import { SPEEDS } from '../../sim/clock.ts';
import type { SimState } from '../../sim/state.ts';
import { getAppPassword, hasAppPassword, onAppPassword, openPasswordModal } from './app-password.ts';
import { hudButton, hudPanel } from './hud-root.ts';

const SPEED_LABELS: Record<number, string> = {
  0: 'Pause',
  1: '1×',
  2: '2×',
  5: '5×',
  20: '20×',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const ACTIVE_BG = 'rgba(255,215,107,0.28)';
const ACTIVE_BORDER = '#ffd76b';
const IDLE_BG = 'rgba(255,255,255,0.08)';
const IDLE_BORDER = 'rgba(255,255,255,0.3)';

export function createHud(
  worker: Worker,
  host: HTMLElement,
): {
  update(state: SimState): void;
  dispose(): void;
} {
  const panel = hudPanel();
  panel.id = 'hud';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.justifyContent = 'space-between';
  header.style.gap = '10px';

  const timeLine = document.createElement('span');
  timeLine.style.fontSize = '16px';
  timeLine.style.fontWeight = '600';
  header.appendChild(timeLine);

  const lock = hudButton('🔒');
  lock.title = 'App password';
  header.appendChild(lock);

  // Save & new game (step 7.6). A seeded new game is a fresh life id.
  const save = hudButton('💾');
  save.title = 'Save now';
  header.appendChild(save);
  const restart = hudButton('🔁');
  restart.title = 'New seeded game';
  header.appendChild(restart);
  panel.appendChild(header);

  const dateLine = document.createElement('div');
  dateLine.className = 'hud-muted';
  panel.appendChild(dateLine);

  // Wallet line: real money, not the 0..100 security bar (Step 4.5).
  const walletLine = document.createElement('div');
  panel.appendChild(walletLine);

  // Where Alex's car is (step F.4 rule 4): at home, at work, or driving.
  const carLine = document.createElement('div');
  carLine.className = 'hud-muted';
  panel.appendChild(carLine);

  // Busy places nearby, as bare numbers when Alex is too far to see them (9.1).
  const crowdLine = document.createElement('div');
  crowdLine.className = 'hud-muted';
  panel.appendChild(crowdLine);

  const bar = document.createElement('div');
  bar.style.marginTop = '8px';
  bar.style.display = 'flex';
  bar.style.gap = '6px';
  panel.appendChild(bar);

  const buttons = new Map<number, HTMLButtonElement>();
  for (const speed of SPEEDS) {
    const btn = hudButton(SPEED_LABELS[speed] ?? String(speed));
    btn.title = `Set speed ${SPEED_LABELS[speed]}`;
    btn.addEventListener('click', () => worker.postMessage({ speed }));
    bar.appendChild(btn);
    buttons.set(speed, btn);
  }

  host.appendChild(panel);

  function setLockState(unlocked: boolean): void {
    lock.textContent = unlocked ? '🔓' : '🔒';
    lock.title = unlocked ? 'Password set for this session' : 'Enter app password';
  }
  setLockState(hasAppPassword());
  onAppPassword((password) => setLockState(password.length > 0));

  lock.addEventListener('click', () => {
    // Already unlocked: keep the button as a status light, no re-prompt.
    if (getAppPassword()) return;
    void openPasswordModal('App password');
  });

  // The worker autosaves each game-hour; this asks for one right now.
  save.addEventListener('click', () => {
    worker.postMessage({ saveNow: true });
    save.textContent = '✓';
    setTimeout(() => (save.textContent = '💾'), 1200);
  });

  // A seeded new game: the worker derives a fresh life id from the seed.
  restart.addEventListener('click', () => {
    const seed = Math.floor(Math.random() * 0x7fffffff);
    worker.postMessage({ newGame: seed });
  });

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

    // "Car: at home", "Car: at work", "Car: driving" (step F.4 rule 4).
    const car = state.playerCar;
    carLine.textContent = car
      ? `Car: ${car.phase === 'driving' ? 'driving' : car.bayLabel ? `at ${car.bayLabel}` : 'parked'}`
      : '';

    // "in Main Street Supermarket: 7" reads as counts; the bodies are the rest.
    const busy = state.crowd?.counts.filter((c) => c.count > 0) ?? [];
    crowdLine.textContent = busy.length
      ? busy.map((c) => `${c.count} at ${c.name}`).join(' · ')
      : '';

    for (const [speed, btn] of buttons) {
      const active = speed === state.speed;
      btn.style.opacity = active ? '1' : '0.55';
      btn.style.borderColor = active ? ACTIVE_BORDER : IDLE_BORDER;
      btn.style.background = active ? ACTIVE_BG : IDLE_BG;
    }
  }

  function dispose(): void {
    panel.remove();
  }

  return { update, dispose };
}

export { SPEEDS };
