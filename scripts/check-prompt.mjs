// Prints the real prompt the mind will send, so step 6.5 can be read and counted.
//   node scripts/check-prompt.mjs
const { createWorld } = await import('../sim/world.ts');
const { NEED_KEYS } = await import('../sim/needs.ts');
const { buildPrompt, promptText } = await import('../mind/prompt.ts');
const { estimateMessagesTokens } = await import('../mind/llm.ts');

const world = createWorld();
const needs = Object.fromEntries(NEED_KEYS.map((key) => [key, 72]));
Object.assign(needs, { hunger: 18, energy: 41, social: 33 });

const objects = world.registry.all().map((object) => ({
  id: object.id,
  name: object.type,
  offers: object.offers,
  distance: 4,
}));
const places = world.locations.all().map((location) => ({
  id: location.id,
  name: location.name,
  type: location.type,
  nodeIds: location.entrances.map((entrance) => entrance.nodeId),
}));

for (const task of ['decide', 'plan']) {
  const built = buildPrompt({
    task,
    state: {
      weekday: 2,
      hour: 18,
      minute: 40,
      season: 'spring',
      locationName: 'Brightwater office',
      needs,
      cash: 184,
      debt: 900,
      foodStock: 0,
      currentAction: { kind: 'work', targetId: 'desk_office' },
      trigger: 'just finished work; pantry empty',
    },
    objects,
    places,
    memories: [
      'Money is running low.',
      'Rent was charged: $600.',
      'Bought groceries at Main Street Supermarket.',
    ],
  });
  console.log(`\n===== ${task} — ${built.estimatedTokens} tokens (trimmed ${built.trimmed}) =====\n`);
  console.log(promptText(built));
  console.log(`check: ${built.estimatedTokens === estimateMessagesTokens(built.messages)}`);
}
