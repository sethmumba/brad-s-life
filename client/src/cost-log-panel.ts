// Cost log (instruction.md step 6.3): calls per game-hour and average latency
// from /api/cost-log, plus a "store offline" flag. DOM only; no Three.js. It is
// a section of the debug panel, not its own floating box, and the app password
// is typed into the modal once per session and held in memory only.

import type { CostLogRow } from '../../server/store.ts';
import { getAppPassword } from './app-password.ts';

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
  /** Refetch now (called after a call, or on a timer by the host). */
  refresh(): Promise<void>;
  /** Game-hours elapsed since the life began, for calls-per-hour. */
  setGameHours(hours: number): void;
  dispose(): void;
}

export function createCostLogPanel(host: HTMLElement): CostLogPanel {
  const panel = document.createElement('div');
  panel.id = 'cost-log';
  panel.style.whiteSpace = 'pre';
  panel.textContent = 'cost log: locked';
  host.appendChild(panel);

  let gameHours = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  function render(text: string): void {
    panel.textContent = text;
  }

  async function refresh(): Promise<void> {
    // Read the password at call time: it is entered through the top-right lock
    // button, which may be pressed after this panel was created.
    const password = getAppPassword();
    if (!password) {
      render('cost log: locked (use 🔒)');
      return;
    }
    try {
      const response = await fetch(`/api/cost-log?limit=200`, {
        headers: { 'x-app-password': password },
      });
      if (response.status === 401) {
        render('cost log: wrong password');
        return;
      }
      const payload = (await response.json()) as CostLogPayload;
      if (payload.storeOffline) {
        render('cost log: store offline (queued)');
        return;
      }
      const s = summariseCostLog(payload.rows, gameHours);
      render(
        [
          `cost log: ${s.calls} calls · ${s.perGameHour.toFixed(1)}/game-h`,
          `latency avg ${s.avgLatencyMs} ms · fail ${s.failures}`,
          `tokens ${s.tokensIn} in / ${s.tokensOut} out`,
          `quota ${s.quotaRemaining ?? '—'}`,
        ].join('\n'),
      );
    } catch {
      render('cost log: store offline (queued)');
    }
  }

  function ensureTimer(): void {
    if (!timer) timer = setInterval(() => void refresh(), REFRESH_MS);
  }
  ensureTimer();

  return {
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
