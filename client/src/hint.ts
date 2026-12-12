// Small on-screen controls card. Collapsed to a "?" button by default; click it
// or press H to toggle.
import { hudButton, hudPanel } from './hud-root.ts';

const LINES = [
  'CLICK   queue a walk to the nearest path node',
  'HOVER   point at a named person to see their name',
  'FOLLOW  drag orbit · scroll zoom',
  'F       free-fly: WASD move, Q/E down/up, Shift fast, drag look',
  'M       top-down: drag pan · scroll zoom',
  'G       toggle graph debug overlay',
  'L       toggle lane graph overlay',
  'H       toggle this help',
  'F3      toggle the debug panel',
];

export function createHint(host: HTMLElement): void {
  const card = hudPanel();
  card.id = 'hint';
  card.style.whiteSpace = 'pre';
  card.style.display = 'none';
  card.textContent = LINES.join('\n');
  host.appendChild(card);

  const button = hudButton('?');
  button.title = 'Controls (H)';
  host.appendChild(button);

  function toggle(): void {
    card.style.display = card.style.display === 'none' ? 'block' : 'none';
  }
  button.addEventListener('click', toggle);
  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'h') return;
    toggle();
  });
}
