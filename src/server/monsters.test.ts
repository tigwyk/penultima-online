import { expect, test } from 'vitest';
import { PLACES } from '../shared/armour.ts';
import { MONSTERS, type MonsterKind } from '../shared/monsters.ts';
import { offerFor } from '../shared/shop.ts';
import { maxHealth } from '../shared/skills.ts';
import { testMap } from '../shared/test-map.ts';
import type { Direction } from '../shared/tiles.ts';
import { contains, tilesIn } from '../shared/world-map.ts';
import { WALK_MS, canStep, distance, distancesTo, neighbour } from '../shared/world.ts';
import type { ItemRecord } from './items.ts';
import { loadMap } from './load-map.ts';
import { FRIGHT_MS, LEASH, REFILL_MS, STAY_MS, beyond, lootOf } from './monsters.ts';
import { FIGHT_MS, LINGER_MS, Simulation, TICK_MS, type Outgoing } from './simulation.ts';
import { character } from './test-people.ts';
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
    map: { spawnAreas: [lair(138)], blocked }, // Ann is weak, or lucky arrows would kill it before it is home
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

test('armour keeps off damage, and only the piece that is struck wears', () => {
  const struck = (items: Parameters<typeof fightWorld>[0] = {}) => {
    const w = fightWorld({ people: ['Ann'], random: () => 0.3, map: { spawnAreas: [lair(129, 128, 'knight')] }, ...items });
    const swings = told([...w.first, ...w.run(6_000)], ANN, 'swing').filter(({ target, damage }) => target === ANN && damage > 0);
    return { w, hits: swings.length, damage: swings[0]!.damage };
  };
  const bare = struck();
  const clad = struck({ items: [item(1, 'platetunic', { slot: 'chest' }), item(3, 'plateleggings', { slot: 'legs' }), item(4, 'platehelm', { slot: 'head' })] });
  expect(clad.damage).toBeLessThan(bare.damage * 0.85);
  expect(clad.w.known.get(1)!.durability).toBe(200 - clad.hits);
  expect([3, 4].map((id) => clad.w.known.get(id)!.durability)).toEqual([null, null]); // as new
});

/** Fights one monster after another until dead, or until the time is up, and returns what came of it. */
export function duel(template: 'warrior' | 'archer', monster: MonsterKind, count = 1) {
  const { record, items } = dressed(template);
  const w = fightWorld({
    people: ['Ann'], items, change: ([ann]) => { Object.assign(ann!, record); },
    map: { spawnAreas: [lair(template === 'archer' ? 136 : monster === 'boar' ? 129 : 130, 128, monster, count)] },
  });
  let left = count;
  w.do(ANN, { type: 'attack', id: FOE });
  for (let i = 0; i < 3_000; i++) {
    const messages = w.run();
    if (told(messages, ANN, 'ghost').length > 0) return { won: false, health: 0, ms: w.now };
    if (!told(messages, ANN, 'leave').some(({ died }) => died)) continue;
    if (--left === 0) return { won: true, health: w.saved.get(ANN)!.health, ms: w.now };
    w.do(ANN, { type: 'attack', id: FOE - (count - left) });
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

test('how a new Warrior and Archer fare against wolves and a bear', () => {
  const FIGHTS = 200;
  const report: Record<string, Record<string, string>> = {};
  const share: Record<string, number> = {};
  for (const template of ['warrior', 'archer'] as const) {
    for (const [monster, count] of [['boar', 1], ['wolf', 1], ['wolf', 2], ['wolf', 3], ['bear', 1]] as const) {
      const won = Array.from({ length: FIGHTS }, () => duel(template, monster, count)).filter((fight) => fight.won).length / FIGHTS;
      (report[template] ??= {})[`${count} ${monster}`] = `${Math.round(100 * won)}%`;
      share[`${template} ${count} ${monster}`] = won;
    }
  }
  console.table(report);
  expect(share['warrior 1 boar']).toBeGreaterThan(0.9);
  expect(share['warrior 1 wolf']).toBeGreaterThan(0.9);
  expect(share['warrior 3 wolf']).toBeLessThan(0.5);
  expect(share['warrior 1 bear']).toBeLessThan(0.2);
}, 60_000);

test('a boar minds its own business until it is struck', () => {
  const w = fightWorld({ people: ['Ann'], items: [SWORD], map: { spawnAreas: [lair(129, 128, 'boar')] }, random: () => 0.3 });
  expect(told(w.run(20_000), ANN, 'swing')).toEqual([]);
  w.do(ANN, { type: 'attack', id: FOE });
  expect(told(w.run(6_000), ANN, 'swing').some(({ id, target }) => id === FOE && target === ANN)).toBe(true);
});

test('a wolf that hunts is joined by the others within 5 tiles, and by no others', () => {
  // Ann is at 128. The first sees her, the second is close to the first, the third is close only to the second.
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [lair(133, 128, 'wolf'), lair(138, 128, 'wolf'), lair(143, 128, 'wolf')] }, random: () => 0.9 });
  const came = new Set(told(w.run(1_500), ANN, 'step').filter(({ run }) => run).map(({ id }) => id));
  expect(came).toEqual(new Set([-1, -2]));
  const boars = fightWorld({ people: ['Ann'], items: [SWORD], map: { spawnAreas: [lair(129, 128, 'boar'), lair(133, 128, 'boar')] }, random: () => 0.3 });
  boars.do(ANN, { type: 'attack', id: -1 });
  expect(told(boars.run(5_000), ANN, 'step').filter(({ id, run }) => id === -2 && run)).toEqual([]);
});

test('a dog is with some flocks and not with others, and comes and goes where nobody sees it', () => {
  const flocks = Array.from({ length: 60 }, (_, i) => ({ ...lair(10 + (i % 20) * 4, 10 + Math.floor(i / 20) * 4, 'dog'), chance: 0.5 }));
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: flocks } });
  const dogs = () => new Set([...w.sim['monsters'].present.values()].map(({ place }) => place.area));
  const had = new Map(flocks.map((flock) => [flock, 0]));
  const TIMES = 20;
  for (let i = 0; i < TIMES; i++) {
    for (const flock of dogs()) had.set(flock as typeof flocks[number], had.get(flock as typeof flocks[number])! + 1);
    w.run(STAY_MS + 2 * TICK_MS);
  }
  const share = [...had.values()].reduce((sum, times) => sum + times, 0) / flocks.length / TIMES;
  expect(share).toBeGreaterThan(0.4);
  expect(share).toBeLessThan(0.6);
  for (const times of had.values()) expect(times > 0 && times < TIMES).toBe(true);
});

test('a dog stays while someone sees it, and strikes back without anyone\'s help', () => {
  let roll = 0;
  const w = fightWorld({ people: ['Ann'], items: [SWORD], random: () => roll, map: { spawnAreas: [{ ...lair(129, 128, 'dog'), chance: 0.5 }, lair(131, 128, 'sheep')] } });
  roll = 0.9; // it would stay away now
  expect(told(w.run(2 * STAY_MS), ANN, 'leave')).toEqual([]);
  roll = 0.3;
  expect(told(w.run(5_000), ANN, 'swing')).toEqual([]);
  w.do(ANN, { type: 'attack', id: -2 }); // the sheep
  expect(told(w.run(5_000), ANN, 'swing').filter(({ id }) => id === FOE)).toEqual([]);
  w.do(ANN, { type: 'attack', id: FOE });
  expect(told(w.run(5_000), ANN, 'swing').some(({ id, target }) => id === FOE && target === ANN)).toBe(true);
});

test('on the real map a struck animal gets away from someone who walks, and goes back to where it lives', async () => {
  const map = await loadMap();
  const TRIES = 25;
  const fromTown = distancesTo(map, map.size, tilesIn(map.spawn).find((tile) => map.isOpen(tile))!);
  const report: Record<string, Record<string, number>> = {};
  for (const kind of ['chicken', 'sheep', 'cow', 'deer'] as const) {
    const areas = map.spawnAreas.filter(({ monster }) => monster === kind);
    const gaps: number[] = [];
    let strayed = 0;
    for (let i = 0; i < TRIES; i++) {
      const area = { ...areas[i % areas.length]!, limit: 1 };
      const open = tilesIn(area).filter(({ x, y }) => fromTown[y * map.size + x]! >= 0);
      const here = Object.create(map, { spawnAreas: { value: [area] }, altar: { value: null } }) as typeof map;
      const start = open[Math.floor(Math.random() * open.length)]!;
      const sim = new Simulation({ random: Math.random, map: here, items: [], characters: [{ ...character(ANN, 'Ann'), ...start }] });
      sim.join('Ann');
      let [ann, animal, epoch, now, struckAt] = [start as { x: number; y: number }, null as { x: number; y: number } | null, 0, 0, Infinity];
      const tick = () => {
        for (const { message } of sim.tick(now += TICK_MS)) {
          if (message.type === 'correct') ({ epoch } = message);
          if (message.type === 'correct') ann = message;
          if (message.type === 'enter' && message.monster) animal = message;
          if (message.type === 'leave') animal = null;
          if (message.type === 'step') animal = message;
          if (message.type === 'swing' && message.damage > 0) struckAt = Math.min(struckAt, now);
          if (message.type === 'swing') expect(message.id).toBe(ANN);
        }
      };
      const centre = { x: area.x + area.width / 2, y: area.y + area.height / 2 };
      while (now < 120_000 && now < struckAt + FRIGHT_MS) {
        const goal: { x: number; y: number } = animal ?? open.reduce((best, tile) => (distance(tile, centre) < distance(best, centre) ? tile : best));
        const near = { isOpen: (tile: { x: number; y: number }) => distance(tile, goal) < 30 && map.isOpen(tile), wallsAt: () => 0 }; // or it takes too long
        const way = distancesTo(near, map.size, goal);
        const left = ({ x, y }: { x: number; y: number }) => (way[y * map.size + x]! < 0 ? Infinity : way[y * map.size + x]!);
        const next = ([0, 1, 2, 3, 4, 5, 6, 7] as Direction[]).filter((direction) => canStep(map, ann, direction)).sort((a, b) => left(neighbour(ann, a)) - left(neighbour(ann, b)))[0]!;
        // Close enough, she stands still to strike.
        if (!animal || distance(ann, animal) > 1) {
          sim.step(ANN, next, false, epoch);
          ann = neighbour(ann, next);
        }
        if (animal) sim.command(ANN, { type: 'attack', id: FOE });
        for (let t = 0; t < WALK_MS; t += TICK_MS) tick();
      }
      expect(struckAt, kind).toBeLessThan(120_000);
      sim.stop(ANN);
      gaps.push(animal ? distance(ann, animal) : 21);
      for (let t = 0; t < 30_000; t += TICK_MS) tick();
      if (animal && !contains(area, animal)) strayed++;
    }
    gaps.sort((a, b) => a - b);
    report[kind] = { closest: gaps[0]!, median: gaps[Math.floor(TRIES / 2)]!, caught: gaps.filter((gap) => gap <= 2).length, strayed };
    expect(gaps[Math.floor(TRIES / 2)], kind).toBeGreaterThan(3);
    expect(report[kind]!.caught, kind).toBeLessThan(TRIES / 5);
    expect(strayed, kind).toBe(0);
  }
  console.table(report);
}, 60_000);

test('animals leave hides, wool or feathers and no gold, and only a bear thick hides', () => {
  const left = (kind: MonsterKind) => {
    const loot = Array.from({ length: 1_000 }, () => lootOf(kind, Math.random)).flat();
    const amounts = loot.map(({ amount }) => amount);
    return [[...new Set(loot.map(({ kind: what, material }) => `${material ?? 'plain'} ${what}`))].join(), Math.min(...amounts), Math.max(...amounts)];
  };
  expect((['chicken', 'sheep', 'cow', 'deer', 'boar', 'dog', 'wolf', 'bear'] as const).map(left)).toEqual([
    ['plain feather', 4, 8], ['plain wool', 3, 5], ['plain hide', 2, 3], ['plain hide', 3, 5], ['plain hide', 3, 5], ['plain hide', 1, 2], ['plain hide', 2, 3], ['thick hide', 6, 8],
  ]);
  expect((['feather', 'wool', 'hide'] as const).map((kind) => offerFor({ kind }))).toEqual([null, 1, 2]);
  // In a real corpse too.
  const w = fightWorld({ people: ['Ann'], items: [SWORD], change: strong, map: { spawnAreas: [lair(129, 128, 'bear')] } });
  w.do(ANN, { type: 'attack', id: FOE });
  for (let i = 0; i < 600 && w.corpses().length === 0; i++) w.run();
  expect([...w.known.values()].filter(({ kind }) => kind === 'hide')).toMatchObject([{ material: 'thick', bag: w.corpses()[0]!.id }]);
});

test('loot is what was agreed', () => {
  const sum = (kind: 'skeleton' | 'knight') => Array.from({ length: 3_000 }, () => lootOf(kind, Math.random)).flat().filter(({ properties }) => !properties);
  for (const [kind, least, most] of [['skeleton', 5, 15], ['knight', 40, 80]] as const) {
    const gold = sum(kind).filter((loot) => loot.kind === 'gold').map(({ amount }) => amount);
    expect([Math.min(...gold), Math.max(...gold)]).toEqual([least, most]);
  }
  expect(new Set(sum('knight').map(({ kind }) => kind))).toEqual(new Set(['gold', 'ingot', 'sword', 'shield', 'ancientmap']));
});

const PLATE = { platetunic: 'chest', plateleggings: 'legs', platesleeves: 'arms', platehelm: 'head', plategloves: 'hands', plategorget: 'neck' } as const;
const plate = (change: Partial<ItemRecord> = {}) => (Object.keys(PLATE) as (keyof typeof PLATE)[])
  .map((kind, i) => item(1 + i, kind, { slot: PLATE[kind], ...change }));

test('over thousands of blows the pieces of a suit wear by their shares, and an empty place wears nothing', () => {
  const w = fightWorld({
    people: ['Ann'], items: plate({ durability: 9_000, maximum: 9_000 }).filter(({ kind }) => kind !== 'plategloves'),
    change: ([ann]) => { ann!.attributes.strength = 1_000_000; ann!.health = maxHealth(ann!.attributes); },
  });
  let blows = 0;
  for (let i = 0; i < 100 && blows < 3_000; i++) blows += told(w.run(200_000), ANN, 'swing').filter(({ target, damage }) => target === ANN && damage > 0).length;
  expect(blows).toBeGreaterThanOrEqual(3_000);
  for (const { id, kind } of plate()) {
    if (kind === 'plategloves') continue;
    const share = PLACES[PLATE[kind as keyof typeof PLATE]] / 100;
    // Five standard deviations either way.
    expect(Math.abs(9_000 - w.known.get(id)!.durability! - blows * share), kind).toBeLessThan(5 * Math.sqrt(blows * share * (1 - share)));
  }
});

test('armour slows blows, and leaves Dexterity itself alone', () => {
  const blows = (items: ItemRecord[]) => {
    const w = fightWorld({
      people: ['Ann'], items, random: () => 0.99, // nobody ever hits
      change: ([ann]) => { ann!.attributes.dexterity = 100; },
    });
    w.do(ANN, { type: 'attack', id: FOE });
    const count = told(w.run(300_000), ANN, 'swing').filter(({ id }) => id === ANN).length;
    expect(w.saved.get(ANN)!.attributes.dexterity).toBe(100);
    return count;
  };
  const [bare, clad] = [blows([]), blows(plate())];
  expect(clad).toBeLessThan(bare);
  expect(clad).toBeGreaterThan(bare * 0.9);
});

test('a piece needs Strength to put on, but what is on stays on', () => {
  const w = fightWorld({
    people: ['Ann'], items: [item(1, 'platetunic', { slot: 'chest' }), item(2, 'platehelm'), item(3, 'chaincoif')], map: { spawnAreas: [] },
    change: ([ann]) => { ann!.attributes.strength = 59; },
  });
  const wear = (id: number) => { w.sim.move(ANN, id, 1, { in: 'worn' }); return told(w.run(), ANN, 'refused').map(({ reason }) => reason); };
  expect(wear(2)).toEqual(['weak']);
  expect(wear(3)).toEqual([]);
  expect([1, 2, 3].map((id) => w.known.get(id)!.slot)).toEqual(['chest', null, 'head']);
  w.sim.move(ANN, 1, 1, { in: 'pack', at: null });
  w.run();
  expect(wear(1)).toEqual(['weak']);
});
