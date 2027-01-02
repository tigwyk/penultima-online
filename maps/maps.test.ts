import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { loadMap } from '../src/server/load-map.ts';
import { LEASH, NOTICE_RANGE } from '../src/server/monsters.ts';
import { WorldMap, contains, tilesIn, type Rect, type SpawnArea, type TiledMap } from '../src/shared/world-map.ts';
import { braziersOf, middleOf } from '../src/shared/altar.ts';
import { canWorkOn } from '../src/shared/gathering.ts';
import { MONSTERS, type MonsterKind } from '../src/shared/monsters.ts';
import { isLawless } from '../src/shared/lawless.ts';
import { SHOP_REACH } from '../src/shared/shop.ts';
import { HERBS } from '../src/shared/spells.ts';
import type { Point } from '../src/shared/tiles.ts';
import { EDGE, VIEW_RANGE, canReach, distancesTo, type Terrain } from '../src/shared/world.ts';
import { Land, whyNotBuild, type HouseSize } from '../src/shared/houses.ts';
import { DEEP, SIZE, SEED, generate, makeTileset } from './generate.ts';

test('a seed always gives the same map, and another seed a different one', () => {
  expect(generate(7)).toEqual(generate(7));
  expect(generate(7).layers[0]).not.toEqual(generate(8).layers[0]);
});

// Once somebody edits the map by hand, this has done its work and can go.
test('the committed map is what its generator makes', async () => {
  const read = async (name: string) => JSON.parse(await readFile(new URL(name, import.meta.url), 'utf8'));
  const [map, tileset] = await Promise.all([read('./world.tmj'), read('./tiles.tsj')]);
  const made = JSON.parse(JSON.stringify(generate(SEED)));
  // Compared as text, because showing what differs between so many numbers takes minutes.
  expect(JSON.stringify(map) === JSON.stringify(made)).toBe(true);
  expect(tileset).toEqual(JSON.parse(JSON.stringify(makeTileset())));
});

test('nobody is shut out of any open tile, so no house can be built where there is no way to it', async () => {
  const map = await loadMap();
  const distances = distancesTo(map, map.size, tilesIn(map.spawn).find((tile) => map.isOpen(tile))!);
  const all = tilesIn({ x: 0, y: 0, width: map.size, height: map.size });
  expect(all.filter((tile) => map.isOpen(tile) && distances[tile.y * map.size + tile.x]! < 0)).toEqual([]);
});

test('there is at least as much room for houses as before the woods grew thick', async () => {
  const map = await loadMap();
  const land = new Land(map);
  const all = tilesIn({ x: 0, y: 0, width: map.size, height: map.size });
  const sites = (size: HouseSize) => all.filter((tile) => !whyNotBuild(land, { ...tile, size, design: 'log', door: 'S' }, tile, [], () => false)).length;
  expect(sites('small')).toBeGreaterThanOrEqual(4_322);
  expect(sites('medium')).toBeGreaterThanOrEqual(2_648);
});

test('walls stand in the layers for their side, and nothing flat gets in the way', async () => {
  const map = await loadMap();
  const kinds = (name: string) => [...new Set(map.layers.find((layer) => layer.name === name)!.tiles)].flatMap((id) => map.tiles.get(id) ?? []);
  expect(kinds('detail').filter(({ blocks, walls }) => blocks || walls)).toEqual([]);
  expect(kinds('walls-back').filter(({ walls }) => walls & (EDGE.S | EDGE.E))).toEqual([]);
  expect(kinds('walls-front').filter(({ walls }) => walls & (EDGE.N | EDGE.W))).toEqual([]);
});

// The committed map may have been edited by hand, so these protect it from mistakes in the editor.
test('in the committed map every town building can be reached from every starting tile', async () => {
  const map = await loadMap();
  const starts = tilesIn(map.spawn).filter((tile) => map.isOpen(tile));
  const distances = distancesTo(map, map.size, starts[0]!);
  const reached = (tile: { x: number; y: number }) => distances[tile.y * map.size + tile.x]! >= 0;
  expect(starts.every(reached)).toBe(true);
  const buildings = map.areas.filter((area) => area.kind === 'building');
  expect(buildings.map((area) => area.name).sort()).toEqual(['bank', 'healer', 'inn', 'shop', 'smithy', 'workshop']);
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
    const tiles = all.filter((tile) => map.workplaceAt(tile) === source);
    expect(tiles.some((tile) => map.isOpen(tile))).toBe(false);
    const workable = tiles.filter((tile) => tilesIn({ x: tile.x - 2, y: tile.y - 2, width: 5, height: 5 })
      .some((from) => map.isOpen(from) && canWorkOn(map, from, tile)));
    expect(workable.length).toBeGreaterThan(1_000);
  }
});

test.each([['smithy', 'forge', 'anvil'], ['workshop', 'workbench', 'loom'], ['workshop', 'alchemytable', 'loom']] as const)('the %s has a %s and a %s that can be worked at from one tile', async (name, ...kinds) => {
  const map = await loadMap();
  const inside = tilesIn(map.areas.find((area) => area.name === name)!);
  const [one, other] = kinds.map((kind) => inside.find((tile) => map.workplaceAt(tile) === kind)!);
  expect(inside.some((from) => map.isOpen(from)
    && canWorkOn(map, from, one!) && canWorkOn(map, from, other!))).toBe(true);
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
  const made = generate(1);
  const load = (change: (map: TiledMap) => void) => {
    const map = structuredClone(made) as TiledMap;
    change(map);
    return () => new WorldMap(map, makeTileset());
  };
  const tiles = (map: TiledMap) => (map.layers[0] as { data: number[] }).data;
  expect(load(() => {})).not.toThrow();
  expect(load((map) => { tiles(map)[map.width + 1] = 0x80000001; })).toThrow('flipped tile at (1, 1)');
  expect(load((map) => { map.layers[0]!.name = 'grund'; })).toThrow('Unknown layer "grund"');
  expect(load((map) => { map.layers.pop(); })).toThrow('no area of class "spawn"');
  expect(load((map) => { tiles(map).fill(1); })).toThrow('Nobody can stand');
  const point = (what: string, to: number) => load((map) => {
    const { objects } = map.layers.at(-1) as Extract<TiledMap['layers'][number], { type: 'objectgroup' }>;
    objects.find(({ type }) => type === 'hunting-ground')!.properties!.find(({ name }) => name === what)!.value = to;
  });
  expect(point('deer', 999)).toThrow('The hunting ground at (161, 40) needs a property "deer" that names an area of "deer"');
  expect(point('wolf', 1)).toThrow('"wolf" that names an area of "wolf"');
  const stairs = (change: (all: { name: string; x: number; y: number }[]) => void) => load((map) => {
    change((map.layers.at(-1) as Extract<TiledMap['layers'][number], { type: 'objectgroup' }>).objects.filter(({ type }) => type === 'stairs'));
  });
  expect(stairs(([one]) => { one!.name = 'cellar'; })).toThrow('need exactly one other end');
  expect(stairs(([, other]) => { other!.x = other!.y = 0; })).toThrow('Nobody can step off the stairs at (0, 0)');
});

test('what attacks lives far from the town, wolves and bears out of sight of a newcomer, and everywhere they live can be reached', async () => {
  const map = await loadMap();
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const distances = distancesTo(map, map.size, start);
  const town = map.areas.filter((area) => area.kind === 'building');
  const between = (a: Rect, b: Rect) => Math.max(
    b.x - (a.x + a.width - 1), a.x - (b.x + b.width - 1), b.y - (a.y + a.height - 1), a.y - (b.y + b.height - 1),
  );
  const nearest: Partial<Record<MonsterKind, number>> = {};
  const count: Partial<Record<MonsterKind, number>> = {};
  const skeletons = map.spawnAreas.find(({ monster, x, y }) => monster === 'skeleton' && x === 112 && y === 176)!;
  // Where the first steps lead: the rock straight up from the square, the skeletons down and left of it, and the ways there.
  const newcomers = [map.spawn, ...town, { x: 95, y: 95, width: 33, height: 33 }, { x: 112, y: 128, width: 32, height: 48 }, skeletons];
  const hunting = map.spawnAreas.filter((area) => area.hunting);
  expect(hunting.map(({ monster, x, y, hunting }) => [monster, x, y, hunting!.deer.x, hunting!.deer.y])).toEqual([['wolf', 161, 40, 144, 84]]);
  const { ground, deer } = hunting[0]!.hunting!;
  expect(tilesIn(hunting[0]!).every((tile) => contains(ground, tile))).toBe(true);
  expect(tilesIn(deer).filter((tile) => contains(ground, tile)).length).toBeGreaterThan(100);
  // Walking only inside their ground, they get from their home to the deer.
  const inside = distancesTo({ isOpen: (tile) => contains(ground, tile) && map.isOpen(tile), wallsAt: (tile) => map.wallsAt(tile) }, map.size,
    tilesIn(hunting[0]!).find((tile) => map.isOpen(tile) && distances[tile.y * map.size + tile.x]! >= 0)!);
  expect(tilesIn(deer).filter(({ x, y }) => inside[y * map.size + x]! >= 0).length).toBeGreaterThan(60);
  const roamed: SpawnArea = { monster: 'wolf', limit: 0, ...ground }; // hungry wolves must keep away from all this too
  for (const area of [...map.spawnAreas, roamed]) {
    const fromSquare = between(area, map.spawn);
    if (MONSTERS[area.monster].nature === 'hunts') {
      for (const building of town) expect(between(area, building)).toBeGreaterThanOrEqual(25);
      // New Smiths are sent straight up from the square, to the rock around (103, 103).
      expect(between(area, { x: 95, y: 95, width: 33, height: 33 })).toBeGreaterThan(15);
    }
    if (area.monster === 'alchemist') { // or whoever hunts a deer would run into them
      for (const wood of map.spawnAreas.filter(({ monster }) => monster === 'deer')) expect(between(area, wood)).toBeGreaterThan(LEASH + NOTICE_RANGE);
    }
    if (area.monster === 'wolf' || area.monster === 'bear') {
      for (const place of newcomers) expect(between(area, place), `${area.monster} at ${area.x}, ${area.y}`).toBeGreaterThan(VIEW_RANGE);
    }
    expect(area.x >= 0 && area.y >= 0 && area.x + area.width <= map.size && area.y + area.height <= map.size).toBe(true);
    const open = tilesIn(area).filter((tile) => map.isOpen(tile));
    expect(open.filter((tile) => distances[tile.y * map.size + tile.x]! >= 0).length / open.length).toBeGreaterThan(0.9);
    expect(open.length).toBeGreaterThan(area.width * area.height / 2);
    nearest[area.monster] = Math.min(nearest[area.monster] ?? Infinity, fromSquare);
    count[area.monster] = (count[area.monster] ?? 0) + area.limit;
  }
  expect(count).toEqual({ skeleton: 88, knight: 23, alchemist: 16, lich: 1, chicken: 12, sheep: 16, dog: 2, cow: 5, boar: 10, deer: 16, wolf: 20, bear: 12, drake: 1, bandit: 10, cutthroat: 7, chief: 1 });
  for (const strong of [nearest.knight, nearest.alchemist]) expect(strong).toBeGreaterThan(nearest.skeleton! + 20);
  for (const near of [nearest.chicken, nearest.sheep]) expect(near).toBeLessThan(20);
  // Each flock has a dog, but not always.
  const groundsOf = (kind: string) => map.spawnAreas.filter(({ monster }) => monster === kind).map(({ x, y, width, height }) => ({ x, y, width, height }));
  expect(groundsOf('dog')).toEqual(groundsOf('sheep'));
  for (const { monster, chance } of map.spawnAreas) expect(chance).toBe(monster === 'dog' ? 0.5 : undefined);
});

test('bandits wait on roads far from the town, out of reach of where newcomers go, and one camp of four is in the Lawless Lands', async () => {
  const map = await loadMap();
  const near = (rect: Rect, by: number): Rect => ({ x: rect.x - by, y: rect.y - by, width: rect.width + 2 * by, height: rect.height + 2 * by });
  const camps = [...new Map(map.spawnAreas.filter(({ monster }) => MONSTERS[monster].nature === 'hunts' && 'human' in MONSTERS[monster]).map((camp) => [`${camp.x},${camp.y}`, camp])).values()];
  expect(camps).toHaveLength(4);
  expect(camps.filter((camp) => isLawless(map, tilesIn(camp).find((tile) => map.isOpen(tile))!))).toHaveLength(1);
  const skeletons = map.spawnAreas.find(({ monster, x, y }) => monster === 'skeleton' && x === 112 && y === 176)!;
  for (const camp of camps) {
    const reach = near(camp, LEASH + 1); // where they turn back, and can strike from
    for (const place of [map.town!, skeletons, { x: 112, y: 128, width: 32, height: 48 }]) expect(tilesIn(place).some((tile) => contains(reach, tile)), `${camp.x}, ${camp.y}`).toBe(false);
    for (const other of map.spawnAreas) if (!('human' in MONSTERS[other.monster]) && MONSTERS[other.monster].nature === 'hunts') expect(tilesIn(other).some((tile) => contains(near(camp, NOTICE_RANGE), tile))).toBe(false);
  }
});

test('bandits leave a way past, except in the pass into the crags', async () => {
  const map = await loadMap();
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const hunters = map.spawnAreas.filter(({ monster }) => MONSTERS[monster].nature === 'hunts');
  const isBandit = ({ monster }: { monster: MonsterKind }) => 'human' in MONSTERS[monster];
  const sees = ({ x, y, width, height }: Rect, tile: Point) => contains({ x: x - NOTICE_RANGE, y: y - NOTICE_RANGE, width: width + 2 * NOTICE_RANGE, height: height + 2 * NOTICE_RANGE }, tile);
  const unseenBy = (areas: readonly Rect[]) => distancesTo({ isOpen: (tile) => map.isOpen(tile) && !areas.some((area) => sees(area, tile)), wallsAt: (tile) => map.wallsAt(tile) }, map.size, start);
  const [without, now] = [unseenBy(hunters.filter((area) => !isBandit(area))), unseenBy(hunters)];
  const cutOff = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => without[tile.y * map.size + tile.x]! >= 0 && now[tile.y * map.size + tile.x]! < 0
    && !hunters.some((area) => isBandit(area) && sees(area, tile)));
  expect(cutOff.filter((tile) => map.regionAt(tile) !== 'Greymantle Crags').length).toBeLessThan(20); // a few tiles in a corner by the east road
});

test('every region can be walked to and is told apart, and the bridge is the only way south', async () => {
  const map = await loadMap();
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const all = tilesIn({ x: 0, y: 0, width: map.size, height: map.size });
  const reachedFrom = (terrain: Terrain) => {
    const distances = distancesTo(terrain, map.size, start);
    const reached: Record<string, number> = {};
    for (const tile of all) {
      const region = map.regionAt(tile);
      if (region && distances[tile.y * map.size + tile.x]! >= 0) reached[region] = (reached[region] ?? 0) + 1;
    }
    return reached;
  };
  const south = ['Hollow Mere', 'Old Varrow', 'The Withered Wood'];
  const reached = reachedFrom(map);
  expect(Object.keys(reached).sort()).toEqual(['Emberwood', 'Fallowmead', 'Greymantle Crags', 'Kingsrest', 'Kingsrest Crypt', ...south, 'The Hushwood'].sort());
  for (const [region, tiles] of Object.entries(reached)) expect(tiles, region).toBeGreaterThan(1_000);
  const ground = map.layers.find(({ name }) => name === 'ground')!.tiles;
  const isPlank = ({ x, y }: Point) => map.tiles.get(ground[y * map.size + x]!)?.kind === 'floor' && !map.buildingAt({ x, y });
  const without = reachedFrom({ isOpen: (tile) => map.isOpen(tile) && !isPlank(tile), wallsAt: (tile) => map.wallsAt(tile) });
  for (const region of south) expect(without[region], region).toBeUndefined();
  expect(without.Fallowmead).toBeGreaterThan(1_000);
  // The sea is all around, so nobody sees where the land ends.
  expect(tilesIn({ x: 0, y: 0, width: SIZE, height: SIZE }).filter(({ x, y }) => (x === 0 || y === 0 || x === SIZE - 1 || y === SIZE - 1) && map.isOpen({ x, y }))).toEqual([]);
});

test('nobody is attacked while stepping off the bridge into the south', async () => {
  const map = await loadMap();
  const ground = map.layers.find(({ name }) => name === 'ground')!.tiles;
  const planks = tilesIn({ x: 0, y: 200, width: map.size, height: 40 }).filter((tile) => map.tiles.get(ground[tile.y * map.size + tile.x]!)?.kind === 'floor');
  const end = Math.max(...planks.map(({ y }) => y));
  const landing: Rect = { x: planks[0]!.x - NOTICE_RANGE, y: end + 1, width: 3 + 2 * NOTICE_RANGE, height: 2 * NOTICE_RANGE };
  for (const area of map.spawnAreas.filter(({ monster }) => MONSTERS[monster].nature === 'hunts')) {
    expect(tilesIn(area).filter((tile) => contains(landing, tile)), `${area.monster} at ${area.x}, ${area.y}`).toEqual([]);
  }
});

test('the altar stands in a clearing in the Lawless Lands, away from every lair, where nobody can build', async () => {
  const map = await loadMap();
  const altar = map.altar!;
  const props = [middleOf(altar), ...braziersOf(altar)];
  const ground = map.layers.find(({ name }) => name === 'ground')!.tiles;
  const closed = tilesIn(altar).filter((tile) => !map.isOpen(tile) && map.tiles.get(ground[tile.y * map.size + tile.x]!)!.kind !== 'water');
  expect(closed).toHaveLength(props.length);
  expect(closed).toEqual(expect.arrayContaining(props));
  expect(tilesIn(altar).filter((tile) => map.isOpen(tile) && isLawless(map, tile)).length).toBeGreaterThan(530);
  for (const area of map.spawnAreas) {
    if (MONSTERS[area.monster].nature !== 'hunts') continue;
    const gap = { x: altar.x - NOTICE_RANGE, y: altar.y - NOTICE_RANGE, width: altar.width + 2 * NOTICE_RANGE, height: altar.height + 2 * NOTICE_RANGE };
    expect(tilesIn(area).some((tile) => contains(gap, tile)), `${area.monster} at ${area.x}, ${area.y}`).toBe(false);
  }
  const land = new Land(map);
  for (const at of tilesIn({ x: altar.x - 4, y: altar.y - 4, width: altar.width + 6, height: altar.height + 6 })) {
    expect(whyNotBuild(land, { ...at, size: 'small', design: 'log', door: 'S', x: at.x, y: at.y }, at, [], () => false), `${at.x}, ${at.y}`).not.toBeNull();
  }
});

test('close to the border of a region one is in neither', async () => {
  const map = await loadMap();
  const names = Array.from({ length: 21 }, (_, i) => map.regionAt({ x: 128, y: 210 + i }));
  const changes = names.filter((name, i) => i === 0 || name !== names[i - 1]);
  expect(changes).toEqual([null, 'Old Varrow']);
});

test('the healer can be reached by a ghost at the door', async () => {
  const map = await loadMap();
  expect(map.buildingAt(map.healer!)?.name).toBe('healer');
  expect(canReach(map, { x: 139, y: 122 }, map.healer!, SHOP_REACH)).toBe(true);
});

test('the banker stands in the bank and can be reached from its door', async () => {
  const map = await loadMap();
  expect(map.buildingAt(map.banker!)?.name).toBe('bank');
  expect(canReach(map, { x: 132, y: 119 }, map.banker!, SHOP_REACH)).toBe(true);
  expect(canReach(map, { x: 132, y: 115 }, map.banker!, SHOP_REACH)).toBe(false); // behind the back wall
});

test('the shopkeeper stands in the shop and can be reached from its door', async () => {
  const map = await loadMap();
  expect(map.buildingAt(map.shopkeeper!)?.name).toBe('shop');
  expect(canReach(map, { x: 139, y: 135 }, map.shopkeeper!, SHOP_REACH)).toBe(true);
  expect(canReach(map, { x: 139, y: 131 }, map.shopkeeper!, SHOP_REACH)).toBe(false); // behind the back wall
});

test('the forester stands outdoors at the square, where everyone can walk up to them, and there are two woods to ask about', async () => {
  const map = await loadMap();
  expect(map.buildingAt(map.forester!)).toBeNull();
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const steps = distancesTo(map, map.size, start)[map.forester!.y * map.size + map.forester!.x]!;
  expect(steps).toBeGreaterThanOrEqual(0);
  expect(steps).toBeLessThan(15);
  expect(map.spawnAreas.filter(({ monster }) => monster === 'deer')).toHaveLength(2);
});

test('barrels, crates, pots and hay can be reached and smashed outside the town, and nothing in it', async () => {
  const map = await loadMap();
  const found = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.breakableAt(tile));
  expect(new Set(found.map((tile) => map.breakableAt(tile)))).toEqual(new Set(['barrel', 'crate', 'pot', 'hay', 'chest']));
  const { x, y } = map.spawn;
  for (const tile of found) {
    expect(Math.max(Math.abs(tile.x - x), Math.abs(tile.y - y))).toBeGreaterThan(18);
    expect(tilesIn({ x: tile.x - 2, y: tile.y - 2, width: 5, height: 5 }).some((from) => map.isOpen(from) && canWorkOn(map, from, tile)), `(${tile.x}, ${tile.y})`).toBe(true);
  }
});

test('two places for each herb can be walked to, away from all that attacks, and the healing ones are close to the town', async () => {
  const map = await loadMap();
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const distances = distancesTo(map, map.size, start);
  const steps: Record<string, number[]> = {};
  const town = map.areas.find(({ kind }) => kind === 'town')!;
  for (const { herb, limit, ...area } of map.herbAreas) {
    expect(limit).toBe(8);
    const reached = tilesIn(area).filter((tile) => map.isOpen(tile) && distances[tile.y * map.size + tile.x]! >= 0);
    expect(reached.length, herb).toBeGreaterThan(100);
    expect(tilesIn(area).some((tile) => map.buildingAt(tile) || contains(town, tile)), `${herb} at ${area.x}, ${area.y}`).toBe(false);
    (steps[herb] ??= []).push(Math.min(...reached.map(({ x, y }) => distances[y * map.size + x]!)));
    for (const { monster, hunting, ...home } of map.spawnAreas) {
      if (MONSTERS[monster].nature !== 'hunts') continue;
      for (const danger of [home, ...(hunting ? [hunting.ground] : [])]) {
        const around: Rect = { x: danger.x - NOTICE_RANGE, y: danger.y - NOTICE_RANGE, width: danger.width + 2 * NOTICE_RANGE, height: danger.height + 2 * NOTICE_RANGE };
        expect(tilesIn(area).some((tile) => contains(around, tile)), `${herb} at ${area.x}, ${area.y} and ${monster}`).toBe(false);
      }
    }
  }
  for (const herb of HERBS) expect(steps[herb], herb).toHaveLength(2);
  for (const near of [...steps.garlic!, ...steps.ginseng!]) expect(near).toBeLessThan(40);
  // Within sight of each place of nightshade live those who want it too.
  for (const { herb, limit: _, ...area } of map.herbAreas.filter((one) => one.herb === 'nightshade')) {
    const seen: Rect = { x: area.x - VIEW_RANGE, y: area.y - VIEW_RANGE, width: area.width + 2 * VIEW_RANGE, height: area.height + 2 * VIEW_RANGE };
    expect(map.spawnAreas.filter((one) => one.monster === 'alchemist' && tilesIn(one).some((tile) => contains(seen, tile))), herb).toHaveLength(1);
  }
  for (const far of [...steps.nightshade!, ...steps.mandrake!]) expect(far).toBeGreaterThan(50);
});

test('an area of herbs needs a known name and a limit', () => {
  const change = (key: 'name' | 'properties', to: unknown) => {
    const map: TiledMap = JSON.parse(JSON.stringify(generate(SEED)));
    const areas = map.layers.flatMap((layer) => (layer.type === 'objectgroup' ? layer.objects : []));
    Object.assign(areas.find(({ type }) => type === 'herbs')!, { [key]: to });
    return () => new WorldMap(map, makeTileset());
  };
  expect(change('name', 'parsley')).toThrow('Unknown herb "parsley"');
  expect(change('properties', [])).toThrow('needs a property "limit"');
});

test('the crypt is closed all around, out of sight of the land, and its rooms are joined in more ways than one', async () => {
  const map = await loadMap();
  const crypt = tilesIn({ x: SIZE, y: 0, width: map.size - SIZE, height: map.size }).concat(tilesIn({ x: 0, y: SIZE, width: SIZE, height: map.size - SIZE })).filter((tile) => map.isOpen(tile));
  expect(crypt.length).toBeGreaterThan(1_000);
  for (const { x, y } of crypt) expect(Math.min(x, y)).toBeGreaterThanOrEqual(DEEP);
  expect(DEEP - SIZE).toBeGreaterThan(VIEW_RANGE);
  for (const tile of crypt) {
    expect(map.regionAt(tile)).toBe('Kingsrest Crypt');
    expect(map.isGrass(tile)).toBe(false);
    for (const [dx, dy, out, back] of [[0, -1, EDGE.N, EDGE.S], [1, 0, EDGE.E, EDGE.W], [0, 1, EDGE.S, EDGE.N], [-1, 0, EDGE.W, EDGE.E]] as const) {
      const next = { x: tile.x + dx, y: tile.y + dy };
      const isInside = map.layers[0]!.tiles[next.y * map.size + next.x] !== 0;
      if (!isInside) expect(map.wallsAt(tile) & out || map.wallsAt(next) & back, `(${tile.x}, ${tile.y})`).not.toBe(0);
    }
  }
  // Whichever passage a fight closes, the lich can still be reached, except at its own door.
  const ends = map.areas.filter(({ kind }) => kind === 'stairs');
  const below = ends.find(({ x }) => x > SIZE)!;
  const lich = map.spawnAreas.find(({ monster }) => monster === 'lich')!;
  const middle = { x: lich.x + 5, y: lich.y + 6 };
  const passages = [{ x: 293, y: 320 }, { x: 302, y: 329 }, { x: 293, y: 302 }, { x: 311, y: 320 }, { x: 303, y: 311 }, { x: 303, y: 293 }, { x: 321, y: 311 }, { x: 311, y: 302 }];
  for (const { x, y } of passages) {
    const shut = { x: x - 2, y: y - 2, width: 5, height: 5 };
    expect(tilesIn(shut).some((tile) => map.isOpen(tile)), `(${x}, ${y})`).toBe(true);
    const way = distancesTo({ isOpen: (tile) => map.isOpen(tile) && !contains(shut, tile), wallsAt: (tile) => map.wallsAt(tile) }, map.size, map.stairsAt(ends.find((end) => end !== below)!)!);
    expect(way[middle.y * map.size + middle.x], `(${x}, ${y})`).toBeGreaterThan(30);
  }
});

test('stairs lead from the graveyard into the crypt and back, away from all that attacks below', async () => {
  const map = await loadMap();
  const [above, below] = map.areas.filter(({ kind }) => kind === 'stairs').sort((a, b) => a.x - b.x).map((area): Rect => area) as [Rect, Rect];
  for (const [from, to] of [[above, below], [below, above]] as const) {
    const end = map.stairsAt(from)!;
    expect(Math.max(Math.abs(end.x - to.x), Math.abs(end.y - to.y))).toBe(1);
    expect(map.isOpen(end)).toBe(true);
  }
  expect(map.regionAt(map.stairsAt(below)!)).toBe('Kingsrest');
  const landing = map.stairsAt(above)!;
  const around: Rect = { x: landing.x - NOTICE_RANGE, y: landing.y - NOTICE_RANGE, width: 2 * NOTICE_RANGE + 1, height: 2 * NOTICE_RANGE + 1 };
  for (const area of map.spawnAreas) expect(tilesIn(area).some((tile) => contains(around, tile)), `${area.monster} at ${area.x}, ${area.y}`).toBe(false);
});

test('three chests stand in the crypt, in the rooms of alchemists, knights and the lich, with room beside them', async () => {
  const map = await loadMap();
  const chests = tilesIn({ x: 0, y: 0, width: map.size, height: map.size }).filter((tile) => map.breakableAt(tile) === 'chest');
  const rooms = chests.map((chest) => map.spawnAreas.filter((area) => contains(area, chest)).map(({ monster }) => monster).sort());
  expect([...rooms].sort()).toEqual([['alchemist', 'knight'], ['knight'], ['knight', 'lich']]);
  const locks = chests.map((chest, i) => [rooms[i]!.join(' '), map.lockAt(chest)]);
  expect(Object.fromEntries(locks)).toEqual({ 'alchemist knight': null, knight: 'strong', 'knight lich': 'masterly' });
  for (const { x, y } of chests) {
    expect(tilesIn({ x: x - 1, y: y - 1, width: 3, height: 3 }).filter((from) => map.isOpen(from) && canWorkOn(map, from, { x, y })).length).toBeGreaterThanOrEqual(3);
  }
});
