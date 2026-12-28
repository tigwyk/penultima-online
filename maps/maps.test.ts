import { expect, test } from 'vitest';
import { loadMap } from '../src/server/load-map.ts';
import { WorldMap, contains, tilesIn, type TiledMap } from '../src/shared/world-map.ts';
import { canWorkOn } from '../src/shared/gathering.ts';
import { distancesTo } from '../src/shared/world.ts';
import { generate, makeTileset } from './generate.ts';

test('a seed always gives the same map, and another seed a different one', () => {
  expect(generate(7)).toEqual(generate(7));
  expect(generate(7).layers[0]).not.toEqual(generate(8).layers[0]);
});

// The committed map may have been edited by hand, so these protect it from mistakes in the editor.
test('in the committed map every town building can be reached from every starting tile', async () => {
  const map = await loadMap();
  const starts = tilesIn(map.spawn).filter((tile) => map.isOpen(tile));
  const distances = distancesTo(map, map.size, starts[0]!);
  const reached = (tile: { x: number; y: number }) => distances[tile.y * map.size + tile.x]! >= 0;
  expect(starts.every(reached)).toBe(true);
  const buildings = map.areas.filter((area) => area.kind === 'building');
  expect(buildings.map((area) => area.name).sort()).toEqual(['healer', 'inn', 'shop', 'smithy']);
  for (const building of buildings) {
    const open = tilesIn(building).filter((tile) => map.isOpen(tile));
    expect(open.length, building.name).toBeGreaterThan(5);
    expect(open.filter((tile) => !reached(tile)), building.name).toEqual([]);
  }
});

test('there is rock and wood to work on, with somewhere to stand', async () => {
  const map = await loadMap();
  const all = tilesIn({ x: 0, y: 0, width: map.size, height: map.size });
  for (const source of ['rock', 'tree'] as const) {
    const tiles = all.filter((tile) => map.sourceAt(tile) === source);
    expect(tiles.some((tile) => map.isOpen(tile))).toBe(false);
    const workable = tiles.filter((tile) => tilesIn({ x: tile.x - 2, y: tile.y - 2, width: 5, height: 5 })
      .some((from) => map.isOpen(from) && canWorkOn(map, from, tile)));
    expect(workable.length).toBeGreaterThan(1_000);
  }
});

test('the inn, where characters may vanish at once, is where its area says', async () => {
  const map = await loadMap();
  const inn = map.areas.find((area) => area.name === 'inn')!;
  expect(tilesIn(inn).every((tile) => map.buildingAt(tile)?.name === 'inn')).toBe(true);
  expect(map.buildingAt(map.spawn)).toBeNull();
});

test('buildings are closed apart from their door', async () => {
  const map = await loadMap();
  for (const building of map.areas.filter((area) => area.kind === 'building')) {
    // Shut the building's own tiles off from the world by counting crossings of its outline.
    const crossings = tilesIn(building).filter((tile) => map.isOpen(tile)).flatMap((tile) =>
      ([[0, -1, 1, 4], [1, 0, 2, 8], [0, 1, 4, 1], [-1, 0, 8, 2]] as const).filter(([dx, dy, out, back]) => {
        const next = { x: tile.x + dx, y: tile.y + dy };
        return !contains(building, next) && map.isOpen(next)
          && !(map.wallsAt(tile) & out) && !(map.wallsAt(next) & back);
      }));
    expect(crossings, building.name).toHaveLength(1);
  }
});

test('mistakes made in the editor are explained', () => {
  const load = (change: (map: TiledMap) => void) => {
    const map = structuredClone(generate(1)) as TiledMap;
    change(map);
    return () => new WorldMap(map, makeTileset());
  };
  const tiles = (map: TiledMap) => (map.layers[0] as { data: number[] }).data;
  expect(load(() => {})).not.toThrow();
  expect(load((map) => { tiles(map)[257] = 0x80000001; })).toThrow('flipped tile at (1, 1)');
  expect(load((map) => { map.layers[0]!.name = 'grund'; })).toThrow('Unknown layer "grund"');
  expect(load((map) => { map.layers.pop(); })).toThrow('no area of class "spawn"');
  expect(load((map) => { tiles(map).fill(1); })).toThrow('Nobody can stand');
});
