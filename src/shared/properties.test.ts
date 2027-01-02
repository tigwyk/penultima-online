import { expect, test } from 'vitest';
import { WEAPONS, blockChance, damageBonus, gearDetails, hitChance, protectionOf, swingMs } from './combat.ts';
import { itemDetails, itemLabel, newDurability } from './items.ts';
import { MOST_ADDED, addedBy } from './properties.ts';
import { offerFor } from './shop.ts';

test('each property does what the spec says at its lowest and highest step', () => {
  const sword = WEAPONS.sword!;
  const ends = (value: (step: number) => number) => [1, 5].map((step) => expect.closeTo(value(step)));
  expect([0.03, 0.15]).toEqual(ends((damage) => damageBonus({ kind: 'sword', properties: { damage } }, null)));
  expect([0.51, 0.55]).toEqual(ends((accuracy) => hitChance(500, 500, { accuracy })));
  expect([2_940, 2_700]).toEqual(ends((speed) => swingMs(sword, 0, undefined, { speed })));
  expect([0.1092, 0.126]).toEqual(ends((protection) => protectionOf({ kind: 'platetunic', properties: { protection } })));
  expect([0.104, 0.12]).toEqual(ends((protection) => blockChance({ kind: 'shield', properties: { protection } }, 0)));
  expect([180, 300]).toEqual(ends((durability) => newDurability('sword', false, undefined, { durability })!));
  expect(hitChance(1_000, 0, { accuracy: 5 })).toBe(0.95);
});

test('a slayer only works against its own kind of foe, and adds up with the rest', () => {
  const bonus = (properties: object, undead: boolean) => damageBonus({ kind: 'sword', properties }, undead ? 'undead' : 'animals');
  expect([bonus({ undead: 1 }, true), bonus({ undead: 1 }, false), bonus({ animals: 1 }, true), bonus({ animals: 1 }, false)]).toEqual([0.35, 0, 0, 0.35]);
  expect(bonus({ undead: 1, damage: 5 }, true)).toBeCloseTo(0.5);
});

test('all that is worn adds 10 health and 10 mana at most', () => {
  const worn = [{ properties: { health: 5, mana: 2 } }, { properties: { health: 4 } }, {}];
  expect([addedBy(worn, 'health'), addedBy(worn, 'mana')]).toEqual([9, 2]);
  expect(addedBy([...worn, { properties: { health: 5 } }], 'health')).toBe(MOST_ADDED);
});

test('a magic item says so, and what it does in lines of their own', () => {
  expect(itemLabel({ kind: 'sword', amount: 1, properties: { damage: 5 } })).toBe('magic sword');
  expect(itemLabel({ kind: 'plategloves', amount: 1, properties: { mana: 2 } })).toBe('pair of magic plate gloves');
  expect(itemDetails({ id: 1, kind: 'sword', amount: 1, durability: 9, maximum: 150, properties: { animals: 1, damage: 5 } }))
    .toBe('magic sword, durability 9 of 150,\n15% more damage,\n35% more damage to animals');
  expect(gearDetails({ kind: 'platetunic', properties: { protection: 5 } })).toContain('Keeps off 12.6%');
});

test('the shopkeeper pays nothing more for magic', () => {
  const durability = newDurability('sword', false, undefined, { durability: 5 });
  expect(offerFor({ kind: 'sword', durability, properties: { durability: 5 } })).toBe(offerFor({ kind: 'sword', durability: 150 }));
});
