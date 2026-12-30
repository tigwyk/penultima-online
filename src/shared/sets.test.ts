import { expect, test } from 'vitest';
import { RECIPES, choicesFor, materialsOf, recycled, type Craftable } from './crafting.ts';
import { kindOf, newDurability, type ItemKind, type Worn } from './items.ts';
import { SETS, begunSets, bonusOf, kindOfSet, progressOf, setDetails, setOf, wornSet, type SetKind } from './sets.ts';
import { isWare, offerFor } from './shop.ts';

const all = Object.keys(SETS) as SetKind[];
const whole = (set: SetKind): Worn => kindOfSet(set).pieces.map((kind) => ({ kind, material: kindOfSet(set).material }));

test('a set is complete only with every piece, each of the right material', () => {
  for (const set of all) {
    const pieces = whole(set);
    expect(wornSet(pieces)).toBe(set);
    expect(wornSet([{ kind: 'sword' }, ...pieces.toReversed()])).toBe(set);
    for (const [i, piece] of pieces.entries()) {
      expect(wornSet(pieces.toSpliced(i, 1)), piece.kind).toBeNull();
      expect(wornSet(pieces.with(i, { kind: piece.kind })), `plain ${piece.kind}`).toBeNull();
    }
  }
  expect(wornSet(whole('gravewatch').map(({ kind }) => ({ kind, material: 'steelstone' })))).toBeNull();
  expect(wornSet([])).toBeNull();
});

test('who made a piece and how good it is change nothing', () => {
  const made = whole('gravewatch').map((piece, i) => ({ ...piece, maker: ['Ann', 'Bob', undefined][i], durability: 1 }));
  expect(wornSet(made)).toBe('gravewatch');
});

test('every piece has a place of its own and can be made of the material, and no two sets fit together', () => {
  const slots = all.map((set) => kindOfSet(set).pieces.map((kind) => kindOf({ kind }).slot));
  for (const [i, set] of all.entries()) {
    expect(new Set(slots[i]).size).toBe(slots[i]!.length);
    for (const kind of kindOfSet(set).pieces) {
      expect(RECIPES).toHaveProperty(kind);
      expect(choicesFor(kind as Craftable)).toContain(kindOfSet(set).material);
    }
    for (const other of slots.slice(i + 1)) expect(slots[i]!.some((slot) => other.includes(slot))).toBe(true);
  }
});

test('a piece says how many are worn, which are missing and what the whole set does', () => {
  const [coif, tunic, leggings] = whole('gravewatch') as [Worn[number], Worn[number], Worn[number]];
  expect(setDetails(coif, [tunic, leggings])).toBe('Part of Gravewatch, 2 of 3 worn. Missing: silver chainmail coif.\nComplete: the undead do 15% less damage to you');
  expect(setDetails(coif, [coif, tunic, leggings])).toBe('Part of Gravewatch, complete: the undead do 15% less damage to you');
  // One of iron is in the way, not part of it.
  expect(progressOf('gravewatch', [{ kind: 'chaincoif' }, tunic, leggings])).toContain('2 of 3 worn. Missing: silver chainmail coif');
  expect(progressOf('bearskin', whole('bearskin').slice(2))).toBe('Bearskin, 4 of 6 worn. Missing: thick leather cap, thick studded leather gorget');
  expect(bonusOf('bearskin')).toBe('your blows and shots take 10% less time');
  for (const thing of [{ kind: 'chaincoif' }, { kind: 'platetunic', material: 'silver' }, { kind: 'log' }] as { kind: ItemKind; material?: 'silver' }[]) {
    expect(setOf(thing)).toBeNull();
    expect(setDetails(thing, [coif])).toBeNull();
  }
});

test('the window tells of a set from its second piece on', () => {
  const pieces = whole('gravewatch');
  expect([0, 1, 2, 3].map((n) => begunSets(pieces.slice(0, n)).length)).toEqual([0, 0, 1, 1]);
});

test('the shopkeeper sells no piece of a set and pays no more for one, and recycling gives less than went in', () => {
  for (const { kind, material } of all.flatMap(whole)) {
    expect(offerFor({ kind, material, durability: newDurability(kind, false, material!) })).toBe(offerFor({ kind }));
    expect(isWare(kind), kind).toBe(false);
    const back = recycled({ kind, material })!;
    const [, amount] = materialsOf(kind as Craftable).find(([of]) => of === back.kind)!;
    expect(back.material).toBe(material);
    expect(back.amount).toBeLessThan(amount);
    expect(offerFor(back)).toBe(offerFor({ kind: back.kind }));
  }
});
