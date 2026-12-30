import { expect, test } from 'vitest';
import { MAX_ITEMS } from '../shared/items.ts';
import { MONSTERS } from '../shared/monsters.ts';
import type { Point } from '../shared/tiles.ts';
import { EDGE } from '../shared/world.ts';
import { chestLoot, lootOf } from './monsters.ts';
import { CHEST_MS, TICK_MS } from './simulation.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

type World = ReturnType<typeof fightWorld>;
const EAST = 1, WEST = 5;
const PEACE = { spawnAreas: [] };
/** Two steps east of where everyone starts, and far away. */
const DOWN = { x: 130, y: 128 }, UP = { x: 200, y: 200 };
const BELOW = { x: 201, y: 200 }, ABOVE = { x: 129, y: 128 };
const stairs: [Point, Point][] = [[DOWN, BELOW], [UP, ABOVE]];
const CHEST = { x: 129, y: 128 };
const at = (w: World, id: number) => { const { x, y } = w.sim['present'].get(id)!.tile; return { x, y }; };
const refusals = (messages: ReturnType<World['run']>, id = ANN) => told(messages, id, 'refused').map(({ reason }) => reason);
const calm = (records: { x: number; y: number }[]) => { records[1]!.x = 100; };

test('whoever steps on stairs stands beside their other end, and nobody walks on by an older step', () => {
  const w = fightWorld({ map: { ...PEACE, stairs } });
  for (let i = 0; i < 4; i++) w.sim.step(ANN, EAST, true, 0);
  const seen = w.run(2_000);
  expect(at(w, ANN)).toEqual(BELOW);
  expect(told(seen, ANN, 'correct')).toEqual([{ type: 'correct', ...BELOW, z: 0, direction: EAST, epoch: 1 }]);
  expect(told(seen, BOB, 'leave')).toEqual([{ type: 'leave', id: ANN }]);
  expect(told(seen, ANN, 'leave')).toEqual([{ type: 'leave', id: BOB }]);
  expect(w.saved.get(ANN)).toMatchObject(BELOW);
  w.sim.step(ANN, WEST, true, 1);
  const back = w.run(1_000);
  expect(at(w, ANN)).toEqual(ABOVE);
  expect(told(back, BOB, 'enter')).toMatchObject([{ id: ANN, ...ABOVE }]);
});

test('what was meant to follow a step onto stairs still happens below', () => {
  const w = fightWorld({ map: { ...PEACE, stairs }, items: [item(1, 'healingpotion')], change: ([ann]) => { ann!.health = 20; } });
  for (let i = 0; i < 2; i++) w.sim.step(ANN, EAST, true, 0);
  w.sim.command(ANN, { type: 'drink', id: 1 });
  const seen = w.run(1_000);
  expect(at(w, ANN)).toEqual(BELOW);
  expect(refusals(seen)).toEqual([]);
  expect(told(seen, ANN, 'drank')).toHaveLength(1);
});

test('no monster appears on stairs', () => {
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [{ ...lair(DOWN.x, DOWN.y), width: 2 }], stairs }, random: () => 0 });
  expect(w.sim['monsters'].get(FOE)!.home).toEqual({ x: DOWN.x + 1, y: DOWN.y });
});

test('ghosts take stairs too', () => {
  const w = fightWorld({ map: { ...PEACE, stairs }, change: ([ann]) => { ann!.health = 0; } });
  for (let i = 0; i < 2; i++) w.sim.step(ANN, EAST, true, 0);
  w.run(1_000);
  expect(at(w, ANN)).toEqual(BELOW);
});

test('a monster neither steps on stairs nor stays after someone who took them', () => {
  // In a closed lane, where the only way to Ann leads over the stairs.
  const lane = Array.from({ length: 12 }, (_, i): [number, number, number] => [124 + i, 128, EDGE.N | EDGE.S | (i === 0 ? EDGE.W : i === 11 ? EDGE.E : 0)]);
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(133)], stairs, walls: lane }, change: ([ann]) => { ann!.health = 60; } });
  const foe = w.sim['monsters'].get(FOE)!;
  for (let i = 0; i < 40; i++) { w.run(); expect(foe.tile.x).toBeGreaterThan(DOWN.x); }
  expect(foe.target).not.toBeNull();
  for (let i = 0; i < 2; i++) w.sim.step(ANN, EAST, true, 0);
  w.run(1_000);
  expect(at(w, ANN)).toEqual(BELOW);
  expect(foe.target).toBeNull();
});

test('stairs end a spell, and a trade with someone left behind', () => {
  const w = fightWorld({ map: { ...PEACE, stairs }, items: [item(1, 'spellbook'), item(2, 'nightshade', { amount: 9 }), item(3, 'mandrake', { amount: 9 }), item(4, 'garlic', { amount: 9 }), item(5, 'ginseng', { amount: 9 })],
    change: (records) => { records[0]!.skills.magery = 1_000; records[0]!.mana = 60; records[0]!.attributes.intelligence = 60; for (const one of records) one.x = ABOVE.x; records[0]!.health = 20; } });
  w.sim.trade(ANN, { type: 'trade', id: BOB });
  w.sim.trade(BOB, { type: 'trade', id: ANN });
  expect(told(w.run(), ANN, 'trade')).not.toHaveLength(0);
  w.sim.step(ANN, EAST, true, 0);
  const seen = w.run(500);
  for (const id of [ANN, BOB]) expect(told(seen, id, 'tradeEnded')).toHaveLength(1);

  w.do(ANN, { type: 'cast', spell: 'heal', id: ANN });
  expect(told(w.run(), ANN, 'casting')).toHaveLength(1);
  w.sim.step(ANN, WEST, true, 1);
  const after = w.run(3_000);
  expect(at(w, ANN)).toEqual(ABOVE);
  expect(told(after, ANN, 'castingEnded')).toHaveLength(1);
  expect(told(after, ANN, 'spell')).toEqual([]);
});

/** Ann eight tiles from the lich, which she has hurt, and Bob out of its sight. */
const crypt = (options: Parameters<typeof fightWorld>[0] = {}) => {
  const w = fightWorld({
    random: () => 0, ...options, map: { spawnAreas: [lair(136, 128, 'lich')], ...options.map },
    change: (records) => { calm(records); options.change?.(records); },
  });
  lich(w).damage.set(w.sim['present'].get(ANN)!, 1);
  return w;
};
const lich = (w: World) => w.sim['monsters'].get(FOE)!;
const blowsOf = (messages: ReturnType<World['run']>) => told(messages, ANN, 'swing').filter(({ id }) => id === FOE);

test('the lich strikes with fire from eight tiles away and does not come closer, but not through a wall', () => {
  const w = crypt();
  const blows = blowsOf(w.run(8_000));
  expect(blows.length).toBeGreaterThanOrEqual(2);
  expect(blows.length).toBeLessThanOrEqual(3);
  expect(blows[0]).toMatchObject({ target: ANN, shot: true, blocked: false, damage: expect.any(Number) });
  expect(blows[0]!.damage).toBeGreaterThan(0);
  expect(lich(w).tile).toMatchObject({ x: 136, y: 128 });

  const wall = Array.from({ length: 41 }, (_, i): [number, number, number] => [132, 108 + i, EDGE.W]);
  const hidden = crypt({ map: { walls: wall } });
  expect(blowsOf(hidden.run(5_000))).toEqual([]);
  expect(lich(hidden).tile.x).toBeLessThan(136); // it looks for a way instead
});

test('the lich can miss, and a shield can stop its fire', () => {
  const results = (random: () => number, shield = false) => {
    const w = crypt({ random: () => 0, ...(shield && { items: [item(1, 'heater', { slot: 'left', durability: 150, maximum: 150 })] }), change: ([ann]) => { ann!.skills.parrying = 1_000; ann!.skills.swordsmanship = 1_000; } });
    w.sim['random' as never] = random as never;
    return new Set(blowsOf(w.run(7_000)).map(({ damage, blocked }) => (blocked ? 'block' : damage ? 'hit' : 'miss')));
  };
  expect(results(() => 0.99)).toEqual(new Set(['miss']));
  expect(results(() => 0, true)).toEqual(new Set(['block']));
});

test('the lich comes after an archer who stands beyond its reach', () => {
  const w = crypt({ change: ([ann]) => { ann!.x = 126; ann!.health = 60; } });
  expect(blowsOf(w.run(10_000))).not.toHaveLength(0);
});

test('the lich is back after half an hour, and leaves gold, steelstone, a potion and an ancient map', () => {
  const w = crypt({ people: ['Ann', 'Bob'], change: (records) => { records[0]!.x = 60; } });
  const { monsters } = w.sim as never as { monsters: World['sim']['monsters'] };
  w.sim['wound'](monsters.get(FOE)!, w.sim['present'].get(ANN)!, MONSTERS.lich.health);
  w.run(MONSTERS.lich.refillMs - 1_000);
  expect(monsters.present.size).toBe(0);
  w.run(2_000);
  expect([...monsters.present.values()].map(({ kind }) => kind)).toEqual(['lich']);
  for (const roll of [0, 0.5, 0.999]) {
    const [gold, ingots, potion, map, ...rest] = lootOf('lich', () => roll);
    expect(map).toEqual({ kind: 'ancientmap', amount: 1 });
    expect(rest.map(({ properties }) => properties !== undefined)).toEqual([true]);
    expect([gold!.kind, ingots!.kind, ingots!.material, potion!.amount]).toEqual(['gold', 'ingot', 'steelstone', 1]);
    expect(potion!.kind).toMatch(/potion$/);
    expect(gold!.amount).toBeGreaterThanOrEqual(100); expect(gold!.amount).toBeLessThanOrEqual(200);
    expect(ingots!.amount).toBeGreaterThanOrEqual(6); expect(ingots!.amount).toBeLessThanOrEqual(10);
  }
});

const chestRoom = (options: Parameters<typeof fightWorld>[0] = {}) => fightWorld({ random: () => 0, ...options, map: { ...PEACE, breakables: [[CHEST.x, CHEST.y, 'chest']], ...options.map } });
const open = (w: World, id = ANN) => w.do(id, { type: 'smash', ...CHEST });

test('the first to open a chest has all that is in it, and it fills again after half an hour', () => {
  const w = chestRoom();
  open(w); open(w, BOB); // in the same moment
  const seen = w.run();
  expect(told(seen, ANN, 'chest')).toEqual([{ type: 'chest', contents: [{ kind: 'ingot', material: 'silver', amount: 6 }, { kind: 'gold', amount: 20 }, { kind: 'sword', amount: 1, properties: { damage: 4, accuracy: 4 } }] }]);
  expect([...w.known.values()].find(({ kind }) => kind === 'sword')).toMatchObject({ owner: ANN, properties: { damage: 4, accuracy: 4 }, durability: 150, maximum: 150 });
  expect([w.count('ingot', ANN), w.count('gold', ANN), w.gold]).toEqual([6, 20, 20]);
  expect(refusals(seen, BOB)).toEqual(['empty']);
  expect(told(seen, BOB, 'breaks')).toEqual([{ type: 'breaks', ...CHEST, by: ANN }]);
  expect(told(w.run(CHEST_MS - 3 * TICK_MS), BOB, 'mends')).toEqual([]);
  expect(told(w.run(4 * TICK_MS), BOB, 'mends')).toHaveLength(1);
  open(w, BOB);
  expect(told(w.run(), BOB, 'chest')).toHaveLength(1);
});

test('a chest opens only from the next tile, for the living, and for whom nothing hunts', () => {
  const far = chestRoom({ change: ([ann]) => { ann!.x = 127; } });
  open(far);
  expect(refusals(far.run())).toEqual(['far']);
  const dead = chestRoom({ change: ([ann]) => { ann!.health = 0; } });
  open(dead);
  expect(refusals(dead.run())).toEqual(['ghost']);
  const hunted = chestRoom({ map: { spawnAreas: [lair(133)] }, people: ['Ann'] });
  hunted.run(3_000);
  open(hunted);
  expect(refusals(hunted.run())).toEqual(['hunted']);
  expect(hunted.count('gold')).toBe(0);
});

test('what does not fit into the backpack lies at the feet of who opened the chest', () => {
  const w = chestRoom({ items: Array.from({ length: MAX_ITEMS }, (_, i) => item(i + 1, 'sword', { durability: 9, maximum: 9 })) });
  open(w);
  w.run();
  expect([w.count('ingot', ANN), w.count('ingot'), w.count('gold', ANN), w.count('gold')]).toEqual([0, 6, 0, 20]);
  expect([...w.known.values()].filter(({ kind }) => kind === 'gold')).toMatchObject([{ x: 128, y: 128, owner: null }]);
});

test('chests hold one of three materials, and some gold', () => {
  const amounts: Record<string, number[]> = {};
  for (let i = 0; i < 3_000; i++) for (const { kind, material, properties, amount } of chestLoot(Math.random)) if (!properties) (amounts[`${material ?? ''} ${kind}`] ??= []).push(amount);
  const ranges = Object.fromEntries(Object.entries(amounts).map(([what, all]) => [what, [Math.min(...all), Math.max(...all)]]));
  expect(ranges).toEqual({ 'silver ingot': [6, 10], 'steelstone ingot': [4, 8], 'yew log': [6, 10], ' gold': [20, 40] });
});
