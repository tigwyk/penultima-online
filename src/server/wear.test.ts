import { expect, test } from 'vitest';
import { CRAFT_MS, RECIPES, repairCost } from '../shared/crafting.ts';
import { GATHER_MS } from '../shared/gathering.ts';
import type { ItemKind } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { ItemRecord } from './items.ts';
import { Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';

const ANVIL = { x: 130, y: 128 };
const BENCH = { x: 128, y: 126 };
/** Around (128, 128). */
const ROCKS = [[127, 127], [129, 127], [127, 129], [129, 129], [126, 126], [130, 126], [126, 130], [130, 130]] as const;
/** Enough that these never matter here. */
const LASTING = { durability: 1e6, maximum: 1e6 };
const { loss: LOSS, amount: INGOTS } = repairCost('pickaxe');

const item = (id: number, kind: ItemKind, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id, kind, amount: 1, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null,
  maker: null, durability: null, maximum: null, material: null, ...change,
});

/** Ann, between rocks and an anvil. Every attempt succeeds unless `random` says otherwise. */
function world(things: ItemRecord[], { skill = 500, random = (): number => 0 } = {}) {
  const items = [...things, item(900, 'hammer', LASTING), item(901, 'tinkertools', LASTING)];
  const ann = character(1, 'Ann');
  Object.assign(ann.skills, { blacksmithing: skill, tinkering: skill, mining: skill });
  ann.attributes.strength = 100;
  const sim = new Simulation({
    random, characters: [ann], items,
    map: testMap({ sources: [[ANVIL.x, ANVIL.y, 'anvil'], [BENCH.x, BENCH.y, 'workbench'], ...ROCKS.map(([x, y]) => [x, y, 'rock'] as [number, number, 'rock'])] }),
  });
  sim.join('Ann');
  let now = 0;
  const run = (ms: number): ServerMessage[] => {
    const messages: Outgoing[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    return messages.map(({ message }) => message);
  };
  run(TICK_MS);
  const known = new Map(items.map((record) => [record.id, record]));
  const all = () => {
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    return known;
  };
  const count = (kind: ItemKind) => [...all().values()].filter((record) => record.kind === kind)
    .reduce((sum, { amount }) => sum + amount, 0);
  const mine = (rock = 0) => sim.use(1, 1, { x: ROCKS[rock]![0], y: ROCKS[rock]![1] });
  const repair = (id = 1, at = BENCH) => {
    sim.repair(1, id, at);
    return run(CRAFT_MS + TICK_MS);
  };
  return { sim, run, all, count, mine, repair };
}

const ofType = (messages: ServerMessage[], ...types: ServerMessage['type'][]) =>
  messages.filter(({ type }) => types.includes(type));
const reasons = (messages: ServerMessage[]) =>
  messages.flatMap((m) => (m.type === 'rest' ? [m.reason] : []));

test('every attempt wears the tool, also a failed one, and nothing else', () => {
  for (const random of [() => 0, () => 0.99]) {
    const { run, all, mine } = world([item(1, 'pickaxe'), item(2, 'axe')], { random });
    mine();
    run(3 * GATHER_MS + TICK_MS);
    expect(all().get(1)).toMatchObject({ durability: 147, maximum: 150 });
    expect(all().get(2)!.durability ?? 150).toBe(150);
  }
});

test('the owner is warned once, and the tool that breaks still hands over its last result once', () => {
  const { run, all, count, mine } = world([item(1, 'pickaxe', { durability: 17, maximum: 150 })]);
  const messages: ServerMessage[] = [];
  const broken = () => messages.findIndex((m) => m.type === 'wear' && m.broken);
  for (let rock = 0; rock < ROCKS.length && broken() < 0; rock++) {
    mine(rock);
    messages.push(...run(7 * GATHER_MS));
  }
  mine();
  messages.push(...run(GATHER_MS));
  expect(ofType(messages, 'wear')).toEqual([
    { type: 'wear', kind: 'pickaxe', broken: false }, { type: 'wear', kind: 'pickaxe', broken: true },
  ]);
  expect(reasons(messages.slice(broken()))).toEqual([undefined, 'tool']); // it stops, and cannot begin again
  expect(all().has(1)).toBe(false);
  expect(count('ore')).toBe(17);
});

test('a repair restores a tool to a maximum that is lower for good', () => {
  const { repair, all, count } = world([item(1, 'pickaxe', { durability: 5, maximum: 150 }), item(2, 'ingot', { amount: 9 })]);
  expect(ofType(repair(), 'repaired', 'rest')).toEqual([
    { type: 'repaired', kind: 'pickaxe', success: true }, { type: 'rest', id: 1 },
  ]);
  expect(all().get(1)).toMatchObject({ durability: 150 - LOSS, maximum: 150 - LOSS });
  expect(count('ingot')).toBe(9 - INGOTS);
});

test('a failed repair restores nothing and costs twice as much of the maximum', () => {
  const { repair, all, count } = world(
    [item(1, 'pickaxe', { durability: 50, maximum: 150 }), item(2, 'ingot', { amount: 9 })],
    { skill: 400, random: () => 0.99 },
  );
  expect(ofType(repair(), 'repaired')).toEqual([{ type: 'repaired', kind: 'pickaxe', success: false }]);
  expect(all().get(1)).toMatchObject({ durability: 50, maximum: 150 - 2 * LOSS });
  expect(ofType(repair(), 'wear')).toEqual([]);
  expect(all().get(1)).toBeDefined();
  // 30 are left of the maximum, so that is the end of repairs.
  expect(reasons(repair())).toEqual(['spent']);
  expect(count('ingot')).toBe(9 - 2 * INGOTS);
});

test('a repair is refused when it would do no good or is not possible', () => {
  const worn = { durability: 50, maximum: 150 };
  const { sim, run, repair, all } = world([
    item(1, 'pickaxe', { durability: 150 - LOSS, maximum: 150 }), item(2, 'bag'), item(3, 'log'),
    item(4, 'sword', { ...worn, slot: 'right' }), item(5, 'platetunic', { durability: 9, maximum: 200 }),
    item(6, 'axe', { ...worn, owner: null, x: 128, y: 128, expires: 1e9 }), item(7, 'ingot', { amount: 2 }),
  ], { skill: 400 });
  expect(reasons(repair(1))).toEqual(['whole']);
  expect(reasons(repair(2))).toEqual(['unrepairable']);
  expect(reasons(repair(3))).toEqual(['unrepairable']);
  expect(reasons(repair(4, ANVIL))).toEqual(['materials']);
  expect(reasons(repair(5, ANVIL))).toEqual(['skill']);
  expect(reasons(repair(6))).toEqual(['tool']);
  expect(reasons(repair(99))).toEqual(['tool']);
  sim.repair(1, 1, { x: 127, y: 127 });
  sim.repair(1, 4, { x: 127, y: 127 });
  expect(reasons(run(TICK_MS))).toEqual(['whole', 'target']);
  expect(all().get(7)!.amount).toBe(2);
});

test('walking away from a repair costs nothing', () => {
  const { sim, run, all } = world([item(1, 'pickaxe', { durability: 5, maximum: 150 }), item(2, 'ingot')]);
  sim.repair(1, 1, BENCH);
  run(CRAFT_MS - TICK_MS);
  sim.step(1, 2, true, 0);
  run(2 * CRAFT_MS);
  expect([all().get(1)!.durability, all().get(2)!.amount]).toEqual([5, 1]);
});

test('an exceptional tool begins with half as much again, and what was saved before counts as new', () => {
  const { repair, all, run, mine } = world([item(1, 'pickaxe', { maker: 'Bob' })]);
  mine();
  run(GATHER_MS + TICK_MS);
  expect(all().get(1)).toMatchObject({ durability: 224, maximum: 225, maker: 'Bob' });
  expect(reasons(repair())).toContain('whole');
});

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** Mines with one pickaxe until it is gone, and returns the ore it brought in and how often it was repaired. */
function workToDeath(repairs: 'never' | 'when low' | 'at random', skill: number, seed: number) {
  const random = seeded(seed);
  const { sim, run, all, mine, repair } = world([item(1, 'pickaxe'), item(2, 'ingot', { amount: 100 })], { skill, random });
  let ore = 0;
  let repaired = 0;
  let last = Infinity;
  for (let turn = 0; all().has(1); turn++) {
    expect(turn).toBeLessThan(5_000);
    const { durability, maximum } = all().get(1)!;
    expect(maximum ?? 150).toBeLessThanOrEqual(last);
    expect(durability ?? 150).toBeLessThanOrEqual(maximum ?? 150);
    last = maximum ?? 150;
    if (repairs === 'at random' ? random() < 0.3 : repairs === 'when low' && (durability ?? 150) <= 20) {
      repaired += ofType(repair(), 'repaired').length;
      if (!all().has(1)) break;
    }
    mine(turn % 4);
    run((1 + Math.floor(random() * 8)) * GATHER_MS);
    sim.stop(1);
    run(TICK_MS);
    for (const record of all().values()) {
      if (record.kind !== 'ore' || record.owner === null) continue;
      ore += record.amount;
      sim.move(1, record.id, record.amount, { in: 'ground', x: 128, y: 128 }); // or it would weigh too much
    }
    run(5 * 60_000); // the rock grows back
  }
  return { ore, repaired };
}

test('any mix of use and repair ends with the tool destroyed', () => {
  for (let seed = 1; seed <= 6; seed++) workToDeath('at random', seed * 80, seed);
});

test('an ordinary pickaxe brings in far more ore than it costs', () => {
  const average = (repairs: 'never' | 'when low', skill = 800) => {
    const runs = [11, 12, 13, 14].map((seed) => workToDeath(repairs, skill, seed));
    const mean = (key: 'ore' | 'repaired') => runs.reduce((sum, one) => sum + one[key], 0) / runs.length;
    return { ore: Math.round(mean('ore')), repaired: mean('repaired') };
  };
  const without = average('never');
  const withRepairs = average('when low');
  // At a Mining skill of 50, six of ten smeltings work, and each of the others loses one more ore.
  const orePerIngot = 2 + 0.4 / 0.6;
  const cost = RECIPES.pickaxe.materials.ingot * orePerIngot;
  const costWithRepairs = cost + withRepairs.repaired * INGOTS * orePerIngot;
  console.log(`A pickaxe costs ${Math.round(cost)} ore and brings in ${without.ore}. With ${withRepairs.repaired} repairs `
    + `it costs ${Math.round(costWithRepairs)} and brings in ${withRepairs.ore}.`);
  expect(without.ore).toBeGreaterThan(4 * cost);
  expect(withRepairs.ore).toBeGreaterThan(2 * without.ore);
  expect(withRepairs.ore).toBeGreaterThan(4 * costWithRepairs);
  // Half of the repairs fail at a Tinkering skill of 50, and still they are worth it.
  expect(average('when low', 500).ore).toBeGreaterThan(average('never', 500).ore);
}, 30_000);
