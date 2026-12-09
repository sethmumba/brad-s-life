// FPS / draw-call / triangle counter. Always on (CLAUDE.md §5). Updates 4×/s so
// the DOM is not touched every frame and the texts are readable, not a blur.
import type { WebGLRenderer } from 'three';

const UPDATE_EVERY_MS = 250;

export function createStatsOverlay(renderer: WebGLRenderer): {
  setMode(mode: string): void;
  update(nowMs: number): void;
} {
  const panel = document.createElement('div');
  panel.id = 'stats';
  Object.assign(panel.style, {
    position: 'fixed',
    top: '8px',
    left: '8px',
    padding: '6px 10px',
    font: '12px/1.45 ui-monospace, Consolas, monospace',
    color: '#eaf4ff',
    background: 'rgba(10, 20, 30, 0.55)',
    borderRadius: '4px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(panel);

  let frames = 0;
  let lastUpdate = -1;
  let mode = 'follow';

  const update = (nowMs: number): void => {
    // First frame only sets the baseline; otherwise fps would start near zero.
    if (lastUpdate < 0) {
      lastUpdate = nowMs;
      return;
    }
    frames += 1;
    const elapsed = nowMs - lastUpdate;
    if (elapsed < UPDATE_EVERY_MS) return;

    const info = renderer.info.render;
    panel.textContent = [
      `fps    ${Math.round((frames * 1000) / elapsed)}`,
      `calls  ${info.calls}`,
      `tris   ${info.triangles.toLocaleString('en-US')}`,
      `camera ${mode}`,
    ].join('\n');

    frames = 0;
    lastUpdate = nowMs;
  };

  return {
    setMode(next) {
      mode = next;
    },
    update,
  };
}
