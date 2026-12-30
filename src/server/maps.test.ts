import { describe, expect, test } from 'vitest';
import { recipeOf } from '../shared/crafting.ts';
import { DIG_MS, DRAWN, DRAW_MS, NEAR_DIGGER, TREASURES, TREASURE_MS, type Chart } from '../shared/charts.ts';
import { itemLabel, type ItemKind } from '../shared/items.ts';
import { CHEST_LOCKS, CHEST_PICK_MS } from '../shared/locks.ts';
import { parseClientMessage } from '../shared/protocol.ts';
import { SELLS, offerFor, priceOf } from '../shared/shop.ts';
import { gearOf } from '../shared/templates.ts';
import type { Direction, Point } from '../shared/tiles.ts';
import { tilesIn } from '../shared/world-map.ts';
import { canStep, distance } from '../shared/world.ts';
import { loadMap } from './load-map.ts';
import { lootOf, treasureLoot } from './monsters.ts';
import { TICK_MS } from './simulation.ts';
import { ANN, BOB, fightWorld, item, told } from './test-fights.ts';
import { TreasureLand } from './treasure-land.ts';

const PEN = 50, PAPER = 51, MAP = 52, SPADE = 53, PICKS = 54;
const HERE = { x: 128, y: 128 };
const chart = (cross: Point = HERE): Chart => ({ x: 100, y: 100, size: 64, of: 'Fallowmead', cross });
const read = (kind: ItemKind = 'fadedmap', change = {}) => item(MAP, kind, { chart: chart(), ...change });

const world = ({ skill = 1_000, items = [], ...options }: NonNullable<Parameters<typeof fightWorld>[0]> & { skill?: number } = {}) => fightWorld({
  random: () => 0.5, ...options, items: items as never, map: { spawnAreas: [], spawn: HERE, ...options.map },
  change: (all) => {
    for (const one of all) Object.assign(one.skills, { cartography: skill, lockpicking: 1_000 });
    options.change?.(all);
  },
});
type World = ReturnType<typeof world>;
const all = (w: World, kind: ItemKind) => [...w.known.values()].filter((one) => one.kind === kind);
const why = (messages: ReturnType<World['run']>, id = ANN) => told(messages, id, 'rest').filter((one) => one.id === id).map(({ reason }) => reason);

describe('drawing', () => {
  const kit = (paper = 3) => [item(PEN, 'pen', { durability: 150, maximum: 150 }), item(PAPER, 'paper', { amount: paper })];
  const draw = (w: World, on = PAPER, size: keyof typeof DRAWN = 'local') => w.do(ANN, { type: 'draw', id: PEN, on, size });

  test('paper becomes a map of the land around, and that is the end of it', () => {
    const w = world({ items: kit() });
    draw(w);
    const messages = w.run(3 * DRAW_MS);
    expect(told(messages, ANN, 'charted')).toEqual([{ type: 'charted', how: 'drawn', success: true }]);
    expect(all(w, 'map')).toMatchObject([{ owner: ANN, chart: { x: 104, y: 104, size: 48, of: 'the wilds' } }]);
    expect([w.count('paper'), w.known.get(PEN)!.durability]).toEqual([2, 149]);
    expect(why(messages)).toEqual([undefined]);
  });

  test('failures spoil paper until one works or none is left', () => {
    const w = world({ items: kit(2) });
    w.sim['useSkill'] = () => false;
    draw(w);
    const messages = w.run(4 * DRAW_MS);
    expect(told(messages, ANN, 'charted')).toHaveLength(2);
    expect(why(messages)).toEqual(['paper']);
    expect([w.count('paper'), w.count('map'), w.known.get(PEN)!.durability]).toEqual([0, 0, 148]);
  });

  test('drawing over a map takes no paper and goes on, with a new sheet after a failure', () => {
    const w = world({ items: [...kit(), item(MAP, 'map', { chart: { x: 0, y: 0, size: 112, of: 'afar' } })] });
    const results = [true, true, false, true, true];
    w.sim['useSkill'] = () => results.shift()!;
    draw(w, MAP);
    w.run(2 * DRAW_MS + 100);
    expect([w.count('paper'), w.count('map')]).toEqual([3, 1]);
    expect(w.known.get(MAP)!.chart).toEqual({ x: 104, y: 104, size: 48, of: 'the wilds' });
    w.run(DRAW_MS);
    expect([w.count('paper'), w.count('map')]).toEqual([3, 0]);
    w.run(2 * DRAW_MS);
    expect([w.count('paper'), w.count('map'), w.known.get(PEN)!.durability]).toEqual([2, 1, 145]);
  });

  test('a pen that breaks still leaves the map it drew', () => {
    const w = world({ items: [item(PEN, 'pen', { durability: 1, maximum: 150 }), item(MAP, 'map', { chart: chart() }), item(PAPER, 'paper')] });
    draw(w, MAP);
    const messages = w.run(3 * DRAW_MS);
    expect(told(messages, ANN, 'charted')).toHaveLength(1);
    expect([w.known.has(PEN), w.count('map'), w.count('paper'), w.known.get(MAP)!.chart!.size]).toEqual([false, 1, 1, 48]);
    expect(why(messages)).toHaveLength(1);
  });

  test('a map stays within the land', () => {
    const w = world({ items: kit(), change: ([ann]) => { Object.assign(ann!, { x: 2, y: 250 }); } });
    draw(w, PAPER, 'region');
    w.run(DRAW_MS + 100);
    expect(all(w, 'map')).toMatchObject([{ chart: { x: 0, y: 144, size: 112 } }]);
  });

  test('it takes the skill, a pen, a sheet and the open sky', () => {
    const reason = (w: World, on?: number, size?: 'region') => { draw(w, on, size); return why(w.run()); };
    expect(reason(world({ items: kit(), skill: 299 }), PAPER, 'region')).toEqual(['skill']);
    expect(reason(world({ items: [...kit(), read()] }), MAP)).toEqual(['sheet']);
    expect(reason(world({ items: [kit()[0]!] }))).toEqual(['paper']);
    expect(reason(world({ items: [item(PEN, 'dagger'), kit()[1]!] }))).toEqual(['tool']);
    // A room that only stairs lead to.
    const walls = tilesIn({ x: 9, y: 9, width: 5, height: 5 }).filter(({ x, y }) => x === 9 || y === 9 || x === 13 || y === 13).map(({ x, y }): [number, number] => [x, y]);
    expect(reason(world({ items: kit(), map: { blocked: walls, stairs: [[{ x: 10, y: 10 }, { x: 140, y: 128 }], [{ x: 141, y: 128 }, { x: 11, y: 10 }]] }, change: ([ann]) => { Object.assign(ann!, { x: 11, y: 11 }); } }))).toEqual(['underground']);
  });
});

describe('reading', () => {
  test('goes on until it works, then anyone who carries the map sees where it leads', () => {
    const w = world({ items: [item(MAP, 'fadedmap')] });
    const results = [false, true];
    w.sim['useSkill'] = () => results.shift()!;
    w.do(ANN, { type: 'look', id: MAP });
    const messages = w.run(3 * DRAW_MS);
    expect(told(messages, ANN, 'charted')).toEqual([{ type: 'charted', how: 'read', success: false }, { type: 'charted', how: 'read', success: true }]);
    const [shown] = told(messages, ANN, 'chart');
    expect(shown).toMatchObject({ id: MAP, kind: 'fadedmap', chart: { size: 64, cross: expect.anything() } });
    expect(w.known.get(MAP)!.chart).toEqual(shown!.chart);
    const { x, y, cross } = shown!.chart;
    expect(distance(HERE, cross!)).toBeGreaterThanOrEqual(40);
    for (const inside of [cross!.x - x, cross!.y - y]) expect([inside >= 0, inside < 64]).toEqual([true, true]);
  });

  test('takes the skill in the spec', () => {
    for (const [kind, skill] of [['fadedmap', 199], ['ancientmap', 499]] as const) {
      const tried = (points: number) => {
        const w = world({ items: [item(MAP, kind)], skill: points });
        w.do(ANN, { type: 'look', id: MAP });
        return why(w.run());
      };
      expect([tried(skill), tried(skill + 1)]).toEqual([['unreadable'], []]);
    }
  });

  test('nobody is told what is on a map that they do not carry, not even its thief with a changed page', () => {
    const w = world({ items: [read('fadedmap', { owner: null, x: 129, y: 128, expires: 1e9 })] });
    expect(JSON.stringify(w.first)).toContain('"chart":{"size":64}');
    expect(JSON.stringify(w.first)).not.toContain('cross');
    w.do(BOB, { type: 'look', id: MAP });
    const messages = w.run();
    expect(told(messages, BOB, 'chart')).toEqual([]);
    expect(told(messages, BOB, 'refused')).toMatchObject([{ reason: 'gone' }]);
    w.sim.move(BOB, MAP, 1, { in: 'pack', at: null });
    w.do(BOB, { type: 'look', id: MAP });
    expect(told(w.run(), BOB, 'chart')).toMatchObject([{ chart: chart() }]);
  });

  test('a house over the cross moves it to the nearest free place when the map is opened', () => {
    const cross = { x: 200, y: 128 };
    const w = world({ items: [read('fadedmap', { chart: { ...chart(cross), x: 150 } })] });
    const site = { x: 198, y: 126, size: 'small', design: 'log', door: 'S' } as const;
    w.sim.putUp({ ...site, name: 'Home', builder: 'Bob', account: null, open: false, paid: 1e12 });
    w.do(ANN, { type: 'look', id: MAP });
    const [shown] = told(w.run(), ANN, 'chart');
    expect(shown!.chart.cross).not.toEqual(cross);
    expect(distance(shown!.chart.cross!, cross)).toBeLessThan(8);
    expect(w.known.get(MAP)!.chart).toEqual(shown!.chart);
  });
});

describe('digging', () => {
  const tools = [item(SPADE, 'pickaxe', { durability: 150, maximum: 150 }), item(PICKS, 'lockpick', { amount: 5 }), item(PICKS + 1, 'lockpick', { amount: 5, owner: BOB })];
  const hunt = (kind: ItemKind = 'fadedmap', options: Parameters<typeof world>[0] = {}) => {
    const w = world({ ...options, items: [read(kind), ...tools, ...(options?.items ?? [])] as never });
    return w;
  };
  const dig = (w: World, at: Point = HERE) => w.sim.use(ANN, SPADE, at);
  const chestOf = (messages: ReturnType<World['run']>, id = ANN) => told(messages, id, 'items').flatMap(({ items }) => items).find((one) => one.kind === 'treasurechest');
  const guards = (w: World) => [...w.sim['monsters'].present.values()];
  /** Digs, and lets the guardians vanish. */
  const unearth = (w: World) => {
    dig(w);
    const chest = chestOf(w.run(DIG_MS + 100))!;
    for (const guard of guards(w)) w.sim['monsters'].dismiss(guard);
    return chest.id;
  };
  const pick = (w: World, lock: number, id = ANN) => w.do(id, { type: 'pick', id: PICKS + id - ANN, lock });

  test.each([['fadedmap', ['alchemist', 'skeleton', 'skeleton', 'skeleton']], ['ancientmap', ['alchemist', 'alchemist', 'knight', 'knight']]] as const)('at the cross of a %s a chest comes up, with guardians that go for whoever dug', (kind, kinds) => {
    const w = hunt(kind);
    dig(w, { x: 129, y: 129 });
    expect(chestOf(w.run(DIG_MS - 2 * TICK_MS))).toBeUndefined();
    const messages = w.run(3 * TICK_MS);
    expect(told(messages, ANN, 'dug')).toEqual([{ type: 'dug', result: 'chest' }]);
    expect(chestOf(messages, BOB)).toMatchObject({ place: { in: 'ground', ...HERE } });
    expect(guards(w).map((one) => one.kind).sort()).toEqual(kinds);
    for (const guard of guards(w)) {
      expect(guard.target?.id).toBe(ANN);
      expect(distance(guard.tile, HERE)).toBeLessThanOrEqual(4);
    }
    expect(w.known.has(MAP)).toBe(true);
  });

  test('anywhere else there is nothing, and without a read map a pickaxe is only for rocks', () => {
    const away = hunt('fadedmap', { items: [] });
    away.known.set(MAP, away.known.get(MAP)!);
    away.sim['items'].setChart(away.sim['items'].get(MAP)!, chart({ x: 131, y: 128 }));
    dig(away);
    expect(told(away.run(DIG_MS + 100), ANN, 'dug')).toEqual([{ type: 'dug', result: 'nothing' }]);
    dig(away, { x: 129, y: 128 });
    expect(told(away.run(DIG_MS + 100), ANN, 'dug')).toEqual([{ type: 'dug', result: 'chest' }]);
    const without = world({ items: [item(MAP, 'fadedmap'), ...tools] });
    dig(without);
    expect(why(without.run())).toEqual(['target']);
    const far = hunt();
    dig(far, { x: 135, y: 128 });
    expect(why(far.run())).toEqual(['far']);
  });

  test('guardians give whoever dug a second before they strike', () => {
    const w = hunt('ancientmap');
    dig(w);
    const early = w.run(DIG_MS + 900);
    expect(told(early, ANN, 'dug')).toHaveLength(1);
    expect(told(early, ANN, 'swing')).toEqual([]);
    expect(told(w.run(1_000), ANN, 'swing').length).toBeGreaterThan(0);
  });

  test('guardians carry nothing, and nothing takes their place', () => {
    const w = hunt();
    dig(w);
    w.run(DIG_MS + 100);
    for (const guard of guards(w)) w.sim['wound'](guard, w.sim['present'].get(ANN)!, guard.health);
    w.run();
    expect([w.corpses().length, w.count('gold')]).toEqual([4, 0]);
    w.run(4 * 60_000);
    expect(guards(w)).toEqual([]);
  });

  test('what is in it goes to whoever dug, also when someone else picks the lock, and uses up the map', () => {
    const w = hunt('ancientmap');
    pick(w, unearth(w), BOB);
    const messages = w.run(CHEST_PICK_MS + 100);
    const [found] = told(messages, ANN, 'chest');
    const [least, most] = TREASURES.ancientmap.gold;
    expect(w.count('gold', ANN)).toBeGreaterThanOrEqual(least);
    expect(w.count('gold', ANN)).toBeLessThanOrEqual(most);
    expect(w.gold).toBe(w.count('gold'));
    expect(found!.contents.map(({ properties }) => properties !== undefined)).toEqual([false, false, false, false, true]);
    expect(told(messages, BOB, 'chest')).toEqual([{ ...found, to: 'Ann' }]);
    expect([w.count('gold', BOB), w.known.has(MAP), all(w, 'treasurechest').length]).toEqual([0, false, 0]);
    expect(why(messages, BOB)).toEqual([undefined]);
  });

  test('two who open it in the same tick open it once', () => {
    const w = hunt();
    const chest = unearth(w);
    pick(w, chest);
    pick(w, chest, BOB);
    const messages = w.run(2 * CHEST_PICK_MS + 200);
    expect(told(messages, ANN, 'chest')).toHaveLength(1);
    expect(w.count('gold')).toBeLessThanOrEqual(TREASURES.fadedmap.gold[1]);
    expect(w.gold).toBe(w.count('gold'));
    expect(why(messages, BOB)).toHaveLength(1);
  });

  test('with two crosses in the same place, each map gives its own chest', () => {
    const w = hunt('fadedmap', { items: [read('ancientmap', { id: MAP + 100 })] });
    const first = unearth(w);
    w.sim['setHealth'](w.sim['present'].get(ANN)!, 1_000);
    const second = unearth(w);
    expect(second).not.toBe(first);
    dig(w);
    expect(why(w.run())).toEqual(['dugUp']);
    pick(w, second);
    w.run(CHEST_PICK_MS + 100);
    expect([w.count('fadedmap'), w.count('ancientmap')]).toEqual([1, 0]);
    pick(w, first);
    w.run(CHEST_PICK_MS + 100);
    expect([w.count('fadedmap'), w.count('gold') >= 800]).toEqual([0, true]);
  });

  test('an attempt ends when the digger leaves the world', () => {
    const w = hunt();
    const chest = unearth(w);
    pick(w, chest, BOB);
    w.run(1_000);
    w.sim['vanish'](w.sim['present'].get(ANN)!);
    const messages = w.run(CHEST_PICK_MS);
    expect(why(messages, BOB)).toEqual(['digger']);
    expect([w.known.has(MAP), w.count('gold')]).toEqual([true, 0]);
  });

  test('the chest stays shut without its digger, alive and near, with the map', () => {
    const attempt = (spoil: (w: World) => void, id = BOB) => {
      const w = hunt();
      const chest = unearth(w);
      w.run();
      spoil(w);
      pick(w, chest, id);
      return why(w.run(), id);
    };
    const ann = (w: World) => w.sim['present'].get(ANN)!;
    expect(attempt(() => {})).toEqual([]);
    expect(attempt((w) => w.sim['jump'](ann(w), { x: HERE.x + NEAR_DIGGER, y: 128 }))).toEqual([]);
    expect(attempt((w) => w.sim['jump'](ann(w), { x: HERE.x + NEAR_DIGGER + 1, y: 128 }))).toEqual(['digger']);
    expect(attempt((w) => { w.sim['setHealth'](ann(w), 0); w.sim['die'](ann(w)); })).toEqual(['digger']);
    expect(attempt((w) => { w.sim.move(ANN, MAP, 1, { in: 'ground', x: 129, y: 128 }); w.run(); })).toEqual(['mapless']);
    expect(attempt((w) => { w.sim['present'].get(BOB)!.skills.lockpicking = CHEST_LOCKS.strong.task.from * 10 - 1; })).toEqual(['tooHard']);
    expect(attempt((w) => w.sim['jump'](w.sim['present'].get(BOB)!, { x: 130, y: 128 }))).toEqual(['far']);
  });

  test('nobody opens it while hunted, and a blow ends an attempt', () => {
    const w = hunt();
    dig(w);
    const { id } = chestOf(w.run(DIG_MS + 100))!;
    pick(w, id);
    expect(why(w.run())).toContain('hunted');
    for (const guard of guards(w)) w.sim['monsters'].dismiss(guard);
    pick(w, id);
    w.run();
    w.sim['hurt'](w.sim['present'].get(ANN)!, 1);
    expect(why(w.run())).toEqual(['hurt']);
  });

  test('it is gone after a quarter of an hour, guardians too, and the map digs it up again', () => {
    const w = hunt();
    dig(w);
    w.run(DIG_MS + 100);
    w.sim['setHealth'](w.sim['present'].get(ANN)!, 1_000);
    w.sim['jump'](w.sim['present'].get(ANN)!, { x: 100, y: 100 });
    dig(w, { x: 100, y: 100 });
    w.run();
    const messages = w.run(TREASURE_MS);
    expect(told(messages, ANN, 'dug')).toContainEqual({ type: 'dug', result: 'gone' });
    expect([all(w, 'treasurechest').length, guards(w).length, w.known.has(MAP)]).toEqual([0, 0, true]);
    w.sim['jump'](w.sim['present'].get(ANN)!, HERE);
    dig(w);
    expect(told(w.run(DIG_MS + 100), ANN, 'dug')).toEqual([{ type: 'dug', result: 'chest' }]);
    dig(w);
    expect(why(w.run())).toContain('dugUp');
  });

  test('nobody can take the chest or put it anywhere, and it is not saved', () => {
    const w = hunt();
    const chest = unearth(w);
    w.sim.move(ANN, chest, 1, { in: 'pack', at: null });
    expect(told(w.run(), ANN, 'refused')).toMatchObject([{ reason: 'fixed' }]);
    expect(w.known.has(chest)).toBe(false);
  });
});

test('every place that treasure can lie in on the real map can be reached and dug', async () => {
  const map = await loadMap();
  const started = performance.now();
  const land = new TreasureLand(map);
  console.log(`Finding ${land.spots.length} places for treasure took ${Math.round(performance.now() - started)} ms`);
  expect(land.spots.length).toBeGreaterThan(20_000);
  for (const spot of land.spots) {
    if (map.buildingAt(spot) || ![0, 1, 2, 3, 4, 5, 6, 7].every((direction) => canStep(map, spot, direction as Direction))) throw new Error(`Nobody can dig at ${spot.x}, ${spot.y}`);
  }
  // All that have a name, and what lies between them.
  expect(new Set(land.spots.map((spot) => land.regionAt(spot))).size).toBe(9);
  expect(land.spots.some((spot) => land.regionAt(spot) === 'Kingsrest Crypt')).toBe(false);
});

test('maps are found as often as the spec says, and chests hold what it says', () => {
  const share = (kind: Parameters<typeof lootOf>[0], map: ItemKind) => {
    const n = 40_000;
    return Array.from({ length: n }, () => lootOf(kind, Math.random)).filter((loot) => loot.some((one) => one.kind === map)).length / n;
  };
  expect(share('skeleton', 'fadedmap')).toBeCloseTo(0.01, 2);
  expect(share('alchemist', 'fadedmap')).toBeCloseTo(0.04, 2);
  expect(share('knight', 'ancientmap')).toBeCloseTo(0.02, 2);
  expect(share('lich', 'ancientmap')).toBe(1);
  expect(share('bear', 'fadedmap')).toBe(0);
  for (const [kind, piles] of [['fadedmap', 1], ['ancientmap', 3]] as const) {
    const [least, most] = TREASURES[kind].gold;
    for (let i = 0; i < 500; i++) {
      const loot = treasureLoot(kind, Math.random);
      expect(loot.filter((one) => one.material)).toHaveLength(piles);
      const { amount } = loot.find((one) => one.kind === 'gold')!;
      expect([amount >= least, amount <= most]).toEqual([true, true]);
    }
  }
});

test('names, prices, recipes and gear are those in the spec', () => {
  expect(recipeOf('pen')).toMatchObject({ skill: 'tinkering', materials: { ingot: 1, feather: 1 }, task: { from: 15, sure: 65 } });
  expect([SELLS.pen, priceOf('paper', 10)]).toEqual([20, 5]);
  for (const kind of ['pen', 'paper', 'map', 'fadedmap', 'ancientmap'] as const) expect(offerFor({ kind })).toBeNull();
  expect(gearOf({ cartography: 50 })).toEqual([['gold', 100], ['pen', 1], ['paper', 20]]);
  expect(itemLabel({ kind: 'fadedmap', amount: 1 })).toBe('faded map');
  expect(itemLabel({ kind: 'fadedmap', amount: 1, chart: { size: 64 } })).toBe('faded map, read');
  expect(itemLabel({ kind: 'map', amount: 1, chart: { size: 112, of: 'Emberwood' } })).toBe('region map of Emberwood');
});

test('only whole ids and known sizes are understood', () => {
  const parse = (message: object) => parseClientMessage(JSON.stringify(message));
  expect(parse({ type: 'look', id: 3 })).toEqual({ type: 'look', id: 3 });
  expect(parse({ type: 'draw', id: 3, on: 4, size: 'region' })).toEqual({ type: 'draw', id: 3, on: 4, size: 'region' });
  for (const bad of [{ type: 'look' }, { type: 'look', id: -1 }, { type: 'draw', id: 3, on: 4 }, { type: 'draw', id: 3, on: 4, size: 'toString' }, { type: 'draw', id: 3, size: 'local' }]) expect(parse(bad)).toBeNull();
});
