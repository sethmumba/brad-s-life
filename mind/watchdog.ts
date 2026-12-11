// Fallback guarantee (instruction.md step 6.8): a mind call that hangs must never
// hold the sim hostage. The LLM client already aborts on its own timeout; this is
// the outer guard for a call that settles for no reason at all (a stuck queue, a
// fetch that neither resolves nor aborts). When it fires, the caller stops waiting
// and the utility AI keeps the character living.
//
// Pure: a promise, a timer and a verdict. No Three.js, no DOM, no cancellation
// (a promise cannot be cancelled — the late answer is simply dropped).

export type WatchdogOutcome<T> =
  | { ok: true; value: T }
  | { ok: false; timedOut: boolean; error?: unknown };

/**
 * Resolve with the work's value, or with `timedOut: true` after `timeoutMs`.
 * A rejection is reported too, so the caller has one shape to switch on. A late
 * result after the deadline is ignored, and its rejection is swallowed.
 */
export function withWatchdog<T>(work: Promise<T>, timeoutMs: number): Promise<WatchdogOutcome<T>> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`watchdog timeout must be positive, got ${timeoutMs}`);
  }
  return new Promise<WatchdogOutcome<T>>((resolve) => {
    let settled = false;
    const finish = (outcome: WatchdogOutcome<T>): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    const timer = setTimeout(() => finish({ ok: false, timedOut: true }), timeoutMs);
    work.then(
      (value) => finish({ ok: true, value }),
      (error: unknown) => finish({ ok: false, timedOut: false, error }),
    );
  });
}
