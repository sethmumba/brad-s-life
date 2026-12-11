// FPS / draw-call / triangle counter (CLAUDE.md §5). Always visible as one
// compact line; click it or press F3 to expand the debug panel. Updates at
// ~5 Hz and only writes the DOM when a value changed, so it never allocates in
// the frame loop and never competes with rendering.
import type { WebGLRenderer } from 'three';
import { hudPanel } from './hud-root.ts';

const UPDATE_EVERY_MS = 200;

export interface StatsOverlay {
  setMode(mode: string): void;
  update(nowMs: number): void;
  /** Panels appended here live inside the collapsible debug panel. */
  readonly debug: HTMLDivElement;
}

export function createStatsOverlay(renderer: WebGLRenderer, host: HTMLElement): StatsOverlay {
  const panel = hudPanel();
  panel.id = 'stats';

  // The compact line is the toggle itself: one clickable row, no extra chrome.
  const line = document.createElement('button');
  line.type = 'button';
  line.className = 'hud-button';
  line.style.background = 'transparent';
  line.style.border = 'none';
  line.style.padding = '0';
  line.style.whiteSpace = 'nowrap';
  panel.appendChild(line);

  const debug = document.createElement('div');
  debug.style.display = 'none';
  debug.style.flexDirection = 'column';
  debug.style.gap = '6px';
  debug.style.marginTop = '6px';
  panel.appendChild(debug);

  host.appendChild(panel);

  let expanded = false;
  function setExpanded(next: boolean): void {
    expanded = next;
    debug.style.display = next ? 'flex' : 'none';
    line.title = next ? 'Hide debug panel (F3)' : 'Debug panel (F3)';
  }
  setExpanded(false);
  line.addEventListener('click', () => setExpanded(!expanded));
  window.addEventListener('keydown', (event) => {
    if (event.key !== 'F3') return;
    event.preventDefault();
    setExpanded(!expanded);
  });

  let frames = 0;
  let lastUpdate = -1;
  let mode = 'follow';
  let lastLine = '';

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
    const text =
      `${Math.round((frames * 1000) / elapsed)} fps · ${info.calls} calls · ` +
      `${info.triangles.toLocaleString('en-US')} tris · ${mode}`;
    if (text !== lastLine) {
      lastLine = text;
      line.textContent = text;
    }

    frames = 0;
    lastUpdate = nowMs;
  };

  return {
    setMode(next) {
      mode = next;
    },
    update,
    debug,
  };
}
