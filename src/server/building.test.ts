import { expect, test } from 'vitest';
import { HOUSE_NEEDS, Land, areaOf, doorstepOf, whyNotBuild, WEEK_MS, type HouseView, type Obstacle, type Site } from '../shared/houses.ts';
import type { ItemKind } from '../shared/items.ts';
import { parseClientMessage, type ClientMessage, type ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { contains, tilesIn, type Ground } from '../shared/world-map.ts';
import { distancesTo } from '../shared/world.ts';
import type { ItemRecord } from './items.ts';
import { loadMap } from './load-map.ts';
import { Simulation, TICK_MS, type HouseRecord } from './simulation.ts';
import { ANN, BOB, FOE, item, lair } from './test-fights.ts';
import { character } from './test-people.ts';

/** Ann's other character, and hers and Bob's accounts. */
const AMY = 3;
const HERS = 7, HIS = 8;
/** Far from where everybody starts, which counts as town. */
const SITE = { x: 60, y: 60, size: 'small', design: 'log', door: 'S' } as const satisfies Site;
const DOORSTEP = doorstepOf(SITE);
const AT = { x: 62, y: 69 };
const kit = (owner: number, first: number, deed: ItemKind = 'smalldeed') => [
  item(first, deed, { owner }), item(first + 1, 'log', { owner, amount: 90 }), item(first + 2, 'ingot', { owner, amount: 45 }),
];
const PRIVATE: HouseRecord = { ...SITE, id: 5, name: 'Nook', builder: 'Ann', account: HERS, open: false, paid: WEEK_MS };

function village({ items = [...kit(ANN, 1), ...kit(BOB, 11), ...kit(AMY, 21)], map = testMap(), houses, at = {}, health = {} }: {
  items?: ItemRecord[]; map?: Ground; houses?: HouseRecord[]; at?: Record<number, Point>; health?: Record<number, number>;
} = {}) {
  const characters = ['Ann', 'Bob', 'Amy'].map((name, i) => {
    const record = character(i + 1, name);
    return { ...record, account: i === 1 ? HIS : HERS, ...AT, ...at[i + 1], health: health[i + 1] ?? record.health };
  });
  const sim = new Simulation({ random: Math.random, map, characters, items, houses });
  const known = new Map(items.map((record) => [record.id, record]));
  const standing = new Map((houses ?? []).map((house) => [house.id, house]));
  let now = 0;
  const run = (ms = TICK_MS) => {
    const messages: { to: number; message: ServerMessage }[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    for (const house of changes.houses!) standing.set(house.id, house);
    for (const id of changes.removedHouses!) standing.delete(id);
    return messages;
  };
  /** Why something was refused, or null when it worked. */
  const ask = (id: number, message: ClientMessage & { type: 'build' | 'house' | 'demolish' }) => {
    sim.command(id, message);
    const answer = run().find(({ to, message: { type } }) => to === id && type === 'refused')?.message;
    return answer?.type === 'refused' ? answer.reason : null;
  };
  const build = (id: number, site: Partial<Site> = {}, deed = { [ANN]: 1, [BOB]: 11, [AMY]: 21 }[id]!) => {
    const { size: _, ...place } = { ...SITE, ...site };
    return ask(id, { type: 'build', id: deed, ...place });
  };
  const has = (owner: number, kind: ItemKind) => [...known.values()].filter((one) => one.kind === kind && one.owner === owner).reduce((sum, { amount }) => sum + amount, 0);
  const placeOf = (id: number) => { const { x, y } = sim.everyone().find((one) => one.id === id)!; return { x, y }; };
  /** Walks one step and says whether the server allowed it. */
  const step = (id: number, direction: Direction) => {
    const before = placeOf(id);
    sim.step(id, direction, true, epochs.get(id) ?? 0);
    for (const { to, message } of run(400)) if (message.type === 'correct') epochs.set(to, message.epoch);
    const after = placeOf(id);
    return before.x !== after.x || before.y !== after.y;
  };
  const epochs = new Map<number, number>();
  return { sim, run, ask, build, has, step, placeOf, standing, known, epochs };
}
const UP = 7 as Direction, DOWN = 3 as Direction;

test('deed and materials go exactly when the house stands', () => {
  const w = village();
  for (const name of ['Ann', 'Bob']) w.sim.join(name);
  w.run();
  w.sim.command(ANN, { type: 'build', id: 1, x: SITE.x, y: SITE.y, design: 'log', door: 'S' });
  const told = w.run().flatMap(({ to, message }) => (message.type === 'houses' ? [[to, message.houses[0]]] : []));
  const house = { ...SITE, id: 1, name: 'House of Ann', builder: 'Ann', open: false };
  expect(told).toEqual([[ANN, { ...house, left: WEEK_MS, yours: true, friend: false, friends: [], letting: { spots: 0, rent: 0, earned: 0 } }], [BOB, { ...house, left: WEEK_MS, yours: false, friend: false }]]);
  expect([...w.standing.values()]).toEqual([{ ...house, account: HERS, paid: expect.any(Number) }]);
  expect([w.has(ANN, 'smalldeed'), w.has(ANN, 'log'), w.has(ANN, 'ingot')]).toEqual([0, 40, 25]);
  // A late arrival hears the same, without learning whose account it is.
  w.sim.disconnect(ANN);
  w.run(200_000);
  w.sim.join('Amy');
  expect(w.run().find(({ to, message }) => to === AMY && message.type === 'houses')!.message).toEqual({ type: 'houses', houses: [{ ...house, left: expect.any(Number), yours: true, friend: false, friends: [], letting: { spots: 0, rent: 0, earned: 0 } }] });
});

test('nothing is lost when a house is refused', () => {
  const locked = village();
  for (const name of ['Ann', 'Bob']) locked.sim.join(name);
  locked.run();
  locked.sim.trade(ANN, { type: 'trade', id: BOB });
  locked.sim.trade(BOB, { type: 'trade', id: ANN });
  locked.run();
  locked.sim.trade(ANN, { type: 'offer', id: 1, amount: 1 });
  locked.run();
  expect(locked.build(ANN)).toBe('locked');
  expect(locked.build(ANN, {}, 11)).toBe('gone'); // which is Bob's
  expect(locked.build(ANN, {}, 2)).toBe('gone'); // which is no deed
  expect([locked.has(ANN, 'smalldeed'), locked.has(ANN, 'log'), locked.has(ANN, 'ingot'), locked.standing.size]).toEqual([1, 90, 45, 0]);
  const poor = village({ items: [...kit(ANN, 1).slice(0, 2), item(3, 'ingot', { amount: 19 }), item(4, 'ingot', { amount: 40, material: 'copper' })] });
  poor.sim.join('Ann');
  expect(poor.build(ANN)).toBe('materials');
  expect(poor.has(ANN, 'log')).toBe(90);
  const large = village({ items: kit(ANN, 1, 'mediumdeed') });
  large.sim.join('Ann');
  expect(large.build(ANN, { y: 58 })).toBeNull();
  expect([...large.standing.values()].map(({ size }) => size)).toEqual(['medium']);
  expect([large.has(ANN, 'log'), large.has(ANN, 'ingot')]).toEqual([10, 5]);
});

test('each rule for the place has its own reason', () => {
  const pasture = { ...lair(20, 60, 'sheep'), width: 12, height: 12 };
  const wolves = { ...lair(150, 20, 'wolf'), width: 4, height: 4, hunting: { ground: { x: 150, y: 20, width: 4, height: 20 }, deer: { ...lair(150, 34, 'deer'), width: 4, height: 4 } } };
  const map = testMap({
    size: 200, sources: [[100, 60, 'tree']], walls: [[110, 60, 1]], inn: { x: 60, y: 30, width: 6, height: 6 }, forester: { x: 90, y: 100 }, spawn: { x: 128, y: 128 },
    spawnAreas: [lair(60, 100, 'skeleton'), pasture, wolves],
    herbAreas: [{ herb: 'garlic', limit: 1, x: 20, y: 80, width: 12, height: 12 }],
  });
  const grass = { ...map, isGrass: ({ x, y }: Point) => !(x === 80 && y === 60) };
  const why = (x: number, y: number, { builder = { x: x + 3, y: y + 9 }, people = [], things = [], houses = [] }: { builder?: Point; people?: Point[]; things?: Point[]; houses?: [number, number][] } = {}) => {
    const land = new Land(grass);
    houses.forEach(([left, top], id) => land.put({ ...PRIVATE, id, x: left, y: top }));
    return whyNotBuild(land, { ...SITE, x, y }, builder, people, (tile) => things.some((thing) => thing.x === tile.x && thing.y === tile.y));
  };
  const cases: [Obstacle | null, Obstacle | null][] = [
    // One tile decides each time: the first may not, the second may.
    [why(60, 60, { builder: { x: 78, y: 60 } }), 'distant'], [why(60, 60, { builder: { x: 77, y: 60 } }), null],
    [why(75, 60), 'grass'], [why(74, 60), null], // a tile without grass
    [why(95, 60), 'grass'], [why(94, 60), 'narrow'], [why(93, 60), null], // a tree
    [why(105, 60), 'grass'], [why(104, 60), 'narrow'], [why(103, 60), null], // a wall
    [why(0, 160), 'narrow'], [why(1, 160), null], [why(194, 160), 'narrow'], [why(195, 160), 'grass'], // the edge of the world
    [why(60, 60, { houses: [[66, 60]] }), 'narrow'], [why(60, 60, { houses: [[67, 60]] }), null], [why(60, 60, { houses: [[65, 60]] }), 'grass'],
    [why(60, 43), 'town'], [why(60, 44), null], [why(77, 100), 'town'], [why(76, 100), null], [why(128, 115), 'town'], [why(128, 114), null],
    [why(60, 90), 'danger'], [why(60, 89), null], [why(140, 30), 'danger'], [why(139, 30), null], // the second only by the hunting ground
    [why(20, 80), null], [why(26, 80, { houses: [[19, 80]] }), 'herbs'],
    [why(20, 60), null], [why(26, 60, { houses: [[19, 60]] }), 'pasture'], [why(26, 60, { houses: [[13, 60]] }), null], [why(32, 60, { houses: [[25, 60]] }), null],
    [why(60, 60, { people: [{ x: 58, y: 60 }] }), 'people'], [why(60, 60, { people: [{ x: 57, y: 60 }] }), null],
    [why(60, 60, { things: [{ x: 65, y: 65 }] }), 'things'], [why(60, 60, { things: [{ x: 66, y: 65 }] }), null],
  ];
  expect(cases.map(([found]) => found)).toEqual(cases.map(([, expected]) => expected));
});

test('the server asks about people and things that nobody else mentions', () => {
  const w = village({ at: { [BOB]: { x: 58, y: 60 } }, items: [...kit(ANN, 1), item(9, 'ore', { owner: null, x: 83, y: 63, expires: 1e9 })] });
  for (const name of ['Ann', 'Bob']) w.sim.join(name);
  expect(w.build(ANN)).toBe('people');
  expect(w.build(ANN, { x: 61, y: 62 })).toBe('people'); // herself
  const elsewhere = village({ at: { [ANN]: { x: 82, y: 69 } }, items: [...kit(ANN, 1), item(9, 'ore', { owner: null, x: 83, y: 63, expires: 1e9 })] });
  elsewhere.sim.join('Ann');
  expect(elsewhere.build(ANN, { x: 80 })).toBe('things');
  expect(elsewhere.build(ANN, { x: 84 })).toBeNull();
});

test('on the real map, no tile is cut off by any number of houses, and every house can be entered', async () => {
  const map = await loadMap();
  const land = new Land(map);
  const start = tilesIn(map.spawn).find((tile) => map.isOpen(tile))!;
  const before = distancesTo(map, map.size, start);
  const at = (n: number) => Math.floor(Math.random() * n);
  for (let i = 0; i < 60_000; i++) {
    const size = at(4) ? 'small' : 'medium';
    const site: Site = { x: at(map.size), y: at(map.size), size, design: 'log', door: at(2) ? 'S' : 'E' };
    if (!whyNotBuild(land, site, site, [], () => false)) land.put({ ...PRIVATE, ...site, id: i });
  }
  expect(land.houses.size).toBeGreaterThan(80);
  const inside = new Set([...land.houses.values()].flatMap((house) => tilesIn(areaOf(house))).map(({ x, y }) => y * map.size + x));
  // With every door closed, or a way through somebody's house would count.
  const closed = { isOpen: (tile: Point) => land.isOpen(tile) && !inside.has(tile.y * map.size + tile.x), wallsAt: (tile: Point) => land.wallsAt(tile), stairsAt: (tile: Point) => land.stairsAt(tile) };
  const after = distancesTo(closed, map.size, start);
  expect([...before].filter((steps, i) => steps >= 0 && !inside.has(i) && after[i]! < 0)).toEqual([]);
  // Nobody can spend a house on a place without a way to it.
  expect([...land.houses.values()].filter((house) => { const { x, y } = doorstepOf(house); return after[y * map.size + x]! < 0; })).toEqual([]);
});

test('of two who confirm places that overlap, one gets the house and the other keeps everything', () => {
  const w = village();
  for (const name of ['Ann', 'Bob']) w.sim.join(name);
  w.run();
  w.sim.command(ANN, { type: 'build', id: 1, x: 60, y: 60, design: 'log', door: 'S' });
  w.sim.command(BOB, { type: 'build', id: 11, x: 64, y: 60, design: 'stone', door: 'E' });
  const refused = w.run().filter(({ message }) => message.type === 'refused');
  expect(refused).toEqual([{ to: BOB, message: { type: 'refused', reason: 'grass' } }]);
  expect(w.standing.size).toBe(1);
  expect([w.has(ANN, 'smalldeed'), w.has(ANN, 'log'), w.has(BOB, 'smalldeed'), w.has(BOB, 'log'), w.has(BOB, 'ingot')]).toEqual([0, 40, 1, 90, 45]);
});

test('an account has one house, whichever of its characters built it', () => {
  const w = village({ items: [...kit(ANN, 1), item(4, 'smalldeed'), ...kit(AMY, 21)], houses: [PRIVATE], at: { [AMY]: { x: 62, y: 80 } } });
  w.sim.join('Ann');
  expect(w.build(ANN, { x: 70 })).toBe('housed');
  w.sim.disconnect(ANN);
  w.run(200_000);
  w.sim.join('Amy');
  expect(w.build(AMY, { x: 70 })).toBe('housed');
  expect(w.ask(AMY, { type: 'demolish' })).toBe('far');
  expect([w.has(ANN, 'smalldeed'), w.has(AMY, 'smalldeed'), w.standing.size]).toEqual([2, 1, 1]);
});

test('the door of a private house lets in the characters of its account, dead or alive, and nobody else', () => {
  const at = { [ANN]: DOORSTEP, [BOB]: DOORSTEP, [AMY]: DOORSTEP };
  for (const health of [undefined, { [ANN]: 0, [BOB]: 0, [AMY]: 0 }]) {
    for (const [name, id, enters] of [['Ann', ANN, true], ['Amy', AMY, true], ['Bob', BOB, false]] as const) {
      const w = village({ houses: [PRIVATE], at, health, items: [] }); // or they are too heavy to walk
      w.sim.join(name);
      expect([name, w.step(id, UP)]).toEqual([name, enters]);
      if (enters) expect(w.step(id, DOWN)).toBe(true);
      const open = village({ houses: [{ ...PRIVATE, open: true }], at, health, items: [] });
      open.sim.join(name);
      expect([open.step(id, UP), open.step(id, DOWN)]).toEqual([true, true]);
    }
  }
});

test('nobody reaches through a closed door, neither to take nor to put', () => {
  const inside = { ...DOORSTEP, y: DOORSTEP.y - 1 };
  const w = village({ houses: [PRIVATE], at: { [ANN]: DOORSTEP, [BOB]: DOORSTEP }, items: [...kit(BOB, 11), item(30, 'sword', { owner: null, ...inside, expires: 1e9 })] });
  for (const name of ['Ann', 'Bob']) w.sim.join(name);
  w.run();
  const refusals = () => w.run().flatMap(({ to, message }) => (message.type === 'refused' ? [[to, message.reason]] : []));
  w.sim.move(BOB, 30, 1, { in: 'pack', at: null });
  expect(refusals()).toEqual([[BOB, 'far']]);
  w.sim.move(BOB, 12, 1, { in: 'ground', ...inside });
  expect(refusals()).toEqual([[BOB, 'far']]);
  w.sim.move(ANN, 30, 1, { in: 'pack', at: null });
  expect(refusals()).toEqual([]);
  expect(w.has(ANN, 'sword')).toBe(1);
});

test('whoever may no longer be inside stands before the door, now or on return, and can walk on', () => {
  const inside = { x: 63, y: 62 };
  const w = village({ houses: [{ ...PRIVATE, open: true }], at: { [ANN]: DOORSTEP, [BOB]: inside }, items: [] });
  for (const name of ['Ann', 'Bob']) w.sim.join(name);
  w.run();
  w.sim.command(ANN, { type: 'house', open: false });
  const told = w.run();
  for (const { to, message } of told) if (message.type === 'correct') w.epochs.set(to, message.epoch);
  expect(told.filter(({ to }) => to === BOB).map(({ message }) => message.type)).toEqual(['houses', 'correct', 'putOut']);
  expect(told.filter(({ to }) => to === ANN).map(({ message }) => message.type)).toEqual(['houses', 'leave', 'enter']);
  expect(w.placeOf(BOB)).toEqual(DOORSTEP);
  expect([w.step(BOB, UP), w.step(BOB, DOWN)]).toEqual([false, true]);

  const back = village({ houses: [PRIVATE], at: { [ANN]: inside, [BOB]: inside } });
  for (const name of ['Ann', 'Bob']) back.sim.join(name);
  back.run();
  expect([back.placeOf(ANN), back.placeOf(BOB)]).toEqual([inside, DOORSTEP]);
});

test('only the owner, at the house, names it, opens it and takes it down for half of the materials', () => {
  const w = village({ houses: [PRIVATE], at: { [ANN]: { x: 62, y: 80 }, [AMY]: DOORSTEP }, items: [] });
  for (const name of ['Ann', 'Bob', 'Amy']) w.sim.join(name);
  for (const message of [{ type: 'house', name: 'Mine' }, { type: 'house', open: true }, { type: 'demolish' }] as const) {
    expect([w.ask(ANN, message), w.ask(BOB, message)]).toEqual(['far', 'homeless']);
  }
  expect([...w.standing.values()]).toEqual([PRIVATE]);
  expect(w.ask(AMY, { type: 'house', name: 'The Old Oak' })).toBeNull();
  expect(w.ask(AMY, { type: 'house', open: true })).toBeNull();
  expect([...w.standing.values()]).toEqual([{ ...PRIVATE, name: 'The Old Oak', open: true, friends: [] }]);
  w.sim.rename(ANN, 'Anna');
  w.run();
  expect(w.standing.get(5)!.builder).toBe('Anna');
  expect(w.ask(AMY, { type: 'demolish' })).toBeNull();
  expect([w.standing.size, w.has(AMY, 'log'), w.has(AMY, 'ingot')]).toEqual([0, 25, 10]);
  expect(w.ask(AMY, { type: 'demolish' })).toBe('homeless');
  expect(Object.values(HOUSE_NEEDS).flat().every(({ amount }) => amount % 2 === 0)).toBe(true);
});

test('nobody strikes or shoots into a house or out of it', () => {
  const monster = { x: DOORSTEP.x, y: DOORSTEP.y };
  const fight = (tile: Point, kind: ItemKind) => {
    const w = village({
      map: testMap({ spawnAreas: [lair(monster.x, monster.y)] }), houses: [{ ...PRIVATE, open: true }], at: { [ANN]: tile },
      items: [item(1, kind, { slot: 'right' }), item(2, 'arrow', { amount: 50 })], health: { [ANN]: 60 },
    });
    w.sim.join('Ann');
    w.run();
    w.sim.command(ANN, { type: 'attack', id: FOE });
    return w.run(6_000).filter(({ message }) => message.type === 'swing').length;
  };
  const doorway = { x: monster.x, y: monster.y - 1 };
  expect([fight(doorway, 'sword'), fight(doorway, 'bow'), fight({ x: monster.x, y: monster.y - 4 }, 'bow')]).toEqual([0, 0, 0]);
  expect(fight({ x: monster.x, y: monster.y + 1 }, 'sword')).toBeGreaterThan(0);
});

test('a map that puts something on or around a house is refused with its name', () => {
  const start = (x: number) => new Simulation({ random: Math.random, map: testMap({ sources: [[x, 62, 'tree']] }), houses: [PRIVATE] });
  for (const x of [62, 59]) expect(() => start(x)).toThrow('"Nook" of Ann');
  expect(() => start(58)).not.toThrow();
});

test('messages about houses are checked completely', () => {
  const read = (message: object) => parseClientMessage(JSON.stringify(message));
  const build = { type: 'build', id: 1, x: 2, y: 3, design: 'log', door: 'S' };
  expect(read(build)).toEqual(build);
  for (const change of [{ id: 0 }, { x: -1 }, { y: 1.5 }, { design: 'toString' }, { design: 3 }, { door: 'N' }]) expect(read({ ...build, ...change })).toBeNull();
  expect(read({ type: 'house', name: 'The Old Oak', account: 3 })).toEqual({ type: 'house', name: 'The Old Oak' });
  expect(read({ type: 'house', open: false })).toEqual({ type: 'house', open: false });
  for (const change of [{ name: '' }, { name: ' x' }, { name: 'a\nb' }, { name: 'x'.repeat(31) }, { name: 3 }, { open: 1 }]) expect(read({ type: 'house', ...change })).toBeNull();
  const view: HouseView = { ...SITE, id: 1, name: 'x', builder: 'y', open: true, left: 0, yours: false, friend: false };
  expect(contains(areaOf(view), SITE)).toBe(true);
});
