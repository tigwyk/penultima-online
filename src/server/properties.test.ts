import { expect, test } from 'vitest';
import type { ItemKind, Slot } from '../shared/items.ts';
import { kindOf } from '../shared/items.ts';
import type { Properties } from '../shared/properties.ts';
import type { ItemRecord } from './items.ts';
import { chestLoot, lootOf, magicFind, treasureLoot, type Loot } from './monsters.ts';
import { ANN, BOB, FOE, fightWorld, item, lair, told } from './test-fights.ts';

const magic = (id: number, kind: ItemKind, properties: Properties, change: Partial<ItemRecord> = {}) =>
  item(id, kind, { durability: 100, maximum: 100, properties, ...change });
const worn = (id: number, kind: ItemKind, properties: Properties) => magic(id, kind, properties, { slot: kindOf({ kind }).slot as Slot });
type World = ReturnType<typeof fightWorld>;
const bars = (w: World) => ['health', 'mana'].map((type) => told(w.run(), ANN, type as 'health').at(-1));
const ann = (w: World) => w.sim['present'].get(ANN)!;

test('what is worn raises the most health and mana, and taking it off lowers them at once', () => {
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [] }, items: [magic(10, 'platehelm', { health: 5, mana: 3 }), magic(11, 'platetunic', { health: 5 }), magic(12, 'plategorget', { health: 5 })],
    change: ([one]) => { Object.assign(one!.attributes, { strength: 80, intelligence: 20 }); Object.assign(one!, { health: 90, mana: 20 }); } });
  w.sim.move(ANN, 10, 1, { in: 'worn' });
  const on = w.run();
  expect(told(on, ANN, 'health').at(-1)).toMatchObject({ health: 90, maximum: 95 });
  expect(told(on, ANN, 'mana').at(-1)).toMatchObject({ mana: 20, maximum: 23 });
  w.sim.move(ANN, 11, 1, { in: 'worn' });
  w.sim.move(ANN, 12, 1, { in: 'worn' });
  w.run(120_000);
  expect([ann(w).health, ann(w).mana]).toEqual([100, 23]); // of three times 5, only 10 count
  for (const id of [10, 11, 12]) w.sim.move(ANN, id, 1, { in: 'pack', at: null });
  const off = w.run();
  expect(told(off, ANN, 'health').at(-1)).toMatchObject({ health: 90, maximum: 90 });
  expect(told(off, ANN, 'mana').at(-1)).toMatchObject({ mana: 20, maximum: 20 });
});

test('someone who arrives has what the things it wears add', () => {
  const w = fightWorld({ people: ['Ann'], map: { spawnAreas: [] }, items: [worn(10, 'platehelm', { health: 5, mana: 5 })], change: ([one]) => { one!.health = 78; } });
  const health = w.first.flatMap(({ message }) => (message.type === 'health' && message.id === ANN ? [message] : []));
  expect(health.at(-1)).toMatchObject({ health: 78, maximum: 80 }); // 75 with 50 Strength
});

test('a magic weapon works in a fight', () => {
  const damage = (properties?: Properties) => {
    const w = fightWorld({ people: ['Ann'], items: [properties ? worn(10, 'warhammer', properties) : item(10, 'warhammer', { slot: 'right', durability: 100, maximum: 100 })], random: () => 0.01, map: { spawnAreas: [lair(129, 128, 'bear')] } });
    w.do(ANN, { type: 'attack', id: FOE });
    return told(w.run(6_000), ANN, 'swing').find(({ id }) => id === ANN)!.damage;
  };
  expect(damage({ animals: 1 })).toBeGreaterThan(damage());
  expect(damage({ undead: 1 })).toBe(damage());
});

test('finds come as often and with such steps as the spec says, never with one property twice', () => {
  const N = 40_000;
  const cases: [string, () => Loot[], number, number, number][] = [
    ...([['skeleton', 0.01, 1, 2], ['alchemist', 0.03, 1, 3], ['knight', 0.05, 1, 4], ['lich', 1, 3, 5]] as const)
      .map(([kind, chance, least, most]) => [kind, () => lootOf(kind, Math.random), chance, least, most] as [string, () => Loot[], number, number, number]),
    ['open chest', () => chestLoot(Math.random), 0.05, 1, 4],
    ['locked chest', () => chestLoot(Math.random, 'masterly'), 0.15, 1, 4],
    ['faded map', () => treasureLoot('fadedmap', Math.random), 1, 1, 4],
    ['ancient map', () => treasureLoot('ancientmap', Math.random), 1, 3, 5],
  ];
  for (const [name, loot, chance, least, most] of cases) {
    const found = Array.from({ length: N }, loot).flat().flatMap((one) => (one.properties ? [one] : []));
    expect(Math.abs(found.length / N - chance), name).toBeLessThan(0.008);
    const steps = found.flatMap(({ properties }) => Object.entries(properties!).filter(([property]) => property !== 'undead' && property !== 'animals').map(([, step]) => step));
    expect([Math.min(...steps), Math.max(...steps)], name).toEqual([least, most]);
    expect(steps.filter((step) => step === least).length / steps.length, name).toBeGreaterThan(0.45);
    expect(found.every(({ kind, amount, material, left, properties }) => amount === 1 && !material && !left && kindOf({ kind }).slot && Object.keys(properties!).length <= 2 && !(properties!.undead && properties!.animals)), name).toBe(true);
  }
  const found = Array.from({ length: N }, () => magicFind('lich', Math.random)[0]!);
  const share = (is: (one: Loot) => boolean) => found.filter(is).length / N;
  expect(share(({ properties }) => Object.keys(properties!).length === 2)).toBeCloseTo(0.25, 1);
  expect(share(({ kind }) => kindOf({ kind }).slot === 'right')).toBeCloseTo(0.5, 1);
  expect(lootOf('bear', () => 0).some(({ properties }) => properties)).toBe(false);
});

test('whoever may search a monster is told of the magic item on it, and nobody else', () => {
  const w = fightWorld({ items: [item(10, 'warhammer', { slot: 'right', durability: 100, maximum: 100 })], random: () => 0.01, map: { spawnAreas: [lair(129, 128, 'knight')] } });
  const foe = w.sim['monsters'].get(FOE)!;
  Object.assign(foe, { health: 1, swingAt: Infinity });
  w.do(ANN, { type: 'attack', id: FOE });
  const messages = w.run(6_000);
  const found = told(messages, ANN, 'found');
  expect(found).toHaveLength(1);
  expect(told(messages, BOB, 'found')).toEqual([]);
  const inside = [...w.sim['items']['byId'].values()].find(({ properties }) => properties)!;
  expect([inside.kind, inside.properties, inside.durability]).toEqual([found[0]!.kind, found[0]!.properties, inside.maximum]);
});

test('others see neither what is magic among the things someone wears, nor a server the properties it does not know', () => {
  const w = fightWorld({ items: [worn(10, 'platehelm', { health: 5 })] });
  const enter = w.first.find(({ to, message }) => to === BOB && message.type === 'enter')!.message;
  expect(JSON.stringify(enter)).toContain('platehelm');
  expect(JSON.stringify(enter)).not.toContain('properties');
  expect(() => fightWorld({ items: [worn(10, 'platehelm', { luck: 5 } as Properties)] })).toThrow('unknown property "luck"');
});
