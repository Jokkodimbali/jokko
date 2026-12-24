import { tilesAlong } from './tiles-along';

const START = { lat: 14.7, lng: -17.45 };

describe('tilesAlong', () => {
  it('covers the road and its surroundings', () => {
    const tiles = tilesAlong([START, { lat: 14.706, lng: -17.45 }], 17);
    const columns = new Set(tiles.map((tile) => tile.x));
    const rows = tiles.map((tile) => tile.y);
    expect(columns.size).toBe(3);
    // 660 m north at about 300 m per tile, plus one tile around.
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThanOrEqual(4);
    expect(tiles.every((tile) => tile.z === 17)).toBe(true);
  });

  it('asks for each tile once', () => {
    const tiles = tilesAlong([START, { lat: 14.702, lng: -17.45 }, START], 17);
    expect(new Set(tiles.map(({ x, y }) => `${x}/${y}`)).size).toBe(tiles.length);
  });

  it('has nothing to load without a road', () => {
    expect(tilesAlong([], 17)).toEqual([]);
  });
});
