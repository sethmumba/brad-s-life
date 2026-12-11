// Cost log panel (instruction.md step 6.3): calls per game-hour and average
// latency from /api/cost-log, plus a "store offline" flag. DOM only; no
// Three.js. The app password is typed once and held for the session only.

import type { CostLogRow } from '../../server/store.ts';
import { requestAppPassword } from './app-password.ts';

const PANEL_ID = 'cost-log';
const REFRESH_MS = 5000;

interface CostLogPayload {
  rows: CostLogRow[];
  storeOffline: boolean;
}

/** Summary the panel shows: counts, average latency, failures, quota. */
export interface CostLogSummary {
  calls: number;
  perGameHour: number;
  avgLatencyMs: number;
  failures: number;
  tokensIn: number;
  tokensOut: number;
  quotaRemaining: number | null;
}

/** Pure so it is unit-tested without a DOM. */
export function summariseCostLog(
  rows: readonly CostLogRow[],
  gameHours: number,
): CostLogSummary {
  let latency = 0;
  let failures = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  let quota: number | null = null;
  for (const row of rows) {
    latency += row.latencyMs;
    if (!row.ok) failures += 1;
    tokensIn += row.tokensIn;
    tokensOut += row.tokensOut;
    if (row.quotaRemaining !== null) quota = row.quotaRemaining;
  }
  return {
    calls: rows.length,
    perGameHour: gameHours > 0 ? rows.length / gameHours : 0,
    avgLatencyMs: rows.length > 0 ? Math.round(latency / rows.length) : 0,
    failures,
    tokensIn,
    tokensOut,
    quotaRemaining: quota,
  };
}

export interface CostLogPanel {
  readonly element: HTMLDivElement;
  /** Set the password once per session; no storage. */
  setPassword(password: string): void;
  /** Refetch now (called after a call, or on a timer by the host). */
  refresh(): Promise<void>;
  /** Game-hours elapsed since the life began, for calls-per-hour. */
  setGameHours(hours: number): void;
  dispose(): void;
}

export function createCostLogPanel(): CostLogPanel {
  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  Object.assign(panel.style, {
    position: 'fixed',
    right: '8px',
    bottom: '170px',
    padding: '8px 10px',
    font: '11px/1.5 ui-monospace, Consolas, monospace',
    color: '#eaf4ff',
    background: 'rgba(10, 20, 30, 0.6)',
    borderRadius: '6px',
    minWidth: '190px',
    pointerEvents: 'auto',
    cursor: 'pointer',
    whiteSpace: 'pre',
  } satisfies Partial<CSSStyleDeclaration>);
  panel.title = 'Click to enter the app password';
  document.body.appendChild(panel);

  let password = '';
  let gameHours = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  panel.addEventListener('click', () => {
    const entered = requestAppPassword();
    if (entered) {
      password = entered;
      void refresh();
      if (!timer) timer = setInterval(() => void refresh(), REFRESH_MS);
    }
  });

  function render(text: string): void {
    panel.textContent = text;
  }
  render('cost log: click to enter app password');

  async function refresh(): Promise<void> {
    if (!password) {
      render('cost log: enter app password to view');
      return;
    }
    try {
      const response = await fetch(`/api/cost-log?limit=200`, {
        headers: { 'x-app-password': password },
      });
      const payload = (await response.json()) as CostLogPayload;
      if (payload.storeOffline) {
        render('cost log: store offline (queued)');
        return;
      }
      const s = summariseCostLog(payload.rows, gameHours);
      render(
        [
          `calls ${s.calls}  ${s.perGameHour.toFixed(1)}/game-h`,
          `latency avg ${s.avgLatencyMs} ms  fail ${s.failures}`,
          `tokens ${s.tokensIn} in / ${s.tokensOut} out`,
          `quota ${s.quotaRemaining ?? '—'}`,
        ].join('\n'),
      );
    } catch {
      render('cost log: store offline (queued)');
    }
  }

  return {
    element: panel,
    setPassword(value: string) {
      password = value;
      void refresh();
      if (!timer) timer = setInterval(() => void refresh(), REFRESH_MS);
    },
    setGameHours(hours: number) {
      gameHours = hours;
    },
    refresh,
    dispose() {
      if (timer) clearInterval(timer);
      panel.remove();
    },
  };
}
