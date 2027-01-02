import { expect, test } from 'vitest';
import { loadMap } from '../server/load-map.ts';
import { AREA_SIZE } from '../server/resources.ts';
import { canWorkOn } from './gathering.ts';
import { isLawless } from './lawless.ts';
import { testMap } from './test-map.ts';
import { contains, tilesIn } from './world-map.ts';

test('what is beyond the border is lawless, and the border itself, but nothing without one', () => {
  const map = testMap({ size: 20, spawn: { x: 5, y: 5 }, border: { x: 0, y: 10, width: 20, height: 1 }, blocked: [[3, 15]] });
  expect([[5, 5], [5, 9], [5, 10], [19, 19], [3, 15]].map(([x, y]) => isLawless(map, { x: x!, y: y! }))).toEqual([false, false, true, true, false]);
  expect(isLawless(testMap({ size: 20, spawn: { x: 5, y: 5 } }), { x: 5, y: 15 })).toBe(false);
});

test('on the committed map all of the south is lawless, and nothing else', async () => {
  const map = await loadMap();
  const all = tilesIn({ x: 0, y: 0, width: map.size, height: map.size });
  const lawless = all.filter((tile) => isLawless(map, tile));
  expect(lawless.length).toBeGreaterThan(10_000);
  const share = (name: string) => {
    const there = all.filter((tile) => map.isOpen(tile) && map.regionAt(tile) === name);
    return there.filter((tile) => isLawless(map, tile)).length / there.length;
  };
  for (const name of ['The Withered Wood', 'Old Varrow', 'Hollow Mere']) expect(share(name), name).toBeGreaterThan(0.95);
  for (const name of ['Emberwood', 'The Hushwood', 'Greymantle Crags', 'Kingsrest', 'Kingsrest Crypt']) expect(share(name), name).toBe(0);
  expect(share('Fallowmead')).toBeLessThan(0.01); // in the west its rectangle reaches a little across the strait
  const others = map.spawnAreas.filter(({ x, y, width }) => y > 205 && y < 256 && x + width < 256);
  expect(others.map(({ monster }) => monster).sort()).toEqual(['bear', 'demonlord', 'demonspawn', 'drake', 'imp', 'skeleton', 'winged', 'wolf']);
  const newcomers = map.spawnAreas.find(({ x, y }) => x === 112 && y === 176)!;
  expect(tilesIn(newcomers).some((tile) => isLawless(map, tile))).toBe(false);
  expect(isLawless(map, map.hermit!)).toBe(true);
  expect(map.guards).toHaveLength(2);
  for (const guard of map.guards) expect([contains(map.town!, guard), isLawless(map, guard)]).toEqual([true, false]);
});

test('no area of rocks can be worked from both sides of the border', async () => {
  const map = await loadMap();
  const sides = new Map<string, Set<boolean>>();
  for (const rock of tilesIn({ x: 0, y: 0, width: map.size, height: map.size })) {
    if (map.workplaceAt(rock) !== 'rock') continue;
    const area = `${Math.floor(rock.x / AREA_SIZE)} ${Math.floor(rock.y / AREA_SIZE)}`;
    for (const from of tilesIn({ x: rock.x - 2, y: rock.y - 2, width: 5, height: 5 })) {
      if (map.isOpen(from) && canWorkOn(map, from, rock)) sides.set(area, (sides.get(area) ?? new Set()).add(isLawless(map, from)));
    }
  }
  expect([...sides.values()].filter((both) => both.size > 1)).toEqual([]);
  expect([...sides.values()].filter((side) => side.has(true)).length).toBeGreaterThan(60);
});
