// Small on-screen controls card. H toggles it so the view can be clean.
const LINES = [
  'CLICK   queue a walk to the nearest path node',
  'FOLLOW  drag orbit · scroll zoom',
  'F       free-fly: WASD move, Q/E down/up, Shift fast, drag look',
  'M       top-down: drag pan · scroll zoom',
  'G       toggle graph debug overlay',
  'L       toggle lane graph overlay',
  'H       hide this hint',
];

export function createHint(): void {
  const panel = document.createElement('div');
  panel.id = 'hint';
  Object.assign(panel.style, {
    position: 'fixed',
    left: '8px',
    bottom: '8px',
    padding: '6px 10px',
    font: '11px/1.5 ui-monospace, Consolas, monospace',
    color: '#dfefff',
    background: 'rgba(10, 20, 30, 0.55)',
    borderRadius: '4px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
  } satisfies Partial<CSSStyleDeclaration>);
  panel.textContent = LINES.join('\n');
  document.body.appendChild(panel);

  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'h') return;
    panel.style.display = panel.style.display === 'none' ? '' : 'none';
  });
}
