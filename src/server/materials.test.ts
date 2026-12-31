import { expect, test } from 'vitest';
import { WEAPONS, swingMs } from '../shared/combat.ts';
import { GATHER_MS } from '../shared/gathering.ts';
import { MAX_ITEMS, newDurability } from '../shared/items.ts';
import { materialsFor, propertiesOf, MATERIALS, type Material } from '../shared/materials.ts';
import { testMap } from '../shared/test-map.ts';
import type { Point } from '../shared/tiles.ts';
import { loadMap } from './load-map.ts';
import { AREA_SIZE, REGROW_MS, Resources, type ResourceRecord } from './resources.ts';
import { Simulation, TICK_MS } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const ROCK = { x: 130, y: 128 }, FORGE = { x: 126, y: 128 }, ANVIL = { x: 128, y: 130 }, BENCH = { x: 128, y: 126 };
const sources = [[130, 128, 'rock'], [126, 128, 'forge'], [128, 130, 'anvil'], [128, 126, 'workbench']] as [number, number, 'rock'][];
const METALS = materialsFor('ore');

/** Ann between a rock, a forge, an anvil and a workbench, with tools and the same skill in all it takes. */
function works({ items = [], skill = 1_000, random = () => 0 }: { items?: ReturnType<typeof item>[]; skill?: number; random?: () => number } = {}) {
  return fightWorld({
    items: [item(1, 'pickaxe'), item(2, 'hammer'), item(3, 'tinkertools'), ...items], random, map: { spawnAreas: [], sources },
    change: ([ann]) => Object.assign(ann!.skills, { mining: skill, blacksmithing: skill, tinkering: skill }),
  });
}
type World = ReturnType<typeof works>;
/** How much there is of a kind in each material. */
const store = (w: World, kind: string) => [...w.known.values()].filter((one) => one.kind === kind)
  .reduce<Record<string, number>>((sums, { material, amount }) => ({ ...sums, [material ?? 'plain']: (sums[material ?? 'plain'] ?? 0) + amount }), {});
const reasons = (w: World, ms = GATHER_MS + TICK_MS) => told(w.run(ms), ANN, 'rest').map(({ reason }) => reason);

test.each([['rock', false], ['rock', true], ['tree', false]] as const)('over the whole map, what each %s area holds has the shares it should, at first and after hundreds of draws, lawless: %s', async (source, lawless) => {
  const better = materialsFor(source === 'rock' ? 'ore' : 'log').filter((material) => lawless || material !== 'starmetal');
  const plain = lawless ? 0.55 : 0.65;
  const map = await loadMap();
  const areas = new Map<string, Point>();
  for (let y = 0; y < map.size; y++) {
    for (let x = 0; x < map.size; x++) {
      if (map.workplaceAt({ x, y }) === source) areas.set(`${Math.floor(x / AREA_SIZE)} ${Math.floor(y / AREA_SIZE)}`, { x, y });
    }
  }
  expect(areas.size).toBeGreaterThan(200);
  const resources = new Resources([], Math.random);
  const shares = (rounds: number, from: number) => {
    const found: Record<string, number> = {};
    for (let round = from; round < from + rounds; round++) {
      for (const tile of areas.values()) {
        const holds = new Set<string>();
        for (let took; (took = resources.take(source, tile, round * 2 * REGROW_MS, lawless));) holds.add(took.holds ?? 'plain');
        expect(holds.size).toBe(1); // the same for an hour
        found[[...holds][0]!] = (found[[...holds][0]!] ?? 0) + 1 / rounds / areas.size;
      }
    }
    return found;
  };
  // Five standard deviations of a single round, so that chance fails this once in a million runs.
  const first = shares(1, 1);
  for (const [material, share] of [['plain', plain], ...better.map((metal) => [metal, propertiesOf(metal).found!.share])] as [string, number][]) {
    expect(Math.abs((first[material] ?? 0) - share)).toBeLessThan(5 * Math.sqrt(share * (1 - share) / areas.size));
  }
  const later = shares(200, 2);
  expect(later.plain).toBeCloseTo(plain, 1);
  expect(later.starmetal !== undefined).toBe(lawless);
  for (const metal of better) expect(Math.abs(later[metal]! - propertiesOf(metal).found!.share)).toBeLessThan(0.01);
});

test('all rocks of an area hold the same for an hour, also through a restart, and then it is drawn anew', () => {
  const here = { x: 5, y: 5 }, beside = { x: 6, y: 5 }, elsewhere = { x: 5 + AREA_SIZE, y: 5 };
  const before = new Resources([], () => 0.66);
  expect(before.take('rock', here, 0)).toMatchObject({ holds: 'steelstone' });
  const after = new Resources(before.takeChanges(), () => 0);
  while (after.take('rock', here, 0)); // emptying one changes nothing
  expect(after.take('rock', beside, 0)).toMatchObject({ holds: 'steelstone' });
  expect(after.take('rock', elsewhere, 0)).toMatchObject({ holds: null });
  expect(after.take('rock', here, REGROW_MS - 1)).toMatchObject({ holds: 'steelstone' });
  expect(after.take('rock', here, REGROW_MS)).toMatchObject({ holds: null });
});

const area = (holds: Material): ResourceRecord => ({ x: ROCK.x / AREA_SIZE | 0, y: ROCK.y / AREA_SIZE, source: 'rock area', full: REGROW_MS, holds });

test.each(materialsFor('log'))('%s is felled and worked only with the skill for it', (material) => {
  const { skill } = MATERIALS[material];
  for (const [points, allowed] of [[skill * 10 - 50, false], [skill * 10, true]] as const) {
    const ann = { ...works().saved.get(ANN)! };
    ann.skills = { ...ann.skills, lumberjacking: points, carpentry: points };
    const sim = new Simulation({
      random: () => 0, map: testMap({ sources: [[ROCK.x, ROCK.y, 'tree'], [BENCH.x, BENCH.y, 'workbench']] }),
      resources: [{ ...area(material), source: 'tree area' }], items: [item(1, 'axe'), item(2, 'saw'), item(3, 'log', { amount: 7, material })], characters: [ann],
    });
    let now = 0;
    const run = (ms: number) => { const all = []; for (const end = now + ms; now < end;) all.push(...sim.tick(now += TICK_MS)); return all; };
    sim.join('Ann');
    sim.craft(ANN, 'bow', BENCH, material);
    expect(told(run(3_000), ANN, 'rest').map(({ reason }) => reason)).toEqual([allowed ? undefined : 'skill']);
    sim.use(ANN, 1, ROCK);
    const messages = run(4 * GATHER_MS);
    expect(told(messages, ANN, 'better')).toEqual(allowed ? [] : [{ type: 'better', material, skill: 'lumberjacking' }]);
    const items = sim.takeChanges().items;
    expect(items.some(({ kind, material: of }) => kind === 'bow' && of === material)).toBe(allowed);
    expect(items.some(({ kind, material: of }) => kind === 'log' && of === null)).toBe(!allowed);
  }
});

test.each(METALS)('%s is mined, smelted and worked only with the skill for it', (material) => {
  const { skill } = MATERIALS[material];
  const mine = (points: number) => {
    const w = works();
    const sim = new Simulation({
      random: () => 0, map: testMap({ sources }), resources: [area(material)], items: [item(1, 'pickaxe')],
      characters: [{ ...w.saved.get(ANN)!, skills: { ...w.saved.get(ANN)!.skills, mining: points } }],
    });
    sim.join('Ann');
    sim.use(ANN, 1, ROCK);
    const messages = [];
    for (let now = 0; now < 4 * GATHER_MS;) messages.push(...sim.tick(now += TICK_MS));
    return { ore: sim.takeChanges().items.filter(({ kind }) => kind === 'ore').map((ore) => ore.material), better: told(messages, ANN, 'better') };
  };
  expect(mine(skill * 10)).toEqual({ ore: [material], better: [] });
  // It learns a little on the way, so this stays well below.
  expect(mine(skill * 10 - 50)).toEqual({ ore: [null], better: [{ type: 'better', material, skill: 'mining' }] });

  const things = [item(10, 'ore', { amount: 2, material }), item(11, 'ingot', { amount: 20, material }),
    item(12, 'sword', { material, durability: 10, maximum: 150 })];
  for (const [points, allowed] of [[skill * 10 - 1, false], [skill * 10, true]] as const) {
    const w = works({ items: things, skill: points });
    w.sim.use(ANN, 10, FORGE);
    expect(reasons(w)).toEqual([allowed ? 'materials' : 'skill']);
    expect(store(w, 'ingot')).toEqual({ [material]: allowed ? 21 : 20 });
    for (const [kind, at] of [['sword', ANVIL], ['saw', BENCH]] as const) {
      w.sim.craft(ANN, kind, at, material);
      expect(reasons(w)).toEqual([allowed ? undefined : 'skill']);
    }
    expect(store(w, 'saw')).toEqual(allowed ? { [material]: 1 } : {});
    expect(store(w, 'sword')).toEqual({ [material]: allowed ? 2 : 1 });
    w.sim.repair(ANN, 12, ANVIL);
    expect(reasons(w)).toEqual([allowed ? undefined : 'skill']);
    expect(w.known.get(12)!.maximum).toBe(allowed ? 120 : 150);
    expect(store(w, 'ingot')).toEqual({ [material]: allowed ? 21 - 10 - 4 - 3 : 20 });
  }
});

test('half of what comes out of a good area is the better metal, in a pile of its own', () => {
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let better = 0;
  let all = 0;
  for (let i = 0; i < 180; i++) {
    const sim = new Simulation({
      random, map: testMap({ sources }), resources: [area('silver')], items: [item(1, 'pickaxe')],
      characters: [{ ...works().saved.get(ANN)!, skills: { ...works().saved.get(ANN)!.skills, mining: 1_000 } }],
    });
    sim.join('Ann');
    sim.use(ANN, 1, ROCK);
    for (let now = 0; now < 10 * GATHER_MS;) sim.tick(now += TICK_MS);
    const ore = sim.takeChanges().items.filter(({ kind }) => kind === 'ore');
    expect(ore.length).toBeLessThanOrEqual(2);
    for (const { material, amount } of ore) { all += amount; if (material) better += amount; }
  }
  expect(all).toBeGreaterThan(500);
  expect(better / all).toBeGreaterThan(0.42);
  expect(better / all).toBeLessThan(0.58);
});

test('a recipe takes only the chosen metal, and of a second material the plainest first', () => {
  const w = works({ items: [item(10, 'ingot', { amount: 9, material: 'copper' }), item(11, 'ingot', { amount: 50 }), item(12, 'log', { amount: 5 })] });
  w.sim.craft(ANN, 'sword', ANVIL, 'copper');
  expect(reasons(w)).toEqual(['materials']);
  w.sim.craft(ANN, 'sword', ANVIL, 'silver');
  expect(reasons(w)).toEqual(['materials']);
  w.sim.craft(ANN, 'pickaxe', BENCH, 'copper');
  expect(reasons(w)).toEqual([undefined]);
  expect(store(w, 'ingot')).toEqual({ copper: 5, plain: 50 });
  expect(store(w, 'log')).toEqual({ plain: 3 });
  expect([...w.known.values()].find(({ kind, material }) => kind === 'pickaxe' && material)).toMatchObject({ material: 'copper', maximum: newDurability('pickaxe', true, 'copper') });
});

test('stacks of different metals never merge, however they are moved', () => {
  const pile = { owner: null, x: 128, y: 128, expires: 1e9 };
  const w = works({ items: [
    item(10, 'ore', { amount: 5 }), item(11, 'ore', { amount: 5, material: 'copper' }), item(12, 'ore', { amount: 5, material: 'silver' }),
    item(13, 'bag'), item(14, 'ore', { bag: 13, owner: null, amount: 5 }), item(15, 'ore', { ...pile, amount: 5 }),
    item(20, 'ore', { owner: BOB, amount: 5 }), item(21, 'ore', { owner: BOB, amount: 5, material: 'silver' }),
  ] });
  const total = { plain: 20, copper: 5, silver: 10 };
  const move = (id: number, amount: number, to: Parameters<World['sim']['move']>[3]) => {
    w.sim.move(ANN, id, amount, to);
    const messages = w.run();
    expect(store(w, 'ore')).toEqual(total);
    return told(messages, ANN, 'refused').map(({ reason }) => reason);
  };
  w.sim.open(ANN, 13);
  w.run();
  expect(move(11, 2, { in: 'stack', id: 10 })).toEqual(['full']);
  expect(move(11, 5, { in: 'stack', id: 14 })).toEqual(['full']);
  move(11, 2, { in: 'bag', id: 13, at: null });
  move(12, 5, { in: 'bag', id: 13, at: null });
  move(11, 1, { in: 'ground', x: 128, y: 128 });
  move(10, 2, { in: 'ground', x: 128, y: 128 }); // onto the pile of its own kind
  expect(w.known.get(15)!.amount).toBe(7);
  const copper = [...w.known.values()].find(({ material, owner, bag }) => material === 'copper' && owner === null && bag === null)!;
  move(copper.id, 1, { in: 'pack', at: null });
  expect(w.known.get(11)!.amount).toBe(3); // back where it came from
  const silver = [...w.known.values()].find(({ material, bag }) => material === 'silver' && bag === 13)!;
  move(silver.id, 5, { in: 'pack', at: null });

  // In a trade, Bob's silver goes onto Ann's silver and his iron onto her iron.
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.run();
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  w.run();
  w.sim.trade(BOB, { type: 'offer', id: 20, amount: 5 });
  w.sim.trade(BOB, { type: 'offer', id: 21, amount: 5 });
  w.sim.trade(ANN, { type: 'offer', id: 13, amount: 1 });
  const view = told(w.run(), BOB, 'trade').at(-1)!;
  expect(view.yours.offers.map(({ material }) => material)).toEqual([undefined, 'silver']);
  expect(view.theirs.offers[0]!.inside).toEqual([{ kind: 'ore', material: undefined, amount: 5 }, { kind: 'ore', material: 'copper', amount: 2 }]);
  for (const id of [ANN, BOB]) w.sim.trade(id, { type: 'accept', version: view.version });
  w.run();
  expect(store(w, 'ore')).toEqual(total);
  expect([...w.known.values()].filter(({ kind, owner }) => kind === 'ore' && owner === ANN).map(({ material, amount }) => [material ?? 'plain', amount]).sort())
    .toEqual([['copper', 3], ['plain', 8], ['silver', 10]]);
});

test('with a full backpack a find falls onto no other metal, and a split stack keeps its own', () => {
  const w = works({ items: [
    item(10, 'ore', { amount: 2, material: 'copper' }), item(11, 'ingot', { amount: 3 }),
    ...Array.from({ length: MAX_ITEMS - 5 }, (_, i) => item(100 + i, 'bow')),
    item(12, 'ingot', { owner: null, x: 128, y: 128, expires: 1e9, amount: 3 }), item(13, 'ingot', { owner: null, x: 128, y: 127, expires: 1e9, amount: 3, material: 'silver' }),
  ] });
  w.sim.move(ANN, 13, 2, { in: 'ground', x: 128, y: 128 });
  w.run();
  expect(store(w, 'ingot')).toEqual({ plain: 6, silver: 3 });
  w.sim.use(ANN, 10, FORGE);
  w.run(GATHER_MS + TICK_MS);
  expect(store(w, 'ingot')).toEqual({ plain: 6, silver: 3, copper: 1 });
});

test('a silver sword does half as much again to a skeleton', () => {
  const blow = (material?: Material) => {
    const w = fightWorld({ people: ['Ann'], items: [item(1, 'sword', { slot: 'right', material })], random: () => 0.65, map: { spawnAreas: [lair()] },
      change: ([ann]) => { ann!.attributes.strength = 1; Object.assign(ann!.skills, { swordsmanship: 1_000 }); } });
    w.do(ANN, { type: 'attack', id: FOE });
    return told(w.run(2 * swingMs(WEAPONS.sword!, 10)), ANN, 'swing').find(({ id, damage }) => id === ANN && damage > 0)!.damage;
  };
  expect(blow()).toBe(10);
  expect(blow('silver')).toBe(15);
  expect(blow('copper')).toBe(10);
});
