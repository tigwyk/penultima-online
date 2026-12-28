import { expect, test } from 'vitest';
import { CRAFT_MS, RECIPES, craftChances, lossOf, materialsOf, type Craftable } from '../shared/crafting.ts';
import { GATHER_MS } from '../shared/gathering.ts';
import { MAX_ITEMS, carryLimit, type ItemKind } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import type { ItemRecord } from './items.ts';
import { Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';

const FORGE = { x: 126, y: 128 };
const ANVIL = { x: 130, y: 128 };
const S = 2 as Direction;

const item = (id: number, kind: ItemKind, amount: number, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id, kind, amount, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null, maker: null, durability: null, maximum: null, ...change,
});

/** Ann, who has these items, and Bob, who has nothing, both between a forge and an anvil. */
function world(items: ItemRecord[], { skill = 500, random = (): number => 0.5 } = {}) {
  const people = [character(1, 'Ann'), character(2, 'Bob')];
  Object.assign(people[0]!.skills, { blacksmithing: skill, mining: skill });
  const sim = new Simulation({
    random, characters: people, items,
    map: testMap({ sources: [[FORGE.x, FORGE.y, 'forge'], [ANVIL.x, ANVIL.y, 'anvil']] }),
  });
  const ann = sim.join('Ann');
  const bob = sim.join('Bob');
  let now = 0;
  const run = (ms: number) => {
    const messages: Outgoing[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    return messages;
  };
  run(TICK_MS);
  const known = new Map(items.map((record) => [record.id, record]));
  /** Every item as it is now. */
  const all = () => {
    const changes = sim.takeChanges();
    for (const record of changes.items) known.set(record.id, record);
    for (const id of changes.removedItems) known.delete(id);
    return [...known.values()];
  };
  const count = (kind: ItemKind) => all().filter((record) => record.kind === kind)
    .reduce((sum, { amount }) => sum + amount, 0);
  return { sim, ann, bob, run, all, count };
}

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
  };
}

const own = (messages: Outgoing[], id: number, ...types: ServerMessage['type'][]) =>
  messages.filter(({ to, message }) => to === id && types.includes(message.type)).map((m) => m.message);

test('smelting makes one ingot from two ore every two seconds until there is too little', () => {
  const { sim, ann, bob, run, count } = world([item(1, 'ore', 5)]);
  sim.use(ann, 1, FORGE);
  const messages = run(GATHER_MS);
  expect(own(messages, bob, 'work')).toHaveLength(1);
  expect([count('ore'), count('ingot')]).toEqual([5, 0]);
  run(TICK_MS);
  expect([count('ore'), count('ingot')]).toEqual([3, 1]);
  expect(own(run(3 * GATHER_MS), ann, 'rest')).toEqual([{ type: 'rest', id: ann, reason: 'materials' }]);
  expect([count('ore'), count('ingot')]).toEqual([1, 2]);
});

test('a failed smelting loses half the ore, and the last lump may go', () => {
  const { sim, ann, run, count } = world([item(1, 'ore', 2)], { random: () => 0.99 });
  sim.use(ann, 1, FORGE);
  expect(own(run(2 * GATHER_MS), ann, 'made')).toEqual([{ type: 'made', kind: 'ingot', result: 'failed' }]);
  expect([count('ore'), count('ingot')]).toEqual([1, 0]);
  const all = world([item(1, 'ore', 2)]);
  all.sim.use(all.ann, 1, FORGE);
  expect(own(all.run(2 * GATHER_MS), all.ann, 'rest')).toMatchObject([{ reason: 'materials' }]);
  expect([all.count('ore'), all.count('ingot')]).toEqual([0, 1]);
});

test('ore can be smelted by someone who carries too much to walk', () => {
  const { sim, ann, run, count } = world([item(1, 'ore', carryLimit(50) / 200 + 5)]);
  sim.use(ann, 1, FORGE);
  run(3 * GATHER_MS);
  expect(count('ingot')).toBeGreaterThan(1);
});

test('a recipe takes its materials, from several stacks, and gives the item at once', () => {
  const { sim, ann, run, count } = world([item(1, 'ingot', 3), item(2, 'ingot', 8), item(3, 'log', 2)]);
  sim.craft(ann, 'pickaxe', ANVIL);
  run(CRAFT_MS);
  expect([count('ingot'), count('log'), count('pickaxe')]).toEqual([11, 2, 0]);
  const messages = run(TICK_MS);
  expect([count('ingot'), count('log'), count('pickaxe')]).toEqual([7, 0, 1]);
  expect(own(messages, ann, 'made', 'rest')).toEqual([
    { type: 'made', kind: 'pickaxe', result: 'ordinary' }, { type: 'rest', id: ann },
  ]);
  // One order makes one.
  run(3 * CRAFT_MS);
  expect(count('pickaxe')).toBe(1);
});

test('a failure costs half the materials, rounded up', () => {
  const { sim, ann, run, count } = world([item(1, 'ingot', 25)], { skill: 600, random: () => 0.99 });
  sim.craft(ann, 'armour', ANVIL);
  expect(own(run(2 * CRAFT_MS), ann, 'made')).toEqual([{ type: 'made', kind: 'armour', result: 'failed' }]);
  expect([count('ingot'), count('armour')]).toEqual([12, 0]);
});

test('walking away or stopping cancels without cost', () => {
  for (const end of ['step', 'stop', 'disconnect'] as const) {
    const { sim, ann, run, count } = world([item(1, 'ingot', 10)]);
    sim.craft(ann, 'sword', ANVIL);
    run(CRAFT_MS - TICK_MS);
    if (end === 'step') sim.step(ann, S, false, 0);
    else sim[end](ann);
    run(3 * CRAFT_MS);
    expect([count('ingot'), count('sword')], end).toEqual([10, 0]);
  }
});

test('materials that are moved away during the work are neither taken nor replaced', () => {
  const { sim, ann, run, count } = world([item(1, 'ingot', 10), item(2, 'bag', 1)]);
  sim.craft(ann, 'sword', ANVIL);
  run(TICK_MS);
  sim.move(ann, 1, 1, { in: 'bag', id: 2, at: null });
  expect(own(run(2 * CRAFT_MS), ann, 'made', 'rest')).toEqual([{ type: 'rest', id: ann, reason: 'materials' }]);
  expect([count('ingot'), count('sword')]).toEqual([10, 0]);
});

test('the wrong place, too little skill and too few materials are refused', () => {
  const { sim, ann, bob, run, count } = world([item(1, 'ingot', 24), item(2, 'ore', 9)], { skill: 299, random: () => 0 });
  const reasons = (messages: Outgoing[], id: number) =>
    own(messages, id, 'rest').map((m) => (m as { reason?: string }).reason);
  const craft = (kind: Craftable, x: number, y: number) => {
    sim.craft(ann, kind, { x, y });
    return reasons(run(CRAFT_MS + TICK_MS), ann);
  };
  expect(craft('sword', FORGE.x, FORGE.y)).toEqual(['target']);
  expect(craft('sword', 2 ** 31 - 1, 5)).toEqual(['target']);
  expect(craft('shield', ANVIL.x, ANVIL.y)).toEqual(['skill']);
  expect(craft('pickaxe', ANVIL.x, ANVIL.y)).toEqual(['materials']);
  sim.use(ann, 2, ANVIL);
  expect(reasons(run(GATHER_MS + TICK_MS), ann)).toEqual(['target']);
  sim.craft(bob, 'pickaxe', ANVIL);
  expect(reasons(run(CRAFT_MS + TICK_MS), bob)).toEqual(['materials']);
  for (let i = 0; i < 2; i++) {
    sim.step(ann, S, true, 0);
    run(300);
  }
  expect(craft('sword', ANVIL.x, ANVIL.y)).toEqual([undefined]); // still two tiles away
  sim.step(ann, S, true, 0);
  run(300);
  expect(craft('sword', ANVIL.x, ANVIL.y)).toEqual(['far']);
  expect([count('ingot'), count('ore'), count('sword')]).toEqual([14, 9, 1]);
});

test('with a full backpack the result falls at the feet', () => {
  const fill = Array.from({ length: MAX_ITEMS - 1 }, (_, i) => item(i + 2, 'arrow', 1));
  const { sim, ann, run, all } = world([item(1, 'ingot', 11), ...fill]);
  sim.craft(ann, 'sword', ANVIL);
  run(2 * CRAFT_MS);
  expect(all().find(({ kind }) => kind === 'sword')).toMatchObject({ owner: null, x: 128, y: 128 });
});

test('an exceptional item carries its maker, also for others who see it', () => {
  // The rolls: success, no gain in skill, none in strength, exceptional.
  const rolls = [0, 0.99, 0.99, 0];
  let setUp = true;
  const { sim, ann, bob, run, all } = world([item(1, 'ingot', 10)], {
    random: () => (setUp ? 0.5 : rolls.shift() ?? 0.99),
  });
  setUp = false;
  sim.craft(ann, 'sword', ANVIL);
  expect(own(run(CRAFT_MS + TICK_MS), ann, 'made')).toMatchObject([{ result: 'exceptional' }]);
  const sword = all().find(({ kind }) => kind === 'sword')!;
  expect(sword.maker).toBe('Ann');
  sim.move(ann, sword.id, 1, { in: 'ground', x: 128, y: 129 });
  expect(own(run(TICK_MS), bob, 'items')).toMatchObject([{ items: [{ kind: 'sword', maker: 'Ann' }] }]);
  sim.move(bob, sword.id, 1, { in: 'pack', at: null });
  expect(own(run(TICK_MS), bob, 'items')).toMatchObject([{ items: [{ maker: 'Ann' }] }]);
  expect(all().find(({ id }) => id === sword.id)).toMatchObject({ owner: 2, maker: 'Ann' });
});

test('results come as often as the menu says', () => {
  const TRIES = 4_000;
  for (const [kind, skill] of [['pickaxe', 0], ['axe', 350], ['sword', 500], ['armour', 1_000]] as const) {
    const random = seeded(skill + 1);
    const seen = { failed: 0, ordinary: 0, exceptional: 0 };
    // A new world each time, so that the skill stays where it is.
    for (let i = 0; i < TRIES; i++) {
      const { sim, ann, run } = world([item(1, 'ingot', 25), item(2, 'log', 2)], { skill, random });
      sim.craft(ann, kind, ANVIL);
      for (const message of own(run(CRAFT_MS + TICK_MS), ann, 'made')) {
        seen[(message as ServerMessage & { type: 'made' }).result]++;
      }
    }
    const { success, exceptional } = craftChances(skill, kind);
    expect(seen.failed + seen.ordinary + seen.exceptional).toBe(TRIES);
    expect(Math.abs((TRIES - seen.failed) / TRIES - success), kind).toBeLessThan(0.03);
    expect(Math.abs(seen.exceptional / TRIES - exceptional), kind).toBeLessThan(0.03);
  }
});

test('the chances rise with skill and are never worth more than certain', () => {
  for (const kind of Object.keys(RECIPES) as Craftable[]) {
    let last = { success: 0, exceptional: 0 };
    for (let skill = 0; skill <= 1_000; skill += 5) {
      const now = craftChances(skill, kind);
      expect(now.success).toBeGreaterThanOrEqual(last.success);
      expect(now.exceptional).toBeGreaterThanOrEqual(last.exceptional);
      expect(now.exceptional).toBeLessThanOrEqual(now.success);
      last = now;
    }
    expect(last.success).toBe(1);
    expect(last.exceptional).toBeCloseTo(0.3);
  }
  expect(craftChances(499, 'armour')).toEqual({ success: 0, exceptional: 0 });
});

test('whatever is moved meanwhile, every ingot and log is still there or was paid for a counted attempt', () => {
  const random = seeded(13);
  const pick = (n: number) => Math.floor(random() * n);
  const { sim, ann, bob, run, all } = world([
    item(1, 'bag', 1), item(2, 'ore', 400), item(3, 'ingot', 300), item(4, 'log', 60), item(5, 'bag', 1),
  ], { skill: 700, random });
  const expected = { ore: 400, ingot: 300, log: 60 };
  const kinds = Object.keys(RECIPES) as Craftable[];
  let attempts = 0;
  for (let i = 0; i < 3_000; i++) {
    const who = pick(4) ? ann : bob;
    const items = all().filter(({ kind }) => kind !== 'bag');
    const some = items[pick(items.length)]!;
    const action = pick(6);
    if (action === 0) sim.craft(who, kinds[pick(kinds.length)]!, ANVIL);
    else if (action === 1) sim.use(who, items.filter(({ kind }) => kind === 'ore')[0]?.id ?? 2, FORGE);
    else if (action === 2) {
      const to = pick(3);
      sim.move(who, some.id, 1 + pick(some.amount), to === 0 ? { in: 'ground', x: 128, y: 128 }
        : to === 1 ? { in: 'bag', id: pick(2) ? 1 : 5, at: null } : { in: 'pack', at: null });
    }
    for (const { to, message } of run(pick(15) * TICK_MS)) {
      if (message.type !== 'made') continue;
      expect([ann, bob]).toContain(to);
      attempts++;
      const failed = message.result === 'failed';
      if (message.kind === 'ingot') {
        expected.ore -= failed ? 1 : 2;
        if (!failed) expected.ingot++;
        continue;
      }
      for (const [material, amount] of materialsOf(message.kind as Craftable)) {
        expected[material as 'ingot' | 'log'] -= failed ? lossOf(amount) : amount;
      }
    }
    const now = { ore: 0, ingot: 0, log: 0 };
    for (const { kind, amount } of all()) if (kind in now) now[kind as keyof typeof now] += amount;
    expect(now).toEqual(expected);
  }
  expect(attempts).toBeGreaterThan(50);
});
