import { expect, test } from 'vitest';
import { Walker } from '../client/walker.ts';
import { DOORS, HOUSE_DESIGNS, HOUSE_SIZES, Land, TOWN_STYLES, areaOf, isOpenTo, landFor, piecesOf, WEEK_MS, type HouseView } from '../shared/houses.ts';
import { looksFrom } from '../shared/looks.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { contains, tilesIn } from '../shared/world-map.ts';
import { canStep, distancesTo, neighbour } from '../shared/world.ts';
import { loadMap } from './load-map.ts';
import { REFILL_MS } from './monsters.ts';
import { Simulation, TICK_MS } from './simulation.ts';
import { character } from './test-people.ts';
import { fightWorld, lair } from './test-fights.ts';

const DIRECTIONS = [0, 1, 2, 3, 4, 5, 6, 7] as const satisfies Direction[];
const EVERY_KIND = (['small', 'medium'] as const).flatMap((size) => (['log', 'stone'] as const)
  .flatMap((design) => (['S', 'E'] as const).map((door) => ({ size, design, door }))));
const OPEN = { name: 'A house', builder: 'Ann', open: true };
/** Of nobody here. */
const FREE = { ...OPEN, account: null, paid: WEEK_MS };
const some = (n: number) => Math.floor(Math.random() * n);

test('every picture of a building is in the tileset, with a wall exactly where the building has one', async () => {
  const { tiles } = await loadMap();
  const byName = new Map([...tiles.values()].map((tile) => [tile.image.split('/').at(-1)!.replace('.png', ''), tile]));
  for (const style of [...Object.values(TOWN_STYLES), ...Object.values(HOUSE_DESIGNS)]) {
    for (const side of ['S', 'E'] as const) {
      for (const door of Object.values(DOORS)) {
        for (const { picture, walls } of piecesOf({ x: 0, y: 0, width: 8, height: 8 }, style, { side, at: 3, picture: door })) {
          expect({ picture, walls: byName.get(picture)?.walls, blocks: byName.get(picture)?.blocks }).toEqual({ picture, walls, blocks: false });
        }
      }
    }
  }
});

test.each(EVERY_KIND)('a $size $design house with its door on side $door has one way in, to all of it, and leaves nothing behind', (kind) => {
  const map = testMap({ size: 32 });
  const land = new Land(map);
  const house = { ...kind, ...OPEN, id: 1, x: 10, y: 12 };
  expect(land.hasRoom(house)).toBe(true);
  land.put(house);
  const inside = tilesIn(areaOf(house));
  expect(inside).toHaveLength(HOUSE_SIZES[kind.size] ** 2);
  const distances = distancesTo(land, map.size, { x: 0, y: 0 });
  expect(inside.every(({ x, y }) => distances[y * map.size + x]! > 0)).toBe(true);
  const straight = inside.flatMap((from) => ([1, 3, 5, 7] as const).filter((way) => !contains(areaOf(house), neighbour(from, way)) && canStep(land, from, way)));
  expect(straight).toHaveLength(1);
  expect(new Set(inside.map((tile) => land.buildingAt(tile))).size).toBe(1);
  expect(land.buildingAt({ x: 9, y: 12 })).toBeNull();
  expect(land.remove(1)).toEqual(house);
  const all = tilesIn({ x: 0, y: 0, width: 32, height: 32 });
  expect(all.every((tile) => land.wallsAt(tile) === 0 && !land.buildingAt(tile) && !land.piecesAt(tile))).toBe(true);
});

test('a house needs room: no tree, no edge of the world and no other building in the way', () => {
  const land = new Land(testMap({ size: 40, sources: [[10, 10, 'tree']], inn: { x: 30, y: 30, width: 6, height: 6 } }));
  const plan = (x: number, y: number) => ({ size: 'small', design: 'log', door: 'S', x, y, ...OPEN }) as const;
  expect([[5, 5], [11, 5], [35, 5], [25, 25], [-1, 0]].map(([x, y]) => land.hasRoom(plan(x!, y!)))).toEqual([false, true, false, false, false]);
  land.put({ ...plan(20, 5), id: 1 });
  expect([14, 15, 26].map((x) => land.hasRoom(plan(x, 5)))).toEqual([true, false, true]);
});

test('without houses the land is the map, so the town is as before', async () => {
  const map = await loadMap();
  const land = new Land(map);
  for (const tile of tilesIn({ x: -1, y: -1, width: map.size + 2, height: map.size + 2 })) {
    if (land.isOpen(tile) !== map.isOpen(tile) || land.wallsAt(tile) !== map.wallsAt(tile) || land.buildingAt(tile) !== map.buildingAt(tile)) {
      throw new Error(`different at ${tile.x}, ${tile.y}`);
    }
  }
});

test('many walk in and out while houses come and go, some of them private, over slow connections, and nobody is pulled back', () => {
  const SIZE = 44;
  const map = testMap({ size: SIZE, spawn: { x: 1, y: 1 } });
  const names = Array.from({ length: 12 }, (_, i) => `Walker${i}`);
  const sim = new Simulation({ random: Math.random, map, characters: names.map((name, i) => ({ ...character(i + 1, name), x: some(SIZE), y: 1 })) });
  /** What the server has, by the messages it sent. */
  const standing = new Map<number, HouseView>();
  const pages = names.map((name) => {
    const id = sim.join(name);
    const page = {
      id, land: new Land<typeof map, HouseView>(map), walker: null as Walker | null, delay: 20 + some(130), goal: { x: 1, y: 1 } as Point, route: new Int32Array() as Int32Array,
      up: [] as { at: number; direction: Direction }[], down: [] as { at: number; message: ServerMessage }[], entered: 0, corrections: 0,
    };
    return page;
  });
  type Page = (typeof pages)[number];
  let now = 0;
  const groundOf = (page: Page) => landFor(page.land, (house) => isOpenTo(house));
  const seek = (page: Page) => {
    const houses = [...page.land.houses.values()].filter((house) => isOpenTo(house));
    const area = houses.length > 0 && some(3) > 0 ? areaOf(houses[some(houses.length)]!) : { x: 0, y: 0, width: SIZE, height: SIZE };
    page.goal = { x: area.x + some(area.width), y: area.y + some(area.height) };
    if (!groundOf(page).isOpen(page.goal)) page.goal = { x: 1, y: 1 };
    page.route = distancesTo(groundOf(page), SIZE, page.goal);
  };
  const receive = (page: Page, message: ServerMessage) => {
    if (message.type === 'welcome') {
      page.walker = new Walker(message, message.direction, ({ direction }) => page.up.push({ at: now + page.delay, direction }), (tile, way) => canStep(groundOf(page), tile, way));
      seek(page);
    } else if (message.type === 'houses' || message.type === 'houseGone') {
      if (message.type === 'houses') for (const house of message.houses) page.land.put(house);
      else page.land.remove(message.id);
      if (groundOf(page).isOpen(page.goal)) page.route = distancesTo(groundOf(page), SIZE, page.goal);
      else seek(page);
    } else if (message.type === 'correct') page.corrections++;
  };
  let [built, fell] = [0, 0];
  for (; now < 60_000; now += 10) {
    for (const page of pages) {
      while (page.down[0] && page.down[0].at <= now) receive(page, page.down.shift()!.message);
      while (page.up[0] && page.up[0].at <= now) sim.step(page.id, page.up.shift()!.direction, true, 0);
      const { walker } = page;
      if (!walker) continue;
      if (walker.tile.x === page.goal.x && walker.tile.y === page.goal.y) {
        if (page.land.buildingAt(walker.tile)) page.entered++;
        seek(page);
      }
      const left = (way: Direction) => {
        const { x, y } = neighbour(walker.tile, way);
        return page.route[y * SIZE + x]!;
      };
      const way = DIRECTIONS.filter((one) => canStep(groundOf(page), walker.tile, one)).sort((a, b) => left(a) - left(b))[0]!;
      walker.update(10, { direction: way, run: true });
    }
    if (now % TICK_MS !== 0) continue;
    if (some(4) === 0) {
      const id = standing.size > 4 && some(4) === 0 ? [...standing.keys()][some(standing.size)] : undefined;
      if (id !== undefined) {
        sim.tearDown(id);
        standing.delete(id);
        fell++;
      } else {
        const plan = { ...EVERY_KIND[some(EVERY_KIND.length)]!, ...OPEN, open: some(4) > 0, x: 3 + 10 * some(4), y: 3 + 10 * some(4) };
        const put = sim.putUp({ ...plan, account: 99, paid: WEEK_MS });
        if (put !== null) {
          standing.set(put, { ...plan, id: put, left: 0, yours: false, friend: false });
          built++;
        }
      }
    }
    for (const { to, message } of sim.tick(now)) pages[to - 1]!.down.push({ at: now + pages[to - 1]!.delay, message });
  }
  expect(pages.map(({ corrections }) => corrections)).toEqual(pages.map(() => 0));
  expect(built).toBeGreaterThan(15);
  expect(fell).toBeGreaterThan(15);
  expect(pages.reduce((sum, { entered }) => sum + entered, 0)).toBeGreaterThan(5);
  // Everyone can still walk to the edge of the world, and a newcomer is told of the same houses as those who saw them go up.
  const land = new Land(map);
  for (const house of standing.values()) land.put(house);
  const distances = distancesTo(land, SIZE, { x: 0, y: 0 });
  for (const { x, y } of sim.everyone()) expect(distances[y * SIZE + x]).toBeGreaterThanOrEqual(0);
  const late = sim.join('Late', { looks: looksFrom(5), template: 'warrior' });
  const told = sim.tick(now).flatMap(({ to, message }) => (to === late && message.type === 'houses' ? message.houses.map((house) => ({ ...house, left: 0 })) : []));
  expect(told.sort((a, b) => a.id - b.id)).toEqual([...standing.values()].sort((a, b) => a.id - b.id));
}, 60_000);

test('nobody has a house put up around or right in front of them', () => {
  const sim = new Simulation({ random: Math.random, map: testMap(), characters: [{ ...character(1, 'Ann'), x: 100, y: 100 }] });
  sim.join('Ann');
  const at = (x: number) => sim.putUp({ ...FREE, size: 'small', design: 'log', door: 'S', x, y: 98 });
  expect([98, 102, 103].map((x) => at(x) !== null)).toEqual([false, false, true]);
});

test('monsters make way for a house, never enter it, are as many as before, and may live there again once it is gone', () => {
  const area = { ...lair(120, 120, 'skeleton', 8), width: 16, height: 16 };
  const w = fightWorld({
    people: ['Ann'], random: Math.random, map: { spawnAreas: [area] },
    change: ([ann]) => Object.assign(ann!, { x: 128, y: 140, health: 100_000, attributes: { strength: 200_000, dexterity: 10, intelligence: 10 } }),
  });
  const monsters = new Map<number, Point>();
  const follow = (messages: ReturnType<typeof w.run>) => {
    for (const { message } of messages) {
      if ((message.type === 'enter' || message.type === 'step') && message.id < 0) monsters.set(message.id, { x: message.x, y: message.y });
      if (message.type === 'leave') monsters.delete(message.id);
    }
  };
  follow(w.first);
  expect(monsters.size).toBe(8);
  for (let round = 0; round < 10; round++) {
    const plan = { ...FREE, size: 'medium', design: 'stone', door: 'E', x: 121, y: 121 } as const;
    const id = w.sim.putUp(plan)!;
    expect(id).not.toBeNull();
    for (let i = 0; i < 20_000 / TICK_MS; i++) {
      follow(w.run());
      for (const tile of monsters.values()) expect(contains(areaOf(plan), tile)).toBe(false);
    }
    expect(monsters.size).toBe(8);
    w.sim.tearDown(id);
    follow(w.run(20_000));
    expect(monsters.size).toBe(8);
  }
  // With a house over nearly all of it, some have nowhere to live. They are back after their time once it is gone.
  const ids = [[120, 120], [128, 120], [120, 128], [128, 128]].map(([x, y]) => w.sim.putUp({ ...FREE, size: 'medium', design: 'log', door: 'S', x: x!, y: y! }));
  expect(ids).not.toContain(null);
  follow(w.run());
  expect(monsters.size).toBe(0);
  for (const id of ids) w.sim.tearDown(id!);
  follow(w.run(REFILL_MS + 2 * TICK_MS));
  expect(monsters.size).toBe(8);
});

test('monsters are not left behind where a house shuts them in', () => {
  const area = { ...lair(120, 120, 'skeleton', 20), width: 13, height: 8 };
  const rock = tilesIn({ x: 119, y: 119, width: 15, height: 10 }).filter((tile) => !contains(area, tile)).map(({ x, y }) => [x, y, 'rock'] as [number, number, 'rock']);
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [area], sources: rock, spawn: { x: 126, y: 134 } }, change: ([ann]) => Object.assign(ann!, { x: 126, y: 135 }) });
  w.sim.putUp({ ...FREE, size: 'medium', design: 'log', door: 'S', x: 122, y: 120 }); // with two columns on one side and three on the other
  const late = w.sim.join('Late', { looks: looksFrom(5), template: 'warrior' });
  const monsters = w.run().flatMap(({ to, message }) => (to === late && message.type === 'enter' && message.id < 0 ? [message.x] : []));
  expect(monsters).toHaveLength(20);
  expect(Math.min(...monsters)).toBe(130);
});
