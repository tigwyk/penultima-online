import { expect, test } from 'vitest';
import { MONSTERS } from '../shared/monsters.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import { distance } from '../shared/world.ts';
import { LEASH, REFILL_MS, beyond, lootOf } from './monsters.ts';
import { FIGHT_MS, LINGER_MS, Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { ANN, BOB, FOE, dressed, fightWorld, item, lair, told } from './test-fights.ts';

const SWORD = item(1, 'sword', { slot: 'right' });
const strong = (records: { skills: { swordsmanship: number }; health: number; attributes: { strength: number; dexterity: number } }[]) => {
  Object.assign(records[0]!.attributes, { strength: 100, dexterity: 100 });
  records[0]!.skills.swordsmanship = 1_000;
  records[0]!.health = 100;
};

test('an area is full from the start, never fuller, and a dead monster is replaced after its time, out of sight', () => {
  const area = lair(128, 128, 'skeleton', 3);
  const w = fightWorld({ people: ['Ann'], items: [SWORD], change: strong, random: () => 0, map: { spawnAreas: [{ ...area, x: 129 }, { ...area, x: 200 }] } });
  const near = () => told(w.first, ANN, 'enter').filter(({ monster }) => monster).map(({ id }) => id);
  expect(near()).toHaveLength(3);
  const seen = new Map(told(w.first, ANN, 'enter').map((m) => [m.id, m]));
  let died = 0;
  for (let i = 0; i < REFILL_MS / TICK_MS - 100 && died === 0; i++) {
    w.do(ANN, { type: 'attack', id: near()[0]! });
    died = told(w.run(), ANN, 'leave').filter((m) => m.died).length;
  }
  expect(died).toBe(1);
  expect(told(w.run(REFILL_MS - 2 * TICK_MS), ANN, 'enter')).toEqual([]);
  const [next] = told(w.run(3 * TICK_MS), ANN, 'enter'); // in sight, since no tile there is not
  expect(next!.monster).toBe('skeleton');
  expect(seen.has(next!.id)).toBe(false);
});

test('thousands of random ticks: nobody blocked, indoors, beyond the limit or on the same tile', () => {
  const some = (n: number) => Math.floor(Math.random() * n);
  const area = { monster: 'skeleton', limit: 12, x: 120, y: 120, width: 14, height: 14 } as const;
  const map = testMap({
    spawnAreas: [area], inn: { x: 134, y: 120, width: 6, height: 14 },
    sources: Array.from({ length: 300 }, () => [100 + some(60), 100 + some(60), 'rock'] as [number, number, 'rock']).filter(([x, y]) => x !== 128 || y !== 128),
  });
  const people = ['Ann', 'Bob', 'Cid'];
  // With enough health to be hunted all the time.
  const w = fightWorld({ people, change: (all) => all.forEach((one) => { one.attributes.strength = 200_000; one.health = 100_000; }) });
  const sim = new Simulation({ random: Math.random, map, characters: [...w.saved.values()], items: people.map((_, i) => ({ ...SWORD, id: i + 1, owner: i + 1 })) });
  for (const name of people) sim.join(name);
  const at = people.map(() => ({ x: 128, y: 128 }));
  const monsters = new Map<number, { x: number; y: number }>();
  const seen = { steps: 0, swings: 0, furthest: 0 };
  let going = people.map(() => some(8) as Direction);
  for (let now = 0; now < 1_200_000; now += TICK_MS) {
    if (some(30) === 0) going = people.map((_, i) => (some(3) && distance(at[i]!, { x: 127, y: 127 }) > 15 ? towards(at[i]!) : some(8) as Direction));
    for (const [i] of people.entries()) sim.step(i + 1, going[i]!, some(2) === 0, epochs[i] ?? 0);
    if (some(20) === 0 && monsters.size > 0) sim.command(1 + some(3), { type: 'attack', id: [...monsters.keys()][some(monsters.size)]! });
    for (const { to, message } of sim.tick(now)) {
      if (message.type === 'correct') { epochs[to - 1] = message.epoch; at[to - 1] = message; }
      if (message.type === 'enter' && message.monster) monsters.set(message.id, message);
      if (message.type === 'leave') monsters.delete(message.id);
      if (message.type === 'swing') seen.swings++;
      if (message.type !== 'step') continue;
      if (message.id > 0) at[message.id - 1] = message;
      else {
        monsters.set(message.id, message);
        seen.steps++;
        seen.furthest = Math.max(seen.furthest, beyond(area, message));
        expect(map.isOpen(message)).toBe(true);
        expect(map.buildingAt(message)).toBeNull();
      }
    }
    for (const change of sim.takeChanges().characters) at[change.id - 1] = change;
    expect(monsters.size).toBeLessThanOrEqual(area.limit);
    if (now % 5_000 === 0) expect(new Set([...monsters.values()].map(({ x, y }) => `${x},${y}`)).size).toBe(monsters.size);
  }
  expect(seen.steps).toBeGreaterThan(1_000);
  expect(seen.swings).toBeGreaterThan(20);
  expect(seen.furthest).toBeGreaterThan(5);
  expect(seen.furthest).toBeLessThanOrEqual(LEASH);
}, 60_000);
const epochs: number[] = [];
const towards = ({ x, y }: { x: number; y: number }): Direction => (x > 127 ? (y > 127 ? 6 : 4) : (y > 127 ? 0 : 2));

test('a monster notices, chases and strikes, but not through rock', () => {
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(133)] } });
  const messages = w.run(10_000);
  expect(told(messages, ANN, 'step').length).toBeGreaterThanOrEqual(3);
  expect(told(messages, ANN, 'swing').some(({ id, target }) => id === FOE && target === ANN)).toBe(true);

  const behind = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(133)], sources: Array.from({ length: 21 }, (_, i) => [131, 118 + i, 'rock']) } });
  expect(told(behind.run(10_000), ANN, 'step')).toEqual([]);
});

test('one that cannot reach its enemy goes home, cannot be hurt on the way, and is whole again there', () => {
  // An island: water all around Ann.
  const blocked = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => [128 + dx, 128 + dy] as [number, number])).filter(([x, y]) => x !== 128 || y !== 128);
  const w = fightWorld({
    people: ['Ann'], items: [item(2, 'bow', { slot: 'right' }), item(3, 'arrow', { amount: 500 })],
    map: { spawnAreas: [lair(138)], blocked }, change: strong,
  });
  w.do(ANN, { type: 'attack', id: FOE });
  let whole = 0;
  let hurt = false;
  for (let i = 0; i < 1_200; i++) {
    for (const { id, health } of told(w.run(), ANN, 'health')) {
      if (id !== FOE) continue;
      if (hurt && health === MONSTERS.skeleton.health) whole++;
      hurt = health < MONSTERS.skeleton.health;
    }
    if (whole) break;
  }
  expect(whole).toBe(1);
});

test('running away works, and the monster is back home and whole when its hunter returns', () => {
  const w = fightWorld({ people: ['Ann'], items: [SWORD], change: strong, random: () => 0.3, map: { spawnAreas: [lair()] } });
  w.do(ANN, { type: 'attack', id: FOE });
  expect(told(w.run(1_000), ANN, 'health').some(({ id, health }) => id === FOE && health < 50)).toBe(true);
  const messages: Outgoing[] = [];
  const run = (direction: Direction) => {
    for (let i = 0; i < 40; i++) {
      w.sim.step(ANN, direction, true, 0);
      messages.push(...w.run(200));
    }
  };
  run(5);
  expect(told(messages, ANN, 'leave')).toEqual([{ type: 'leave', id: FOE }]);
  expect(told(messages, ANN, 'target').at(-1)!.id).toBeNull();
  messages.length = 0;
  run(1);
  expect(told(messages, ANN, 'enter')).toMatchObject([{ id: FOE, x: 129, y: 128 }]);
  w.do(ANN, { type: 'attack', id: FOE });
  expect(told(w.run(), ANN, 'health').find(({ id }) => id === FOE)).toMatchObject({ health: 50 });
});

test('whoever leaves in a fight stays in the world and can be hurt, also in the inn', () => {
  const w = fightWorld({ random: () => 0.3, map: { inn: { x: 128, y: 128, width: 1, height: 1 }, spawnAreas: [lair(129)] } });
  w.run(3_000);
  const before = w.saved.get(ANN)!.health;
  expect(before).toBeLessThan(75);
  w.sim.disconnect(ANN);
  w.run(10_000);
  expect(w.saved.get(ANN)!.health).toBeLessThan(before);
  expect(told(w.run(1_000), BOB, 'leave')).toEqual([]);

  const calm = fightWorld({ map: { inn: { x: 128, y: 128, width: 1, height: 1 }, spawnAreas: [] } });
  calm.sim.disconnect(ANN);
  expect(told(calm.run(), BOB, 'leave')).toHaveLength(1);
  expect(LINGER_MS).toBeGreaterThan(FIGHT_MS);
});

test('armour and a shield keep off damage and wear out', () => {
  const struck = (items: Parameters<typeof fightWorld>[0] = {}) => {
    const w = fightWorld({ people: ['Ann'], random: () => 0.3, map: { spawnAreas: [lair(129, 128, 'knight')] }, ...items });
    const swings = told([...w.first, ...w.run(6_000)], ANN, 'swing').filter(({ target, damage }) => target === ANN && damage > 0);
    return { w, hits: swings.length, damage: swings[0]!.damage };
  };
  const bare = struck();
  const clad = struck({ items: [item(1, 'armour', { slot: 'body' }), item(2, 'shield', { slot: 'left' })] });
  expect(clad.damage).toBeLessThan(bare.damage * 0.65);
  expect(clad.w.known.get(1)!.durability).toBe(200 - clad.hits);
  expect(clad.w.known.get(2)!.durability).toBe(150 - clad.hits);
});

/** Fights one monster after another until dead, or until the time is up, and returns what came of it. */
export function duel(template: 'warrior' | 'archer', monster: 'skeleton' | 'knight') {
  const { record, items } = dressed(template);
  const w = fightWorld({
    people: ['Ann'], items, change: ([ann]) => { Object.assign(ann!, record); },
    map: { spawnAreas: [lair(template === 'archer' ? 136 : 130, 128, monster)] },
  });
  w.do(ANN, { type: 'attack', id: FOE });
  for (let i = 0; i < 3_000; i++) {
    const messages = w.run();
    if (told(messages, ANN, 'ghost').length > 0) return { won: false, health: 0, ms: w.now };
    if (told(messages, ANN, 'leave').some(({ died }) => died)) return { won: true, health: w.saved.get(ANN)!.health, ms: w.now };
  }
  return { won: false, health: w.saved.get(ANN)!.health, ms: w.now };
}

test('a new Warrior or Archer usually beats a skeleton and loses to a knight', () => {
  const FIGHTS = 200;
  const report: Record<string, { won: string; healthLeft: number; seconds: number }> = {};
  for (const template of ['warrior', 'archer'] as const) {
    for (const monster of ['skeleton', 'knight'] as const) {
      const fights = Array.from({ length: FIGHTS }, () => duel(template, monster));
      const won = fights.filter((fight) => fight.won);
      const mean = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) / Math.max(1, values.length));
      report[`${template} against ${monster}`] = {
        won: `${Math.round(100 * won.length / FIGHTS)}%`, healthLeft: mean(won.map(({ health }) => health)), seconds: mean(fights.map(({ ms }) => ms / 1000)),
      };
      if (monster === 'skeleton') expect(won.length / FIGHTS, template).toBeGreaterThan(0.8);
      else expect(won.length / FIGHTS, template).toBeLessThan(0.3);
    }
  }
  console.table(report);
}, 60_000);

test('loot is what was agreed', () => {
  const sum = (kind: 'skeleton' | 'knight') => Array.from({ length: 3_000 }, () => lootOf(kind, Math.random)).flat();
  for (const [kind, least, most] of [['skeleton', 5, 15], ['knight', 40, 80]] as const) {
    const gold = sum(kind).filter((loot) => loot.kind === 'gold').map(({ amount }) => amount);
    expect([Math.min(...gold), Math.max(...gold)]).toEqual([least, most]);
  }
  expect(new Set(sum('knight').map(({ kind }) => kind))).toEqual(new Set(['gold', 'ingot', 'sword', 'shield']));
});
