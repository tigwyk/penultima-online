import { expect, test } from 'vitest';
import { GATHER_MS } from '../shared/gathering.ts';
import { MAX_ITEMS, carryLimit } from '../shared/items.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import { EDGE } from '../shared/world.ts';
import type { ItemRecord } from './items.ts';
import { REGROW_MS, Resources } from './resources.ts';
import { Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';

const PICKAXE = 1, AXE = 2;
const ROCK = { x: 130, y: 128 };
const TREE = { x: 128, y: 126 };
const SE = 1 as Direction;
const NW = 5 as Direction;

const item = (id: number, change: Partial<ItemRecord>): ItemRecord => ({
  id, kind: 'pickaxe', amount: 1, owner: null, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null, maker: null, durability: null, maximum: null, material: null, ...change,
});

/** Ann and Bob at (128, 128), each with a pickaxe and an axe: items 1 and 2, and 3 and 4. Every attempt succeeds. */
function world(options: Partial<ConstructorParameters<typeof Simulation>[0]> = {}) {
  const people = [character(1, 'Ann'), character(2, 'Bob')];
  for (const { attributes } of people) attributes.strength = 100;
  const sim = new Simulation({
    random: () => 0,
    map: testMap({ sources: [[ROCK.x, ROCK.y, 'rock'], [TREE.x, TREE.y, 'tree']] }),
    characters: people,
    items: [item(1, { owner: 1 }), item(2, { owner: 1, kind: 'axe', x: 32 }),
      item(3, { owner: 2 }), item(4, { owner: 2, kind: 'axe', x: 32 })],
    ...options,
  });
  const ann = sim.join('Ann');
  const bob = sim.join('Bob');
  let now = 0;
  /** Runs the clock and returns every message. */
  const run = (ms: number) => {
    const messages: Outgoing[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    return messages;
  };
  run(TICK_MS);
  return { sim, ann, bob, run };
}

const own = (messages: Outgoing[], id: number) => messages.filter(({ to }) => to === id).map((m) => m.message);
const reasons = (messages: Outgoing[], id: number) =>
  own(messages, id).flatMap((m) => (m.type === 'rest' ? [m.reason] : []));
const ofType = (messages: Outgoing[], id: number, ...types: ServerMessage['type'][]) =>
  own(messages, id).filter(({ type }) => types.includes(type));

/** How much of one kind exists, also on the ground, in what changed since the last call. */
function counter(sim: Simulation) {
  const known = new Map<number, ItemRecord>();
  return (kind: string) => {
    const { items, removedItems } = sim.takeChanges();
    for (const record of items) known.set(record.id, record);
    for (const id of removedItems) known.delete(id);
    return [...known.values()].filter((record) => record.kind === kind)
      .reduce((sum, { amount }) => sum + amount, 0);
  };
}

test('work gives one piece every two seconds until a step ends it, and everyone near sees it', () => {
  const { sim, ann, bob, run } = world();
  const count = counter(sim);
  sim.use(ann, PICKAXE, ROCK);
  let messages = run(GATHER_MS - TICK_MS);
  const work = { type: 'work', id: ann, direction: SE, tool: { kind: 'pickaxe' } };
  expect(ofType(messages, ann, 'work')).toEqual([work]);
  expect(ofType(messages, bob, 'work')).toEqual([work]);
  expect(count('ore')).toBe(0);
  run(2 * TICK_MS);
  expect(count('ore')).toBe(1);
  run(2 * GATHER_MS);
  expect(count('ore')).toBe(3);
  sim.disconnect(bob);
  sim.join('Bob');
  expect(ofType(run(TICK_MS), bob, 'enter')).toMatchObject([{ id: ann, working: true, tool: { kind: 'pickaxe' } }]);

  sim.step(ann, NW, true, 0);
  messages = run(TICK_MS);
  expect(ofType(messages, bob, 'rest', 'step').map(({ type }) => type)).toEqual(['rest', 'step']);
  expect(reasons(messages, ann)).toEqual([undefined]);
  run(3 * GATHER_MS);
  expect(count('ore')).toBe(3);
});

test('an axe gives logs, and stopping ends the work', () => {
  const { sim, ann, run } = world();
  const count = counter(sim);
  sim.use(ann, AXE, TREE);
  run(GATHER_MS + TICK_MS);
  sim.stop(ann);
  expect(reasons(run(3 * GATHER_MS), ann)).toEqual([undefined]);
  expect(count('log')).toBe(1);
});

test('asking again and again does not speed the work up', () => {
  const { sim, ann, run } = world();
  const count = counter(sim);
  for (let i = 0; i < 100; i++) {
    sim.use(ann, PICKAXE, ROCK);
    run(TICK_MS);
  }
  expect(count('ore')).toBe(4); // ten seconds; the fifth is not quite done
  // Nor does going from one thing to another and back.
  for (let i = 0; i < 100; i++) {
    sim.use(ann, i % 2 ? PICKAXE : AXE, i % 2 ? ROCK : TREE);
    run(TICK_MS);
  }
  expect([count('ore'), count('log')]).toEqual([4, 0]);
});

test('the wrong tool, target or place is refused and gives nothing', () => {
  const { sim, ann, run } = world({
    map: testMap({
      sources: [[130, 128, 'rock'], [128, 126, 'tree'], [131, 131, 'rock'], [126, 128, 'rock']],
      walls: [[126, 128, EDGE.E], [126, 127, EDGE.E], [126, 129, EDGE.E], [127, 126, EDGE.S], [127, 130, EDGE.N],
        [126, 127, EDGE.E | EDGE.S], [126, 129, EDGE.E | EDGE.N]],
    }),
  });
  const count = counter(sim);
  const refused = (id: number, x: number, y: number) => {
    sim.use(ann, id, { x, y });
    return reasons(run(GATHER_MS + TICK_MS), ann);
  };
  expect(refused(AXE, 130, 128)).toEqual(['target']);
  expect(refused(PICKAXE, 128, 126)).toEqual(['target']);
  expect(refused(PICKAXE, 128, 129)).toEqual(['target']);
  expect(refused(PICKAXE, 2 ** 31 - 1, 0)).toEqual(['target']);
  expect(refused(PICKAXE, 131, 131)).toEqual(['far']);
  expect(refused(PICKAXE, 126, 128)).toEqual(['far']); // behind a wall
  expect(refused(3, 130, 128)).toEqual(['tool']); // Bob's
  expect(refused(999, 130, 128)).toEqual(['tool']);
  expect([count('ore'), count('log')]).toEqual([0, 0]);
});

test('work ends when the tool is gone, also when it is in a dropped bag', () => {
  const { sim, ann, run } = world({
    items: [item(1, { owner: 1, kind: 'bag' }), item(2, { bag: 1 })],
  });
  const count = counter(sim);
  sim.use(ann, 2, ROCK);
  run(GATHER_MS + TICK_MS);
  sim.move(ann, 1, 1, { in: 'ground', x: 128, y: 128 });
  expect(reasons(run(GATHER_MS), ann)).toEqual(['tool']);
  expect(count('ore')).toBe(1);
});

test('work ends when the character is overloaded or leaves', () => {
  // One lump below the limit; the second is too much.
  const free = carryLimit(100) - 1_000 - 200;
  const { sim, ann, bob, run } = world({
    items: [item(1, { owner: 1 }), item(2, { owner: 1, kind: 'gold', amount: free / 2 }), item(3, { owner: 2 })],
  });
  const count = counter(sim);
  sim.use(ann, PICKAXE, ROCK);
  const messages = run(4 * GATHER_MS);
  expect(reasons(messages, ann)).toEqual(['heavy']);
  expect(reasons(messages, bob)).toEqual([undefined]);
  expect(ofType(messages, ann, 'load').at(-1)).toMatchObject({ weight: carryLimit(100) + 200 });
  expect(count('ore')).toBe(2);
  sim.use(ann, PICKAXE, ROCK);
  expect(reasons(run(TICK_MS), ann)).toEqual(['heavy']);

  sim.use(bob, 3, ROCK);
  run(TICK_MS);
  sim.disconnect(bob);
  expect(ofType(run(3 * GATHER_MS), ann, 'rest')).toEqual([{ type: 'rest', id: bob }]);
  expect(count('ore')).toBe(2);
});

test('with a full backpack the results fall at the feet, onto one pile', () => {
  const { sim, ann, run } = world({
    items: Array.from({ length: MAX_ITEMS }, (_, i) => item(i + 1, i ? { owner: 1, kind: 'arrow' } : { owner: 1 })),
  });
  sim.use(ann, PICKAXE, ROCK);
  run(2 * GATHER_MS + TICK_MS);
  const ore = sim.takeChanges().items.filter(({ kind }) => kind === 'ore');
  expect(ore).toMatchObject([{ amount: 2, owner: null, bag: null, x: 128, y: 128 }]);
});

test('two who work the last piece in the same tick get one, and the other is told', () => {
  const { sim, ann, bob, run } = world();
  const count = counter(sim);
  sim.use(ann, PICKAXE, ROCK);
  sim.use(bob, 3, ROCK);
  const messages = run(60_000);
  const total = count('ore');
  expect(total).toBeGreaterThanOrEqual(3);
  expect(total).toBeLessThanOrEqual(7); // the rock's, and one that grew back meanwhile
  expect([...reasons(messages, ann), ...reasons(messages, bob)].filter(Boolean)).toEqual(['empty', 'empty']);
  const told = { type: 'rest', id: ann, reason: 'empty', at: ROCK };
  expect(ofType(messages, ann, 'rest')).toContainEqual(told); // which one, so that the client can pass over it
  sim.use(ann, PICKAXE, ROCK);
  expect(ofType(run(TICK_MS), ann, 'rest')).toEqual([told]);
});

test('attempts fail at a low skill, and failures cost the rock nothing', () => {
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) / 2 ** 24;
  };
  const { sim, ann, run } = world({ random });
  const count = counter(sim);
  sim.use(ann, PICKAXE, ROCK);
  run(20 * GATHER_MS + TICK_MS);
  expect(count('ore')).toBeGreaterThan(0); // about four at a skill of 0
  expect(count('ore')).toBeLessThan(10);
  expect(sim.takeChanges().resources.length).toBeLessThanOrEqual(2);
});

test('each rock and tree holds 3 to 6 of its own, regrows evenly in an hour and never gives more', () => {
  const sizes = new Set<number>();
  for (let x = 0; x < 40; x++) {
    const resources = new Resources([], () => 0);
    const tile = { x, y: 9 };
    const empty = (time: number) => {
      let taken = 0;
      while (resources.take('rock', tile, time)) taken++;
      return taken;
    };
    const size = empty(1_000.3);
    sizes.add(size);
    expect(empty(1_000.3 + REGROW_MS / size - 1)).toBe(0);
    expect(empty(1_000.3 + REGROW_MS / size)).toBe(1);
    expect(empty(1_000.3 + REGROW_MS / 2)).toBe(Math.floor(size / 2) - 1);
    expect(empty(1_000.3 + 3 * REGROW_MS)).toBe(size); // not more, however long it is left alone
    expect(resources.has('tree', tile, 0)).toBe(true); // trees are counted apart
  }
  expect(REGROW_MS).toBe(60 * 60_000);
  expect([...sizes].sort()).toEqual([3, 4, 5, 6]);
});

test('emptying a rock takes nothing from the one beside it', () => {
  const resources = new Resources([], () => 0);
  const untouched = new Resources([], () => 0);
  const empty = (from: Resources, x: number) => {
    let taken = 0;
    while (from.take('rock', { x, y: 9 }, 0)) taken++;
    return taken;
  };
  empty(resources, 8);
  expect(resources.has('rock', { x: 8, y: 9 }, 0)).toBe(false);
  expect(empty(resources, 9)).toBe(empty(untouched, 9));
});

test('a tree carries on regrowing from what was saved', () => {
  const before = new Resources([], () => 0);
  const tile = { x: 5, y: 5 };
  let size = 0;
  while (before.take('tree', tile, 0)) size++;
  const saved = before.takeChanges();
  expect(saved.map(({ source }) => source).sort()).toEqual(['tree', 'tree area']);
  expect(before.takeChanges()).toEqual([]);
  const after = new Resources(saved, () => 0);
  expect(after.has('tree', tile, 0)).toBe(false);
  let regrown = 0;
  while (after.take('tree', tile, REGROW_MS / 2 + 1)) regrown++;
  expect(regrown).toBe(Math.floor(size / 2));
});
