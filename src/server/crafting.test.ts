import { expect, test } from 'vitest';
import { CRAFT_MS, craftChances, lossOf, makesOf, materialsOf, recipeOf, recycled, RECIPES, type Craftable } from '../shared/crafting.ts';
import { GATHER_MS } from '../shared/gathering.ts';
import { MAX_ITEMS, carryLimit, kindOf, type ItemKind } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import type { ItemRecord } from './items.ts';
import { Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';

const FORGE = { x: 126, y: 128 };
const ANVIL = { x: 130, y: 128 };
const BENCH = { x: 128, y: 126 };
const LOOM = { x: 126, y: 126 };
const stationOf = (kind: Craftable) => (recipeOf(kind).station === 'anvil' ? ANVIL : BENCH);
const S = 2 as Direction;

const item = (id: number, kind: ItemKind, amount: number, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id, kind, amount, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null, maker: null, durability: null, maximum: null, material: null, ...change,
});

/** Ann, who has these items and tools, and Bob, who has nothing, both between a forge, an anvil and a workbench. */
function world(things: ItemRecord[], { tools = ['hammer', 'tinkertools'] as ItemKind[], skill = 500, carpentry = 0, tailoring = 0, random = (): number => 0.5 } = {}) {
  const items = [...things, ...tools.map((kind, i) => item(900 + i, kind, 1))];
  const people = [character(1, 'Ann'), character(2, 'Bob')];
  Object.assign(people[0]!.skills, { blacksmithing: skill, tinkering: skill, mining: skill, carpentry, tailoring });
  const sim = new Simulation({
    random, characters: people, items,
    map: testMap({ sources: [[FORGE.x, FORGE.y, 'forge'], [ANVIL.x, ANVIL.y, 'anvil'], [BENCH.x, BENCH.y, 'workbench'], [LOOM.x, LOOM.y, 'loom']] }),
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
  sim.craft(ann, 'pickaxe', BENCH);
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
  const { sim, ann, run, count } = world([item(1, 'ingot', 25)], { skill: 800, random: () => 0.99 });
  sim.craft(ann, 'platetunic', ANVIL);
  expect(own(run(2 * CRAFT_MS), ann, 'made')).toEqual([{ type: 'made', kind: 'platetunic', result: 'failed' }]);
  expect([count('ingot'), count('platetunic')]).toEqual([12, 0]);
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
  expect(craft('pickaxe', ANVIL.x, ANVIL.y)).toEqual(['target']);
  expect(craft('pickaxe', BENCH.x, BENCH.y)).toEqual(['skill']);
  expect(craft('tinkertools', BENCH.x, BENCH.y)).toEqual([undefined]);
  expect(craft('saw', BENCH.x, BENCH.y)).toEqual([undefined]);
  expect(craft('axe', BENCH.x, BENCH.y)).toEqual(['materials']); // no logs, and by now skilled enough
  expect(craft('platetunic', ANVIL.x, ANVIL.y)).toEqual(['skill']);
  sim.use(ann, 2, ANVIL);
  expect(reasons(run(GATHER_MS + TICK_MS), ann)).toEqual(['target']);
  sim.craft(bob, 'tinkertools', BENCH);
  expect(reasons(run(CRAFT_MS + TICK_MS), bob)).toEqual(['needed']);
  for (let i = 0; i < 2; i++) {
    sim.step(ann, S, true, 0);
    run(300);
  }
  expect(craft('sword', ANVIL.x, ANVIL.y)).toEqual([undefined]); // still two tiles away
  sim.step(ann, S, true, 0);
  run(300);
  expect(craft('sword', ANVIL.x, ANVIL.y)).toEqual(['far']);
  expect([count('ingot'), count('ore'), count('sword')]).toEqual([8, 9, 1]);
});

test('with a full backpack the result falls at the feet', () => {
  const fill = Array.from({ length: MAX_ITEMS - 2 }, (_, i) => item(i + 2, 'arrow', 1));
  const { sim, ann, run, all } = world([item(1, 'ingot', 11), ...fill], { tools: ['hammer'] });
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
  for (const [kind, skill] of [['tinkertools', 0], ['axe', 350], ['sword', 500], ['platetunic', 1_000]] as const) {
    const random = seeded(skill + 1);
    const seen = { failed: 0, ordinary: 0, exceptional: 0 };
    // A new world each time, so that the skill stays where it is.
    for (let i = 0; i < TRIES; i++) {
      const { sim, ann, run } = world([item(1, 'ingot', 25), item(2, 'log', 2)], { skill, random });
      sim.craft(ann, kind, stationOf(kind));
      for (const message of own(run(CRAFT_MS + TICK_MS), ann, 'made')) {
        seen[(message as ServerMessage & { type: 'made' }).result]++;
      }
    }
    const { success, exceptional } = craftChances(skill, kind);
    expect(seen.failed + seen.ordinary + seen.exceptional).toBe(TRIES);
    expect(Math.abs((TRIES - seen.failed) / TRIES - success), kind).toBeLessThan(0.03);
    expect(Math.abs(seen.exceptional / TRIES - exceptional), kind).toBeLessThan(0.03);
  }
}, 30_000);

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
    expect(last.exceptional).toBeCloseTo(kindOf({ kind }).durability ? 0.3 : 0);
  }
  expect(craftChances(749, 'platetunic')).toEqual({ success: 0, exceptional: 0 });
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
    const kind = kinds[pick(kinds.length)]!;
    if (action === 0) sim.craft(who, kind, stationOf(kind));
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

test('a recipe brings its own skill, station and materials, also for repairs', () => {
  const attempt = (rolls: number[], { at = BENCH, carpentry = 850, repair = false } = {}) => {
    let setUp = true;
    // Smithing would always succeed, so only Carpentry can explain a failure or a refusal.
    const w = world([item(1, 'log', 20), item(2, 'ingot', 9), item(3, 'crossbow', 1, { durability: 50, maximum: 150 })], {
      skill: 1_000, tools: ['hammer', 'saw'], carpentry, random: () => (setUp ? 0.5 : rolls.shift() ?? 0.99),
    });
    setUp = false;
    if (repair) w.sim.repair(w.ann, 3, at);
    else w.sim.craft(w.ann, 'crossbow', at);
    const messages = own(w.run(CRAFT_MS + TICK_MS), w.ann, 'made', 'repaired', 'rest', 'learned');
    return { messages, left: [w.count('log'), w.count('ingot'), w.count('crossbow')], crossbow: w.all().find(({ id }) => id === 3) };
  };
  // Rolls: success, gain in skill, gain in the attribute, exceptional.
  const ordinary = attempt([0, 0, 0.99, 0.99]);
  expect(ordinary.messages).toContainEqual({ type: 'made', kind: 'crossbow', result: 'ordinary' });
  expect(JSON.stringify(ordinary.messages)).toContain('carpentry');
  expect(JSON.stringify(ordinary.messages)).not.toContain('blacksmithing');
  expect(ordinary.left).toEqual([13, 7, 2]);
  expect(attempt([0, 0.99, 0.99, 0]).messages).toContainEqual({ type: 'made', kind: 'crossbow', result: 'exceptional' });
  const failed = attempt([0.99]);
  expect(failed.messages).toContainEqual({ type: 'made', kind: 'crossbow', result: 'failed' });
  expect(failed.left).toEqual([16, 8, 1]);

  const mended = attempt([0], { repair: true });
  expect(mended.messages).toContainEqual({ type: 'repaired', kind: 'crossbow', success: true });
  expect(mended.left).toEqual([18, 9, 1]); // a quarter of the logs, and no ingots
  expect(mended.crossbow).toMatchObject({ durability: 120, maximum: 120 });

  for (const repair of [false, true]) {
    expect(attempt([0], { at: ANVIL, repair }).messages).toMatchObject([{ type: 'rest', reason: 'target' }]);
    expect(attempt([0], { carpentry: 599, repair }).messages).toMatchObject([{ type: 'rest', reason: 'skill' }]);
  }
});

test('arrows come twenty at a time, always plain and never exceptional', () => {
  const things = [item(1, 'log', 9, { material: 'yew' }), item(2, 'log', 2), item(3, 'feather', 9), item(4, 'arrow', 5)];
  const w = world(things, { tools: ['saw'], carpentry: 1_000, random: () => 0 });
  const make = () => { w.sim.craft(w.ann, 'arrow', BENCH); return own(w.run(CRAFT_MS + TICK_MS), w.ann, 'made', 'rest'); };
  for (const arrows of [25, 45]) {
    expect(make()).toEqual([{ type: 'made', kind: 'arrow', result: 'ordinary' }, { type: 'rest', id: w.ann }]);
    expect(w.all().filter(({ kind }) => kind === 'arrow')).toMatchObject([{ id: 4, amount: arrows, maker: null, material: null }]);
  }
  expect(make()).toEqual([{ type: 'rest', id: w.ann, reason: 'materials' }]); // the yew stays
  expect([w.count('log'), w.count('feather')]).toEqual([9, 5]);
  expect([makesOf('arrow'), makesOf('bow')]).toEqual([20, 1]);
});

test('cloth needs the loom, and all else of the tailor can be made and repaired anywhere', () => {
  const kinds = (Object.keys(RECIPES) as Craftable[]).filter((kind) => recipeOf(kind).skill === 'tailoring');
  expect(kinds).toHaveLength(14);
  for (const kind of kinds) {
    const things = materialsOf(kind).map(([material, amount], i) => item(1 + i, material, amount));
    const w = world(things, { tools: ['sewingkit'], tailoring: 1_000 });
    const here = { x: 128, y: 128 };
    w.sim.craft(w.ann, kind, here);
    const first = own(w.run(CRAFT_MS + TICK_MS), w.ann, 'made', 'rest');
    if (kind === 'cloth') {
      expect(first).toEqual([{ type: 'rest', id: w.ann, reason: 'target' }]);
      w.sim.craft(w.ann, kind, LOOM);
      expect(own(w.run(CRAFT_MS + TICK_MS), w.ann, 'made')).toMatchObject([{ kind, result: 'ordinary' }]);
    } else expect(first, kind).toEqual([{ type: 'made', kind, result: 'ordinary' }, { type: 'rest', id: w.ann }]);
    expect([w.count(kind), w.count(materialsOf(kind)[0]![0])], kind).toEqual([{ cloth: 2, bandage: 4 }[kind as string] ?? 1, 0]);
  }
  const w = world([item(1, 'hide', 9), item(2, 'studdedtunic', 1, { durability: 20, maximum: 200 })], { tools: ['sewingkit'], tailoring: 1_000 });
  w.sim.repair(w.ann, 2, { x: 128, y: 128 });
  expect(own(w.run(CRAFT_MS + TICK_MS), w.ann, 'repaired')).toEqual([{ type: 'repaired', kind: 'studdedtunic', success: true }]);
  expect([w.count('hide'), w.all().find(({ id }) => id === 2)!.durability]).toEqual([5, 160]);
});

test('thick hide cannot be worked below 60, and is used only when chosen', () => {
  for (const [tailoring, reason] of [[599, 'skill'], [600, undefined]] as const) {
    const w = world([item(1, 'hide', 2, { material: 'thick' }), item(2, 'hide', 2)], { tools: ['sewingkit'], tailoring, random: () => 0 });
    w.sim.craft(w.ann, 'leathercap', { x: 128, y: 128 }, 'thick');
    expect(own(w.run(CRAFT_MS + TICK_MS), w.ann, 'rest')).toEqual([{ type: 'rest', id: w.ann, ...(reason && { reason }) }]);
    expect(w.all().filter(({ kind }) => kind === 'leathercap').map(({ material }) => material)).toEqual(reason ? [] : ['thick']);
    expect(w.all().filter(({ kind }) => kind === 'hide').map(({ material }) => material)).toEqual(reason ? ['thick', null] : [null]);
  }
});

test('without the tool nothing is made, repaired or used up, and the player hears what is missing', () => {
  const things = [
    item(1, 'ingot', 20), item(2, 'log', 9), item(3, 'sword', 1, { durability: 9, maximum: 150 }), item(4, 'tinkertools', 1, { durability: 9, maximum: 150 }),
    item(5, 'bag', 1), item(6, 'hammer', 1, { owner: null, bag: 5 }), item(7, 'hammer', 1, { owner: null, x: 128, y: 128, expires: 1e9 }),
  ];
  const { sim, ann, run, all } = world(things, { tools: [] });
  const before = structuredClone(all());
  const rests = () => own(run(CRAFT_MS + TICK_MS), ann, 'rest', 'made', 'repaired');
  sim.craft(ann, 'sword', ANVIL);
  expect(rests()).toEqual([{ type: 'rest', id: ann, reason: 'needed', tool: 'hammer' }]);
  sim.repair(ann, 3, ANVIL);
  expect(rests()).toEqual([{ type: 'rest', id: ann, reason: 'needed', tool: 'hammer' }]);
  sim.repair(ann, 4, BENCH); // not with itself
  expect(rests()).toEqual([{ type: 'rest', id: ann, reason: 'needed', tool: 'tinkertools' }]);
  expect(all()).toEqual(before);

  sim.open(ann, 5);
  sim.move(ann, 6, 1, { in: 'pack', at: null });
  sim.craft(ann, 'sword', ANVIL);
  run(CRAFT_MS / 2);
  sim.move(ann, 6, 1, { in: 'ground', x: 128, y: 128 }); // too soon
  expect(rests()).toEqual([{ type: 'rest', id: ann, reason: 'needed', tool: 'hammer' }]);
});

test('every attempt and repair wears the most worn tool, and one that breaks still finishes its work', () => {
  for (const roll of [0, 0.99]) {
    const { sim, ann, run, all, count } = world([
      item(1, 'ingot', 100), item(2, 'hammer', 1), item(3, 'hammer', 1, { durability: 2, maximum: 90 }),
      item(4, 'sword', 1, { durability: 9, maximum: 150 }),
    ], { tools: [], skill: 300, random: () => roll });
    const hammers = () => all().filter(({ kind }) => kind === 'hammer').map(({ durability }) => durability ?? 150);
    sim.repair(ann, 4, ANVIL);
    expect(own(run(CRAFT_MS + TICK_MS), ann, 'repaired', 'wear')).toEqual([{ type: 'repaired', kind: 'sword', success: roll === 0 }]);
    expect(hammers()).toEqual([150, 1]);
    sim.craft(ann, 'sword', ANVIL);
    expect(own(run(CRAFT_MS + TICK_MS), ann, 'made', 'wear')).toMatchObject([{ type: 'made', kind: 'sword' }, { type: 'wear', kind: 'hammer', broken: true }]);
    expect(hammers()).toEqual([150]);
    expect(count('sword')).toBe(roll === 0 ? 2 : 1);
    sim.craft(ann, 'sword', ANVIL);
    run(CRAFT_MS + TICK_MS);
    expect(hammers()).toEqual([149]);
  }
});

test('recycling gives back half of the main material, however worn the thing is, and teaches nothing', () => {
  const amounts = (Object.keys(RECIPES) as Craftable[]).filter((kind) => kindOf({ kind }).durability && kind !== 'pen').map((kind) => [kind, recycled({ kind })!.amount]);
  for (const [kind, amount] of amounts) expect(amount, String(kind)).toBe(Math.floor(materialsOf(kind as Craftable)[0]![1] / 2));
  expect(amounts).toContainEqual(['leathercap', 1]);
  expect((['crate', 'chair', 'table', 'chest'] as const).map((kind) => recycled({ kind }))).toEqual([4, 3, 5, 10].map((amount) => ({ kind: 'log', amount, material: undefined })));
  for (const kind of ['arrow', 'bandage', 'cloth', 'bag', 'ingot', 'gold', 'pen'] as const) expect(recycled({ kind }), kind).toBeNull();

  const w = world([item(1, 'crossbow', 1, { material: 'yew', maker: 'Bob', durability: 1, maximum: 9 }), item(2, 'log', 5)], { tools: ['saw'], random: () => 0 });
  w.sim.recycle(w.ann, 1, BENCH); // without any Carpentry
  expect(own(w.run(CRAFT_MS - TICK_MS), w.ann, 'recycled', 'rest')).toEqual([]);
  expect(own(w.run(2 * TICK_MS), w.ann, 'recycled', 'rest', 'learned')).toEqual([{ type: 'recycled', kind: 'crossbow', material: 'yew' }, { type: 'rest', id: w.ann }]);
  expect(w.all().map(({ kind, amount, material, durability }) => [kind, amount, material, durability]).sort())
    .toEqual([['log', 3, 'yew', null], ['log', 5, null, null], ['saw', 1, null, 149]]);
});

test('recycling is refused for what is worn, gives nothing, or lacks its station or tool', () => {
  const w = world([
    item(1, 'sword', 1, { slot: 'right' }), item(2, 'bag', 1), item(3, 'ingot', 5), item(4, 'dagger', 1), item(5, 'staff', 1),
    item(6, 'dagger', 1, { owner: 2 }), item(7, 'dagger', 1, { owner: null, x: 128, y: 128, expires: 1e9 }),
  ]);
  const before = structuredClone(w.all());
  const reason = (id: number, at = ANVIL) => {
    w.sim.recycle(w.ann, id, at);
    return own(w.run(CRAFT_MS + TICK_MS), w.ann, 'rest', 'recycled').map((message) => 'reason' in message && message.reason);
  };
  expect([1, 2, 3, 6, 7, 99].map((id) => reason(id))).toEqual([['takeoff'], ['unrecyclable'], ['unrecyclable'], ['tool'], ['tool'], ['tool']]);
  expect([reason(4, BENCH), reason(5, BENCH), reason(901, BENCH)]).toEqual([['target'], ['needed'], ['needed']]); // no saw, and no second set of tinker's tools
  expect(w.all()).toEqual(before);

  // What is put on or away after the work began stays.
  w.sim.recycle(w.ann, 4, ANVIL);
  w.run(CRAFT_MS / 2);
  w.sim.move(w.ann, 4, 1, { in: 'ground', x: 128, y: 128 });
  expect(own(w.run(CRAFT_MS), w.ann, 'rest')).toEqual([{ type: 'rest', id: w.ann, reason: 'tool' }]);
  expect([w.count('dagger'), w.count('ingot')]).toEqual([3, 5]);
});

test('what recycling gives falls to the ground when the backpack is full', () => {
  // From a bag, so nothing in the backpack makes room for it.
  const full = Array.from({ length: MAX_ITEMS - 2 }, (_, i) => item(10 + i, 'pickaxe', 1));
  const w = world([item(1, 'bag', 1), item(2, 'sword', 1, { owner: null, bag: 1 }), ...full], { tools: ['hammer'] });
  w.sim.recycle(w.ann, 2, ANVIL);
  w.run(CRAFT_MS + TICK_MS);
  expect(w.count('sword')).toBe(0);
  expect(w.all().filter(({ kind }) => kind === 'ingot')).toMatchObject([{ amount: 5, owner: null, bag: null, x: 128, y: 128 }]);
});

test('everyone near is told the tool that someone works with, and of what it is', () => {
  const { sim, ann, bob, run } = world([
    item(1, 'ingot', 50), item(2, 'hammer', 1, { material: 'copper', durability: 5, maximum: 150, maker: 'Ann' }), item(3, 'sword', 1, { durability: 10, maximum: 100 }), item(4, 'ore', 10),
  ]);
  const toldWhen = (begin: () => void) => {
    begin();
    const told = run(CRAFT_MS + GATHER_MS).filter(({ to }) => to === bob).map(({ message }) => message);
    return told.flatMap((message) => (message.type === 'work' ? [message.tool] : []));
  };
  const copper = { kind: 'hammer', material: 'copper' };
  expect(toldWhen(() => sim.craft(ann, 'dagger', ANVIL))).toEqual([copper]); // the most worn one
  expect(toldWhen(() => sim.repair(ann, 3, ANVIL))).toEqual([copper]);
  expect(toldWhen(() => sim.recycle(ann, 3, ANVIL))).toEqual([copper]);
  expect(toldWhen(() => sim.use(ann, 4, FORGE))).toEqual([undefined]); // ore is no tool
});

test('a poisoned blade keeps its poison through a repair', () => {
  const w = world([item(1, 'ingot', 9), item(2, 'dagger', 1, { durability: 20, maximum: 150, doses: 3 })], { skill: 1_000, tools: ['hammer'] });
  w.sim.repair(w.ann, 2, ANVIL);
  expect(own(w.run(CRAFT_MS + TICK_MS), w.ann, 'repaired')).toEqual([{ type: 'repaired', kind: 'dagger', success: true }]);
  expect(w.all().find(({ id }) => id === 2)).toMatchObject({ doses: 3 });
});
