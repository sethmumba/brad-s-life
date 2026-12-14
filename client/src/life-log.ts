// Life log (instruction.md step 3.7): a scrolling feed of what the character
// did, e.g. "08:12 — Alex is hungry and eats". Reads the action history the sim
// posts in SimState and appends only the entries it has not seen yet. Keeps the
// last 8 lines so the panel stays a glance, not a wall.
import type { ActionRecord } from '../../sim/agent.ts';
import { describeDialogue } from './dialogue-bubble.ts';
import type {
  DialogueState,
  EncounterState,
  EventState,
  SimState,
} from '../../sim/state.ts';
import { hudPanel } from './hud-root.ts';

const NAME = 'Alex';
const MAX_LINES = 8;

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
    case 'fly':
      return 'takes a flight';
    case 'heal':
      return 'sees the doctor';
    case 'exercise':
      return 'works out at the gym';
    case 'study':
      return 'studies';
    case 'pay_bills':
      return 'pays the bills';
    case 'hike':
      return where === 'lookout' ? 'hikes up to the lookout' : 'goes hiking';
    case 'talk_to':
      return 'talks to someone';
    case 'wait':
      return 'waits';
  }
}

/** One line of the log for a run-in with a named person (step 8.4). */
export function describeEncounter(encounter: EncounterState): string {
  const where = encounter.place ? ` at the ${encounter.place}` : '';
  return `bumps into ${encounter.name}${where}`;
}

/** One line of the log for a random life event (step 10.6). */
export function describeEvent(event: EventState): string {
  return event.text;
}

export function createLifeLog(host: HTMLElement): { update(state: SimState): void } {
  const panel = hudPanel();
  panel.id = 'lifelog';
  panel.style.width = '300px';
  panel.style.maxHeight = '180px';
  panel.style.overflowY = 'auto';

  const title = document.createElement('div');
  title.textContent = 'life log';
  title.className = 'hud-muted';
  title.style.marginBottom = '4px';
  panel.appendChild(title);
  host.appendChild(panel);

  let seen = 0;
  let seenEncounter = 0;
  let seenDialogue = 0;
  let seenEvent = 0;

  function update(state: SimState): void {
    const history = state.history;
    const encounters = state.encounters;

    if (history) {
      // The sim's action log is trimmed as the game runs (step 13.1), so the
      // panel counts in absolute terms: `historyBase` is the absolute index of
      // the oldest record still in the log. Without it, a trimmed log would
      // make the panel reprint old lines every tick.
      const base = state.historyBase ?? 0;
      if (base + history.length < seen) seen = base; // the game was replaced
      // A panel that fell behind the window (it should never happen — it
      // updates every tick) starts again at the oldest record the log holds,
      // rather than reprinting a week of old lines.
      const from = Math.min(history.length, Math.max(seen, base) - base);
      for (let i = from; i < history.length; i += 1) {
        const record = history[i];
        if (record)
          panel.appendChild(lineFor(record.at, `${NAME} ${describeRecord(record)}`));
      }
      seen = base + history.length;
    }
    if (encounters) {
      for (const encounter of encounters) {
        if (encounter.seq <= seenEncounter) continue;
        seenEncounter = encounter.seq;
        panel.appendChild(
          lineFor(encounter.at, `${NAME} ${describeEncounter(encounter)}`),
        );
      }
    }
    // The conversation itself (step 8.5) rides the same feed as an extra line.
    const dialogue: DialogueState | undefined = state.dialogue;
    if (dialogue && dialogue.seq !== seenDialogue) {
      seenDialogue = dialogue.seq;
      panel.appendChild(lineFor(dialogue.at, `${NAME} ${describeDialogue(dialogue)}`));
    }
    // A random life event (step 10.6) is a line of its own, not an action.
    const event: EventState | undefined = state.event;
    if (event && event.seq !== seenEvent) {
      seenEvent = event.seq;
      panel.appendChild(lineFor(event.at, `${NAME}: ${describeEvent(event)}`));
    }
    // Keep only the newest MAX_LINES; the title is the first child.
    while (panel.childElementCount > MAX_LINES + 1) {
      panel.children[1]?.remove();
    }
    panel.scrollTop = panel.scrollHeight;
  }

  function lineFor(at: string, textContent: string): HTMLDivElement {
    const line = document.createElement('div');
    line.className = 'lifelog-line';
    line.style.display = 'flex';
    line.style.gap = '6px';
    const time = document.createElement('span');
    time.className = 'hud-muted';
    time.style.flexShrink = '0';
    time.textContent = at;
    const text = document.createElement('span');
    text.textContent = textContent;
    line.append(time, text);
    return line;
  }

  return { update };
}
