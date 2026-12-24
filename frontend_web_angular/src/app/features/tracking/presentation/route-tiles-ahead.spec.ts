import { describe, expect, it } from 'vitest';
import { tilesAhead } from './route-tiles-ahead';

describe('tilesAhead', () => {
  const route = [
    { lat: 14.7, lng: -17.45 },
    { lat: 14.72, lng: -17.45 },
  ];

  it('covers the road in front, not the whole route', () => {
    const near = tilesAhead(route, route[0], 16, 400);
    const far = tilesAhead(route, route[0], 16, 1500);

    expect(near.length).toBeGreaterThanOrEqual(9);
    expect(far.length).toBeGreaterThan(near.length);
    // North is a smaller tile row.
    expect(Math.min(...far.map((tile) => tile.y))).toBeLessThan(
      Math.min(...near.map((tile) => tile.y)),
    );
  });

  it('asks nothing without a road', () => {
    expect(tilesAhead([], route[0], 16, 400)).toEqual([]);
  });
});
