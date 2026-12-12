// Dialogue bubble (instruction.md step 8.5): the most recent short conversation
// with a named person, shown over the HUD with who said what. Visuals are skins
// over sim data — the worker posts the lines, this only draws them.
import type { DialogueState, SimState } from '../../sim/state.ts';
import { hudPanel } from './hud-root.ts';

const NAME = 'Alex';
const MAX_CHARS_PER_PANEL = 420;

/** One readable line of the conversation, for the life log and tests. */
export function describeDialogue(dialogue: DialogueState): string {
  const first = dialogue.lines[0];
  const opener = first ? (first.who === 'alex' ? `${NAME}: “${first.text}”` : `${dialogue.name}: “${first.text}”`) : '';
  return opener
    ? `talks with ${dialogue.name} · ${opener}`
    : `talks with ${dialogue.name}`;
}

export function createDialogueBubble(host: HTMLElement): { update(state: SimState): void } {
  const panel = hudPanel();
  panel.id = 'dialogue';
  panel.style.maxWidth = '420px';
  panel.style.display = 'none';
  host.appendChild(panel);

  let shownSeq = 0;

  function update(state: SimState): void {
    const dialogue = state.dialogue;
    if (!dialogue) {
      // A cleared bubble is only worth a repaint once.
      if (shownSeq !== 0) {
        shownSeq = 0;
        panel.style.display = 'none';
        panel.textContent = '';
      }
      return;
    }
    if (dialogue.seq === shownSeq) return;
    shownSeq = dialogue.seq;
    render(dialogue);
  }

  function render(dialogue: DialogueState): void {
    panel.replaceChildren();
    const title = document.createElement('div');
    title.className = 'hud-muted';
    title.style.marginBottom = '4px';
    title.textContent = `${dialogue.at} · with ${dialogue.name}${
      dialogue.source === 'fallback' ? ' · (canned)' : ''
    }`;
    panel.appendChild(title);

    let budget = MAX_CHARS_PER_PANEL;
    for (const line of dialogue.lines) {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.gap = '6px';
      row.style.marginBottom = '2px';
      const who = document.createElement('span');
      who.style.flexShrink = '0';
      who.style.color = line.who === 'alex' ? '#ffd76b' : '#8fd6a8';
      who.textContent = line.who === 'alex' ? NAME : dialogue.name.split(' ')[0] ?? dialogue.name;
      const text = document.createElement('span');
      text.textContent = line.text;
      row.append(who, text);
      panel.appendChild(row);
      budget -= line.text.length;
      if (budget <= 0) break;
    }
    panel.style.display = '';
  }

  return { update };
}
