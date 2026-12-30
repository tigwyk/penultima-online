import { expect, test } from 'vitest';
import { CRAFTS, choicesFor, craftChances, recipeOf, recycled, whyNotRepair } from './crafting.ts';
import { itemDetails, stacksWith, type ItemKind, type ItemView } from './items.ts';
import { healthFor, takesPoison } from './potions.ts';
import { offerFor } from './shop.ts';

const BREWS = { curepotion: ['garlic', 2, 0, 50], healingpotion: ['ginseng', 3, 15, 65], manapotion: ['mandrake', 3, 40, 90], poisonpotion: ['nightshade', 4, 50, 100] } as const;

test('each potion takes a bottle and its herb, and is never exceptional', () => {
  for (const [kind, [herb, amount, from, sure]] of Object.entries(BREWS) as [keyof typeof BREWS, (typeof BREWS)[keyof typeof BREWS]][]) {
    expect(recipeOf(kind)).toMatchObject({ skill: 'alchemy', station: 'alchemytable', tool: 'mortar', materials: { [herb]: amount, bottle: 1 }, task: { from, sure } });
    expect(craftChances(1_000, kind)).toEqual({ success: 1, exceptional: 0 });
    expect(choicesFor(kind)).toEqual([]);
  }
});

test('potions stack, but nobody repairs, recycles or buys them back, and there are no contracts for them', () => {
  for (const kind of Object.keys(BREWS) as ItemKind[]) {
    const potion: ItemView = { id: 1, kind, amount: 1, place: { in: 'pack', owner: 1, x: 0, y: 0 } };
    expect(stacksWith(potion, potion)).toBe(true);
    expect([whyNotRepair(potion), recycled(potion), offerFor(potion)]).toEqual(['unrepairable', null, null]);
  }
  expect(offerFor({ kind: 'bottle' })).toBeNull();
  expect(CRAFTS).toEqual(['blacksmithing', 'tinkering', 'carpentry', 'tailoring']);
});

test('poison halves what healing gives back', () => {
  expect([healthFor(9, true), healthFor(1, true), healthFor(9, false)]).toEqual([5, 1, 9]);
});

test('only daggers and rapiers take poison, and say how much is left', () => {
  expect((['dagger', 'rapier', 'spear', 'sword'] as const).map(takesPoison)).toEqual([true, true, false, false]);
  const dagger = { id: 1, kind: 'dagger', amount: 1, durability: 9, maximum: 150 } as const;
  expect(itemDetails({ ...dagger, doses: 5 })).toBe('dagger, durability 9 of 150, poisoned for 5 more hits');
  expect(itemDetails({ ...dagger, doses: 1 })).toContain('poisoned for 1 more hit');
  expect(itemDetails(dagger)).not.toContain('poisoned');
});
