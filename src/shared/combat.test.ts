import { expect, test } from 'vitest';
import { FISTS, WEAPONS, blockChance, damageBonus, gearDetails, damageOf, healed, hitChance, protectionOf, swingMs, teaches, weaponDetails } from './combat.ts';
import { craftChances } from './crafting.ts';
import { effectOf, itemDetails, itemLabel, newDurability } from './items.ts';
import type { Material } from './materials.ts';
import { offerFor } from './shop.ts';
import { noSkills } from './skills.ts';
import { testMap } from './test-map.ts';
import type { Point } from './tiles.ts';
import { sightOf } from './world-map.ts';
import { EDGE, hasLine } from './world.ts';

test('swings, hits and damage follow the attributes, the skills and the weapon', () => {
  expect([0, 50, 100, 200].map((dexterity) => swingMs(WEAPONS.sword!, dexterity))).toEqual([3_000, 2_250, 1_500, 1_500]);
  expect(hitChance(500, 500)).toBe(0.5);
  expect(hitChance(1_000, 0)).toBe(0.95);
  expect(hitChance(0, 1_000)).toBeCloseTo(1 / 6);
  const nobody = { strength: 0, tactics: 0 };
  const sword = WEAPONS.sword!;
  expect([0, 0.999].map((roll) => damageOf(sword, nobody, 0, roll))).toEqual([5, 12]);
  expect(damageOf(sword, { strength: 100, tactics: 0 }, 0, 0.999)).toBe(18);
  expect(damageOf(sword, { strength: 100, tactics: 1_000 }, 0, 0.999)).toBe(24);
  expect(damageOf(sword, nobody, 0.45, 0.999)).toBe(7);
  expect(damageOf({ least: 1, most: 1 }, nobody, 0.9, 0)).toBe(1); // a hit always hurts
  expect([teaches(500, 200), teaches(501, 200)]).toEqual([true, false]);
  expect(healed(300, 0.5)).toBeGreaterThan(healed(0, 0.5));
});

test('exceptional weapons hit harder and exceptional armour protects more, but not a shield', () => {
  expect(damageBonus({ kind: 'sword' }, 'undead')).toBe(0);
  const bonus = damageBonus({ kind: 'sword', maker: 'Ann' }, 'undead');
  expect(damageOf({ least: 20, most: 20 }, { strength: 0, tactics: 0, bonus }, 0, 0)).toBe(23);
  expect(gearDetails({ kind: 'sword', maker: 'Ann' })).toBe(`${weaponDetails('sword')}\nExceptional: does 15% more damage`);
  expect(gearDetails({ kind: 'sword' })).toBe(weaponDetails('sword'));
  expect(gearDetails({ kind: 'bag', maker: 'Ann' })).toBeNull();
  expect(protectionOf({ kind: 'platetunic', maker: null })).toBe(0.105);
  expect(protectionOf({ kind: 'platetunic', maker: 'Ann' })).toBeCloseTo(0.1155);
  expect(protectionOf({ kind: 'shield' })).toBe(0);
  expect(blockChance({ kind: 'shield', maker: 'Ann' }, 500)).toBe(blockChance({ kind: 'shield' }, 500));
  expect(protectionOf({ kind: 'bag' })).toBe(0);
});

test('each metal does what it should, and nothing else, on top of what the maker does', () => {
  const sword = (material?: Material, undead = false, maker?: string) => damageBonus({ kind: 'sword', material, maker }, undead ? 'undead' : null);
  expect([sword('silver', true), sword('silver'), sword('copper', true), sword('steelstone', true), sword('steelstone')]).toEqual([0.5, 0, 0, 0.1, 0.1]);
  expect(sword('silver', true, 'Ann')).toBeCloseTo(0.65); // added, not multiplied
  expect(protectionOf({ kind: 'platetunic', material: 'steelstone' })).toBeCloseTo(0.1155);
  expect(protectionOf({ kind: 'platetunic', material: 'steelstone', maker: 'Ann' })).toBeCloseTo(0.126);
  expect(protectionOf({ kind: 'platetunic', material: 'silver' })).toBe(0.105);
  expect([newDurability('sword', false, 'copper'), newDurability('sword', true, 'copper'), newDurability('sword', false, 'silver')]).toEqual([225, 300, 150]);
  expect([effectOf({ kind: 'sword', material: 'silver' }), effectOf({ kind: 'shield', material: 'silver' }), effectOf({ kind: 'pickaxe', material: 'steelstone' }), effectOf({ kind: 'ingot', material: 'copper' })])
    .toEqual(['does 50% more damage to the undead', null, null, null]);
  expect(itemDetails({ id: 1, kind: 'sword', amount: 1, material: 'copper', durability: 9, maximum: 225 }))
    .toBe('copper sword, durability 9 of 225, lasts 50% longer');
  expect(itemLabel({ kind: 'ore', amount: 3, material: 'silver' })).toBe('3 lumps of silver ore');
  expect(itemLabel({ kind: 'plategloves', amount: 1, material: 'copper' })).toBe('pair of copper plate gloves');
  expect(offerFor({ kind: 'sword', durability: 225, material: 'copper' })).toBe(offerFor({ kind: 'sword', durability: 150 }));
  expect(craftChances(800, 'sword', 'steelstone').success).toBeLessThan(0.3);
  expect(craftChances(1_000, 'sword', 'steelstone').success).toBe(1);
  expect(craftChances(799, 'sword', 'steelstone').success).toBe(0);
});

test('each wood does what it should for weapons, and only oak anything for a shield', () => {
  expect(damageBonus({ kind: 'bow', material: 'yew' }, null)).toBe(0.1);
  expect(swingMs(WEAPONS.bow!, 50, 'ash')).toBeCloseTo(0.95 * swingMs(WEAPONS.bow!, 50));
  expect(newDurability('staff', false, 'oak')).toBe(225);
  expect((['oak', 'ash', 'yew'] as const).map((material) => effectOf({ kind: 'bow', material })))
    .toEqual(['lasts 50% longer', 'is 5% faster', 'does 10% more damage']);
  expect((['oak', 'ash', 'yew'] as const).map((material) => effectOf({ kind: 'woodenshield', material }))).toEqual(['lasts 50% longer', null, null]);
  for (const material of ['ash', 'yew'] as const) {
    expect(blockChance({ kind: 'woodenshield', material }, 700)).toBe(blockChance({ kind: 'woodenshield' }, 700));
    expect(newDurability('woodenshield', false, material)).toBe(150);
  }
  expect([itemLabel({ kind: 'log', amount: 3, material: 'ash' }), itemLabel({ kind: 'woodenshield', amount: 1, material: 'oak' })]).toEqual(['3 ash logs', 'oak wooden shield']);
});

test('shields block by the chances in the spec, evenly more with Parrying, and steelstone a tenth more', () => {
  const chances = (kind: 'buckler' | 'shield' | 'heater' | 'platetunic') => [0, 500, 1_000].map((parrying) => Number(blockChance({ kind }, parrying).toFixed(6)));
  expect(chances('buckler')).toEqual([0.1, 0.175, 0.25]);
  expect(chances('shield')).toEqual([0.1, 0.19, 0.28]);
  expect(chances('heater')).toEqual([0.1, 0.2, 0.3]);
  expect(chances('platetunic')).toEqual([0, 0, 0]);
  expect(blockChance({ kind: 'heater', material: 'steelstone' }, 1_000)).toBeCloseTo(0.33);
  expect(gearDetails({ kind: 'shield' })).toBe('Blocks 10% of blows and arrows completely,\nor up to 28% at 100 Parrying');
});

test('sword and bow are as they always were; maces get through armour, and a war axe gains from Lumberjacking', () => {
  expect(WEAPONS.sword).toMatchObject({ skill: 'swordsmanship', least: 5, most: 12, range: 1, seconds: 3 });
  expect(WEAPONS.bow).toMatchObject({ skill: 'archery', least: 5, most: 10, range: 10, seconds: 3 });
  expect([0, 100].map((dexterity) => swingMs(WEAPONS.dagger!, dexterity))).toEqual([2_000, 1_000]);
  expect(swingMs(FISTS, 0)).toBe(3_000);
  const nobody = { strength: 0, tactics: 0 };
  const twenty = { least: 20, most: 20 };
  expect(damageOf({ ...twenty, pierces: WEAPONS.mace!.pierces }, nobody, 0.5, 0)).toBe(15);
  expect(damageOf(twenty, nobody, 0.5, 0)).toBe(10);
  const skills = { ...noSkills(), lumberjacking: 500 };
  expect(damageBonus({ kind: 'waraxe' }, null, skills)).toBeCloseTo(0.1);
  expect(damageBonus({ kind: 'waraxe', maker: 'Ann', material: 'steelstone' }, null, { ...skills, lumberjacking: 1_000 })).toBeCloseTo(0.45); // added up
  expect(damageBonus({ kind: 'sword' }, null, skills)).toBe(0);
  expect(weaponDetails('dagger')).toBe('Fencing, 4 to 7 damage\nA blow every 2 seconds, or half that at 100 Dexterity\nDouble Strike, from 60 Fencing: a second blow follows at once, for 75% of its damage');
  expect(weaponDetails('waraxe')).toContain('Needs both hands\nUp to 20% more damage from Lumberjacking');
  expect(weaponDetails('mace')).toContain('Ignores 50% of armour');
  expect([weaponDetails('bow'), weaponDetails('crossbow')]).toEqual([expect.stringContaining('up to 10 tiles'), expect.stringContaining('up to 8 tiles')]);
  expect(weaponDetails('shield')).toBeNull();
});

test('rock, trees and walls block the line of sight; water does not', () => {
  const see = (map: ReturnType<typeof testMap>, from: Point, to: Point) => hasLine(sightOf(map), from, to);
  const from = { x: 5, y: 5 };
  expect(see(testMap({ blocked: [[7, 5]] }), from, { x: 9, y: 5 })).toBe(true);
  for (const source of ['rock', 'tree'] as const) {
    expect(see(testMap({ sources: [[7, 5, source]] }), from, { x: 9, y: 5 })).toBe(false);
    expect(see(testMap({ sources: [[7, 5, source]] }), from, { x: 9, y: 7 })).toBe(true); // past it
  }
  const wall = testMap({ walls: [[6, 5, EDGE.E]] });
  expect(see(wall, from, { x: 9, y: 5 })).toBe(false);
  expect(see(wall, from, { x: 6, y: 5 })).toBe(true); // this side of it
  expect(see(wall, from, { x: 5, y: 9 })).toBe(true);
  // Exactly through a corner: one way around is enough, as for a step.
  expect(see(testMap({ sources: [[6, 5, 'rock']] }), from, { x: 7, y: 7 })).toBe(true);
  expect(see(testMap({ sources: [[6, 5, 'rock'], [5, 6, 'rock']] }), from, { x: 7, y: 7 })).toBe(false);
});

test('whoever can be seen can see back, between thousands of random tiles', () => {
  const some = (n: number) => Math.floor(Math.random() * n);
  const map = testMap({
    size: 30,
    sources: Array.from({ length: 90 }, () => [some(30), some(30), 'rock'] as [number, number, 'rock']),
    walls: Array.from({ length: 90 }, () => [some(30), some(30), some(16)] as [number, number, number]),
  });
  const sight = sightOf(map);
  const seen = { yes: 0, no: 0 };
  for (let i = 0; i < 20_000; i++) {
    const [a, b] = [{ x: some(30), y: some(30) }, { x: some(30), y: some(30) }];
    const there = hasLine(sight, a, b);
    expect(hasLine(sight, b, a), JSON.stringify([a, b])).toBe(there);
    seen[there ? 'yes' : 'no']++;
  }
  expect(Math.min(seen.yes, seen.no)).toBeGreaterThan(1_000);
});
