// Chunk streaming maths (instruction.md step 12.2): the 100 m square a point
// falls in, its centre, the LOD level by distance, and the visibility the
// streamer actually applies. No Three.js: the views are plain `{ visible }`
// objects, exactly the property the streamer touches.
import { describe, expect, it } from 'vitest';
import {
  CHUNK_SIZE,
  chunkCentre,
  chunkKey,
  createChunkStream,
  lodFor,
} from '../client/src/chunk-stream.ts';

describe('chunkKey', () => {
  it('is the 100 m square containing the point', () => {
    expect(CHUNK_SIZE).toBe(100);
    expect(chunkKey(0, 0)).toBe('0:0');
    expect(chunkKey(99.9, 99.9)).toBe('0:0');
    expect(chunkKey(100, -1)).toBe('1:-1');
    expect(chunkKey(-45, -15)).toBe('-1:-1');
    expect(chunkKey(-100, 0)).toBe('-1:0');
  });

  it('is stable across a square, so a building never jumps chunk', () => {
    expect(chunkKey(10, 10)).toBe(chunkKey(90, 90));
  });
});

describe('chunkCentre', () => {
  it('returns the middle of the square', () => {
    expect(chunkCentre('0:0')).toEqual({ x: 50, z: 50 });
    expect(chunkCentre('-1:0')).toEqual({ x: -50, z: 50 });
    expect(chunkCentre('1:2')).toEqual({ x: 150, z: 250 });
  });

  it('accepts anything a key-shaped string can hold without NaN', () => {
    const centre = chunkCentre('x:y');
    expect(Number.isFinite(centre.x)).toBe(true);
    expect(Number.isFinite(centre.z)).toBe(true);
  });
});

describe('lodFor', () => {
  it('splits near, far and hidden at the thresholds', () => {
    expect(lodFor(0, 70, 160)).toBe('near');
    expect(lodFor(70, 70, 160)).toBe('near');
    expect(lodFor(70.1, 70, 160)).toBe('far');
    expect(lodFor(160, 70, 160)).toBe('far');
    expect(lodFor(160.1, 70, 160)).toBe('hidden');
  });
});

describe('createChunkStream', () => {
  const view = () => ({ visible: true });

  it('shows near detail, far proxy and nothing past the far band', () => {
    const stream = createChunkStream(70, 160);
    const near = view();
    const far = view();
    stream.add('0:0', near, far);

    stream.update(50, 50);
    expect(near.visible).toBe(true);
    expect(far.visible).toBe(false);
    expect(stream.stats).toEqual({ near: 1, far: 0, hidden: 0 });

    // 100 m away: past the near band, still inside the far band.
    stream.update(150, 50);
    expect(near.visible).toBe(false);
    expect(far.visible).toBe(true);
    expect(stream.stats).toEqual({ near: 0, far: 1, hidden: 0 });

    stream.update(400, 50);
    expect(near.visible).toBe(false);
    expect(far.visible).toBe(false);
    expect(stream.stats).toEqual({ near: 0, far: 0, hidden: 1 });
  });

  it('keeps a chunk with no far proxy drawn inside the far band', () => {
    const stream = createChunkStream(70, 160);
    const near = view();
    stream.add('0:0', near);
    stream.update(150, 50);
    expect(near.visible).toBe(true);
  });

  it('stretches the bands with camera altitude so the overview still sees', () => {
    const stream = createChunkStream(70, 160);
    const near = view();
    const far = view();
    stream.add('0:0', near, far);
    // 175 m up and 200 m across: far past the flat bands, but the overview
    // camera must still see the town.
    stream.update(250, 50, 175);
    expect(near.visible || far.visible).toBe(true);
  });

  it('measures distance in 3D, so altitude alone can unload a square', () => {
    const stream = createChunkStream(70, 160);
    const near = view();
    const far = view();
    stream.add('0:0', near, far);
    stream.update(50, 50, 0);
    expect(near.visible).toBe(true);
    stream.update(50, 50, 1000);
    expect(near.visible).toBe(false);
    expect(far.visible).toBe(false);
  });

  it('updates stats in place without reallocating the object', () => {
    const stream = createChunkStream(70, 160);
    stream.add('0:0', view());
    const stats = stream.stats;
    stream.update(50, 50);
    expect(stream.stats).toBe(stats);
  });
});
