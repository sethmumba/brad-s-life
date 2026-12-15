// Small on-screen controls card. Collapsed to a "?" button by default; click it
// or press H to toggle.
import { hudButton, hudPanel } from './hud-root.ts';

const LINES = [
  'CLICK   inspect what you point at · empty ground walks there',
  'ESC     close the inspector card',
  'HOVER   point at a named person to see their name',
  'MINIMAP click the map to walk · cyan dot is Alex',
  'FOLLOW  drag orbit · scroll zoom · F free-fly · M map',
  'FLY     WASD move, Q/E down/up, Shift fast, drag look',
  'MAP     left-drag pan · right/Alt-drag orbit · scroll zoom to cursor',
  'MAP     double-click glide there · WASD/arrows pan · Q/E rotate',
  'MAP     F jump to Alex · Home reset to full map · M back to Alex',
  'G       toggle graph debug overlay',
  'C       toggle collider (solid world) overlay',
  'L       toggle lane graph overlay',
  'R       force roofs on / off',
  'N       mute / unmute ambient sound',
  'P       cycle graphics quality (Low / Medium / High)',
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
