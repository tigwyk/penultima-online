import { expect, test } from 'vitest';
import { RECIPES, makesOf, materialsOf, recipeOf, recycled, type Craftable } from '../shared/crafting.ts';
import { ITEM_KINDS, MAX_ITEMS, MAX_STACK, kindOf, newDurability, type ItemKind } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { LOTS, SELLS, SHOP_REACH, isWare, offerFor, priceOf, type Ware } from '../shared/shop.ts';
import { SKILLS, type Skill } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import { EDGE } from '../shared/world.ts';
import { GROUND_MS, type GoldRecord, type ItemRecord } from './items.ts';
import { Simulation, TICK_MS } from './simulation.ts';
import { character } from './test-people.ts';

const KEEPER = { x: 130, y: 128 };
const KINDS = Object.keys(ITEM_KINDS) as ItemKind[];

const item = (id: number, kind: ItemKind, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id, kind, amount: 1, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null,
  maker: null, durability: null, maximum: null, material: null, ...change,
});

function world(items: ItemRecord[], map = testMap({ shopkeeper: KEEPER }), random = Math.random) {
  const sim = new Simulation({ random, map, characters: [character(1, 'Ann'), character(2, 'Bob')], items });
  sim.join('Ann');
  sim.join('Bob');
  const known = new Map(items.map((record) => [record.id, record]));
  const log: GoldRecord[] = [];
  let now = 0;
  const run = (ms = TICK_MS): ServerMessage[] => {
    const messages = sim.tick(now += ms).filter(({ to }) => to === 1).map(({ message }) => message);
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    log.push(...changes.gold);
    return messages;
  };
  run();
  const count = (kind: ItemKind) => [...known.values()].filter((record) => record.kind === kind)
    .reduce((sum, { amount }) => sum + amount, 0);
  const contents = () => structuredClone([...known.values()]);
  /** The answer to one purchase or sale, without news about items and weight. */
  const buy = (kind: Ware, amount = 1) => { sim.buy(1, kind, amount); return answers(run()); };
  const sell = (id: number, amount = 1) => { sim.sell(1, id, amount); return answers(run()); };
  return { sim, run, known, log, count, contents, buy, sell };
}

const answers = (messages: ServerMessage[]) =>
  messages.filter(({ type }) => ['bought', 'sold', 'refused'].includes(type));
const refused = (reason: string) => [{ type: 'refused', reason }];
const sum = (log: GoldRecord[]) => log.reduce((total, { amount }) => total + amount, 0);

test('gold and goods change hands together, and the log says who, why and how much', () => {
  const { buy, sell, count, log } = world([item(1, 'gold', { amount: 80 }), item(2, 'ingot', { amount: 8 })]);
  expect(buy('pickaxe')).toEqual([{ type: 'bought', kind: 'pickaxe', amount: 1, gold: 30 }]);
  expect(buy('arrow', 246)).toEqual([{ type: 'bought', kind: 'arrow', amount: 246, gold: 50 }]); // the last coin, for one of five
  expect([count('gold'), count('pickaxe'), count('arrow')]).toEqual([0, 1, 246]);
  expect(sell(2, 3)).toEqual([{ type: 'sold', kind: 'ingot', amount: 3, gold: 9 }]);
  expect(sell(2, 5)).toEqual([{ type: 'sold', kind: 'ingot', amount: 5, gold: 15 }]);
  expect([count('gold'), count('ingot')]).toEqual([24, 0]);
  expect(log.map(({ who, reason, amount }) => [who, reason, amount])).toEqual([
    [1, 'purchase', -30], [1, 'purchase', -50], [1, 'sale', 9], [1, 'sale', 15],
  ]);
});

test('what cannot be bought or sold changes nothing and says why', () => {
  const { sim, run, buy, sell, contents, log } = world([
    item(1, 'gold', { amount: 29 }), item(2, 'arrow', { amount: 5 }), item(3, 'ore', { amount: 4 }),
    item(4, 'sword', { slot: 'right' }), item(5, 'bag'), item(6, 'ore', { bag: 5, owner: null }),
    item(7, 'ore', { owner: 2 }), item(8, 'ore', { owner: null, x: 128, y: 128, expires: 1e9 }),
    item(9, 'gold', { amount: 500, bag: 5, owner: null }), // does not count, or the window would be wrong
  ]);
  const before = contents();
  expect(buy('pickaxe')).toEqual(refused('poor'));
  expect(buy('arrow', 246)).toEqual(refused('poor'));
  expect(sell(2)).toEqual(refused('unwanted'));
  expect(sell(1)).toEqual(refused('unwanted'));
  expect(sell(5)).toEqual(refused('unwanted'));
  for (const id of [4, 6, 7, 8, 99]) expect(sell(id)).toEqual(refused('gone'));
  expect(sell(3, 5)).toEqual(refused('gone'));
  sim.sell(1, 3, 4);
  sim.sell(1, 3, 4); // twice in one tick
  expect(answers(run()).map(({ type }) => type)).toEqual(['sold', 'refused']);
  expect(contents().filter(({ id }) => id !== 1 && id !== 3)).toEqual(before.filter(({ id }) => id !== 1 && id !== 3));
  expect(sum(log)).toBe(4);
});

test('a full backpack only takes what stacks or what fits where something left', () => {
  const full = (gold: number, others: ItemKind = 'bag') => [
    item(1, 'gold', { amount: gold }), item(2, 'ore', { amount: 2 }),
    ...Array.from({ length: MAX_ITEMS - 2 }, (_, i) => item(3 + i, others)),
  ];
  const { buy, contents } = world(full(31));
  const before = contents();
  expect(buy('pickaxe')).toEqual(refused('full'));
  expect(contents()).toEqual(before);
  expect(world(full(30)).buy('pickaxe')).toMatchObject([{ type: 'bought' }]); // where the gold was

  // More gold than fits on the stack needs a place of its own.
  const rich = world(full(MAX_STACK));
  expect(rich.sell(2, 1)).toEqual(refused('full'));
  expect(rich.sell(2, 2)).toMatchObject([{ type: 'sold', gold: 2 }]); // where the ore was
  expect(rich.count('gold')).toBe(MAX_STACK + 2);
  expect(world([item(1, 'ingot', { amount: MAX_STACK })]).sell(1, MAX_STACK)).toEqual(refused('full'));
});

test('the shopkeeper trades within three steps, and not through a wall', () => {
  const { sim, run, buy } = world([item(1, 'gold', { amount: 100 })]);
  sim.step(1, 5, true, 0);
  run(1_000);
  expect(buy('arrow')).toMatchObject([{ type: 'bought' }]);
  sim.step(1, 5, true, 0);
  run(1_000);
  expect(KEEPER.x - 126).toBe(SHOP_REACH + 1);
  expect(buy('arrow')).toEqual(refused('far'));
  const walls = Array.from({ length: 9 }, (_, i): [number, number, number] => [129, 124 + i, EDGE.W]);
  expect(world([item(1, 'gold', { amount: 9 })], testMap({ shopkeeper: KEEPER, walls })).buy('arrow')).toEqual(refused('far'));
  expect(world([item(1, 'gold', { amount: 9 })], testMap()).buy('arrow')).toEqual(refused('far'));
});

test('a worn thing is worth less and an exceptional one more, but never nothing', () => {
  const at = (durability: number) => offerFor({ kind: 'pickaxe', durability });
  expect([at(225), at(150), at(75), at(1)]).toEqual([22, 15, 7, 1]);
});

test('there is no way to earn gold from the shop alone', () => {
  /** The least gold for which the shop provides one: bought, made without ever failing, or got by recycling something else. */
  const costs = new Map<ItemKind, number>(KINDS.map((kind) => [kind, isWare(kind) ? SELLS[kind] / (LOTS[kind] ?? 1) : Infinity]));
  const cost = (kind: ItemKind) => costs.get(kind)!;
  for (let before = ''; before !== [...costs.values()].join();) {
    before = [...costs.values()].join();
    const lower = (kind: ItemKind, to: number) => costs.set(kind, Math.min(cost(kind), to));
    lower('ingot', 2 * cost('ore'));
    for (const kind of Object.keys(RECIPES) as Craftable[]) {
      lower(kind, materialsOf(kind).reduce((total, [material, amount]) => total + cost(material) * amount, 0) / makesOf(kind));
      const back = recycled({ kind });
      if (back) lower(back.kind, cost(kind) / back.amount);
    }
  }
  expect([cost('ingot'), cost('log')]).toEqual([44 / 3, 20]); // from axes and bows
  for (const kind of KINDS) {
    const best = offerFor({ kind, durability: newDurability(kind, true) });
    if (best !== null) expect(best, kind).toBeLessThan(cost(kind));
    if (isWare(kind)) expect(2 * (offerFor({ kind }) ?? 0), kind).toBeLessThanOrEqual(SELLS[kind] / (LOTS[kind] ?? 1));
  }
  // And in the world: buy everything it sells, and sell all of it again.
  const { buy, sell, known, count } = world([item(1, 'gold', { amount: 10_000 })]);
  for (const ware of Object.keys(SELLS) as Ware[]) {
    const before = count('gold');
    buy(ware, kindOf({ kind: ware }).stacks ? 10 : 1);
    const bought = [...known.values()].find(({ kind }) => kind === ware)!;
    sell(bought.id, bought.amount);
    expect(count('gold'), ware).toBeLessThan(before);
  }
});

test('a Smith from before there were hammers can buy one, and so can anyone buy any tool', () => {
  const { buy, count } = world([item(1, 'gold', { amount: 1_000 })]);
  for (const tool of new Set<ItemKind>(['pickaxe', 'axe', 'saw', 'sewingkit', ...Object.values(RECIPES).map((recipe) => recipe.tool)])) {
    expect(buy(tool as Ware), tool).toMatchObject([{ type: 'bought' }]);
    expect(count(tool)).toBe(1);
  }
});

test('arrows are cheaper to make than to buy, and cannot be sold', () => {
  const made = recipeOf('arrow');
  const wear = SELLS.saw / kindOf({ kind: 'saw' }).durability!;
  const forgone = materialsOf('arrow').reduce((total, [kind, amount]) => total + (offerFor({ kind }) ?? 0) * amount, 0);
  expect(offerFor({ kind: 'arrow' })).toBeNull();
  // Already for someone who begins with the skill: 50 points are enough never to fail.
  expect(made.task.sure).toBe(50);
  expect(forgone + wear).toBeLessThan(priceOf('arrow', makesOf('arrow')) / 2);
});

test('bandages cost a tailor less than a customer, and the shopkeeper takes none', () => {
  const wear = SELLS.sewingkit / kindOf({ kind: 'sewingkit' }).durability!;
  const four = offerFor({ kind: 'wool' })! / makesOf('cloth') + wear / makesOf('cloth') + wear;
  expect([makesOf('cloth'), makesOf('bandage'), offerFor({ kind: 'bandage' })]).toEqual([2, 4, null]);
  // Even where every other attempt fails, which costs all of a single piece.
  expect(4 * four).toBeLessThan(priceOf('bandage', 4));
});

test('crafting pays more than selling the materials', () => {
  // The shopkeeper takes neither arrows, feathers nor bandages, nor bags, which may have something in them. Furniture, potions and what locksmiths and cartographers need are for players only.
  const unwanted = ['arrow', 'bandage', 'bag', 'crate', 'chair', 'table', 'chest', 'curepotion', 'healingpotion', 'manapotion', 'poisonpotion', 'lockpick', 'practicelock', 'pen'] as const;
  expect(unwanted.map((kind) => offerFor({ kind }))).toEqual(unwanted.map(() => null));
  for (const kind of (Object.keys(RECIPES) as Craftable[]).filter((one) => !(unwanted as readonly string[]).includes(one))) {
    const materials = materialsOf(kind).reduce((total, [material, amount]) => total + offerFor({ kind: material })! * amount, 0);
    expect(offerFor({ kind })! * makesOf(kind), kind).toBeGreaterThan(materials);
  }
});

test('after thousands of random deals, drops and vanishings, the log agrees with the gold in the world', () => {
  let seed = 5;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const pick = <T>(from: T[]): T => from[Math.floor(random() * from.length)]!;
  const start = [
    item(1, 'gold', { amount: 5_000 }), item(2, 'ore', { amount: 30_000 }), item(3, 'ingot', { amount: 3_000, owner: 2 }),
    item(4, 'gold', { amount: 700, owner: 2 }), item(5, 'bag'), item(6, 'gold', { amount: 60, owner: null, bag: 5 }),
  ];
  const { sim, run, known, log, count } = world(start, testMap({ shopkeeper: KEEPER }), random);
  const before = 5_760;
  const spot = () => ({ in: 'ground' as const, x: 127 + Math.floor(random() * 3), y: 128 });
  for (let i = 0; i < 9_000; i++) {
    const who = random() < 0.5 ? 1 : 2;
    const thing = pick([...known.values()]);
    const amount = 1 + Math.floor(random() * Math.min(thing.amount, 200));
    const bag = pick([...known.values()].filter(({ kind }) => kind === 'bag').concat(thing));
    const ware = pick(Object.keys(SELLS) as Ware[]);
    switch (Math.floor(random() * 7)) {
      case 0: sim.buy(who, ware, kindOf({ kind: ware }).stacks ? amount : 1); break;
      case 1: case 2: sim.sell(who, thing.id, amount); break;
      case 3: sim.move(who, thing.id, amount, spot()); break;
      case 6: sim.learn(who, pick(Object.keys(SKILLS) as Skill[]), 1 + Math.floor(random() * 300)); break;
      case 4: sim.move(who, thing.id, amount, { in: 'pack', at: null }); break;
      default: sim.move(who, thing.id, amount, { in: 'bag', id: bag.id, at: null });
    }
    run(random() < 0.01 ? GROUND_MS / 2 : TICK_MS);
    expect(before + sum(log)).toBe(count('gold'));
  }
  const reasons = new Map<string, number>();
  for (const { reason } of log) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  expect([...reasons.keys()].sort()).toEqual(['lesson', 'purchase', 'sale', 'vanished']);
  expect(Math.min(...reasons.values())).toBeGreaterThan(10); // the test did what it is for
});
