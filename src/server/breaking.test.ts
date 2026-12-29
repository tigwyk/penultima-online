import { expect, test } from 'vitest';
import { GATHER_MS } from '../shared/gathering.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { testMap } from '../shared/test-map.ts';
import type { ItemRecord } from './items.ts';
import { REGROW_MS } from './resources.ts';
import { Simulation, TICK_MS, WRECK_MS, type World } from './simulation.ts';
import { character } from './test-people.ts';

const AXE = 1;
const TREE = { x: 128, y: 126 };
const BARREL = { x: 130, y: 128 };
const FAR_BARREL = { x: 133, y: 128 };
const axe: ItemRecord = {
  id: AXE, kind: 'axe', amount: 1, owner: 1, bag: null, slot: null, x: 0, y: 0, z: 0, expires: null, maker: null, durability: null, maximum: null, material: null,
};
const map = testMap({ sources: [[TREE.x, TREE.y, 'tree']], breakables: [[BARREL.x, BARREL.y, 'barrel'], [FAR_BARREL.x, FAR_BARREL.y, 'crate']] });

/** Ann and Bob at (128, 128), Ann with an axe. Every attempt succeeds. */
function world(saved: Partial<World> = {}, on = map) {
  const people = [character(1, 'Ann'), character(2, 'Bob')];
  for (const { attributes } of people) attributes.strength = 100;
  const sim = new Simulation({ random: () => 0, map: on, characters: people, items: [axe], ...saved });
  let now = 0;
  const run = (ms: number) => {
    const messages: { to: number; message: ServerMessage }[] = [];
    for (const end = now + ms; now < end;) messages.push(...sim.tick(now += TICK_MS));
    return (id: number) => messages.filter(({ to, message }) => to === id && ['broken', 'breaks', 'mends', 'refused'].includes(message.type)).map(({ message }) => message);
  };
  return { sim, ann: sim.join('Ann'), bob: sim.join('Bob'), run };
}

/** Until Ann has taken the last piece. */
function fell({ sim, ann, run }: ReturnType<typeof world>) {
  sim.use(ann, AXE, TREE);
  return run(8 * GATHER_MS);
}

test('a tree falls with its last piece, for everyone, and returns when a piece has grown back', () => {
  const w = world();
  const seen = fell(w);
  for (const id of [w.ann, w.bob]) expect(seen(id)).toEqual([{ type: 'breaks', ...TREE }]);
  w.sim.disconnect(w.bob);
  w.sim.join('Bob');
  w.run(9 * 60_000);
  const back = w.run(11 * 60_000 + TICK_MS);
  for (const id of [w.ann, w.bob]) expect(back(id)).toEqual([{ type: 'mends', ...TREE }]);
  w.sim.use(w.ann, AXE, TREE);
  expect(w.run(2 * GATHER_MS)(w.ann)).toEqual([{ type: 'breaks', ...TREE }]); // there was only that one
});

test('whoever arrives later learns what is broken, also after a restart', () => {
  const w = world();
  w.sim.disconnect(w.bob);
  fell(w);
  w.sim.join('Bob');
  expect(w.run(TICK_MS)(w.bob)).toEqual([{ type: 'broken', tiles: [TREE] }]);

  const { resources, time } = w.sim.takeChanges();
  expect(world({ resources, time }).run(TICK_MS)(1)).toEqual([{ type: 'broken', tiles: [TREE] }]);
  expect(world({ resources, time: time + REGROW_MS }).run(TICK_MS)(1)).toEqual([]);
  // The tree is gone from the map since.
  expect(world({ resources, time }, testMap()).run(TICK_MS)(1)).toEqual([]);
});

test('one blow breaks a barrel, which gives nothing, still blocks and is back in ten minutes', () => {
  const { sim, ann, bob, run } = world();
  run(TICK_MS);
  sim.takeChanges();
  sim.command(ann, { type: 'smash', ...BARREL });
  const seen = run(TICK_MS);
  for (const id of [ann, bob]) expect(seen(id)).toEqual([{ type: 'breaks', ...BARREL, by: ann }]);
  expect(sim.takeChanges().items).toEqual([]);
  sim.command(bob, { type: 'smash', ...BARREL });
  expect(run(TICK_MS)(bob)).toEqual([{ type: 'refused', reason: 'gone' }]);
  expect(run(WRECK_MS - 3 * TICK_MS)(ann)).toEqual([]);
  expect(run(3 * TICK_MS)(ann)).toEqual([{ type: 'mends', ...BARREL }]);
  sim.command(bob, { type: 'smash', ...BARREL });
  expect(run(TICK_MS)(bob)).toEqual([{ type: 'breaks', ...BARREL, by: bob }]);
});

test('nothing else can be smashed, nor from afar or by a ghost', () => {
  const { sim, ann, run } = world();
  const refusal = (target: { x: number; y: number }) => {
    sim.command(ann, { type: 'smash', ...target });
    return run(TICK_MS)(ann);
  };
  for (const target of [TREE, { x: 129, y: 128 }, { x: 2 ** 31 - 1, y: 0 }]) expect(refusal(target)).toEqual([{ type: 'refused', reason: 'gone' }]);
  expect(refusal(FAR_BARREL)).toEqual([{ type: 'refused', reason: 'far' }]);
  const dead = new Simulation({ random: () => 0, map, characters: [{ ...character(1, 'Ann'), health: 0 }] });
  dead.join('Ann');
  dead.command(1, { type: 'smash', ...BARREL });
  expect(dead.tick(TICK_MS).map(({ message }) => message).filter(({ type }) => ['refused', 'breaks'].includes(type))).toEqual([{ type: 'refused', reason: 'ghost' }]);
});
