// Life log (instruction.md step 3.7): a scrolling feed of what the character
// did, e.g. "08:12 — Alex is hungry and eats". Reads the action history the sim
// posts in SimState and appends only the entries it has not seen yet.
import type { ActionRecord } from '../../sim/agent.ts';
import type { SimState } from '../../sim/state.ts';

const NAME = 'Alex';
const MAX_LINES = 100;

// "bed_home" → "bed"; a clicked graph node id like "80,-5" has no letters and
// reads badly, so it is dropped.
function targetName(targetId: string | undefined): string {
  if (!targetId) return '';
  const first = targetId.split('_')[0] ?? '';
  return /^[a-z]/i.test(first) ? first : '';
}

/** One line of the log, from a single action record. Pure, so it is testable. */
export function describeRecord(record: ActionRecord): string {
  const where = targetName(record.targetId);
  switch (record.kind) {
    case 'go_to':
      return where ? `goes to the ${where}` : 'goes for a walk';
    case 'drive_to':
      return where ? `drives to the ${where}` : 'goes for a drive';
    case 'eat':
      return 'is hungry and eats';
    case 'sleep':
      return 'is tired and sleeps';
    case 'shower':
      return 'takes a shower';
    case 'use_toilet':
      return 'uses the toilet';
    case 'relax':
      return 'relaxes';
    case 'work':
      return 'works';
    case 'buy':
      return 'buys groceries';
    case 'talk_to':
      return 'talks to someone';
    case 'wait':
      return 'waits';
  }
}

export function createLifeLog(): { update(state: SimState): void } {
  const panel = document.createElement('div');
  panel.id = 'lifelog';
  Object.assign(panel.style, {
    position: 'fixed',
    right: '8px',
    bottom: '8px',
    width: '300px',
    maxHeight: '190px',
    overflowY: 'auto',
    padding: '8px 10px',
    font: '11px/1.45 ui-monospace, Consolas, monospace',
    color: '#dfefff',
    background: 'rgba(10, 20, 30, 0.55)',
    borderRadius: '4px',
    pointerEvents: 'none',
    userSelect: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(panel);

  let seen = 0;

  function update(state: SimState): void {
    const history = state.history;
    if (!history || history.length <= seen) return;
    for (let i = seen; i < history.length; i += 1) {
      const record = history[i];
      if (!record) continue;
      const line = document.createElement('div');
      line.textContent = `${record.at} — ${NAME} ${describeRecord(record)}`;
      panel.appendChild(line);
    }
    seen = history.length;
    // Trim the oldest lines so the DOM cannot grow without bound.
    while (panel.childElementCount > MAX_LINES) panel.firstElementChild?.remove();
    panel.scrollTop = panel.scrollHeight;
  }

  return { update };
}
