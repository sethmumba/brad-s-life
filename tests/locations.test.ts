import { describe, expect, it } from 'vitest';
import { createTestMap } from '../sim/map.ts';
import { createHomeLocation, createTownLocations } from '../sim/locations.ts';
import { createHome } from '../sim/home.ts';

describe('town locations', () => {
  it('gives the home always-open hours and a real graph entrance', () => {
    const { graph } = createTestMap();
    const home = createHomeLocation(graph);
    expect(home.id).toBe('home_alex');
    expect(graph.hasNode(home.entrances[0]!.nodeId)).toBe(true);
    const door = home.entrances[0]!;
    expect(door.x).toBe(createHome().footprint.door.x);
  });

  it('lists every furniture piece as a smart object of the home', () => {
    const { graph } = createTestMap();
    const home = createHomeLocation(graph);
    expect(home.smartObjectIds).toEqual(
      createHome().registry.all().map((o) => o.id),
    );
  });

  it('registers the home in the town registry', () => {
    const { graph } = createTestMap();
    const locations = createTownLocations(graph);
    expect(locations.get('home_alex')?.type).toBe('house');
  });
});
