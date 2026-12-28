import { expect, test } from 'vitest';
import { PLACES, SUITS, dexterityCost, pieceOf, placeStruck, type SuitKind } from './armour.ts';
import { gearDetails, protectionOf } from './combat.ts';
import { RECIPES } from './crafting.ts';
import { ITEM_KINDS, kindOf, type ItemKind } from './items.ts';
import { offerFor } from './shop.ts';

const piecesOf = (suit: SuitKind) => (Object.keys(ITEM_KINDS) as ItemKind[]).filter((kind) => kindOf({ kind }).suit === suit);
const protection = (kinds: ItemKind[]) => kinds.reduce((sum, kind) => sum + protectionOf({ kind }), 0);

test('a whole suit of plate keeps off 30%, and a mixture the sum of its pieces', () => {
  expect(Object.values(PLACES).reduce<number>((sum, share) => sum + share, 0)).toBe(100);
  const plate = piecesOf('plate');
  expect(plate.map((kind) => kindOf({ kind }).slot).sort()).toEqual(Object.keys(PLACES).sort());
  expect(protection(plate)).toBeCloseTo(0.3, 12);
  expect(dexterityCost(plate.map((kind) => ({ kind })))).toBeCloseTo(8, 12);
  expect(protection(['platetunic', 'chaincoif', 'ringgloves'])).toBeCloseTo(0.3 * 0.35 + 0.25 * 0.14 + 0.21 * 0.08, 12);
  expect(gearDetails({ kind: 'platetunic' })).toBe('Keeps off 10.5% of the damage\nNeeds 60 Strength\nSlows blows like 2.8 less Dexterity');
  expect(gearDetails({ kind: 'leathertunic' })).toBe('Keeps off 4.9% of the damage');
  expect(gearDetails({ kind: 'studdedtunic' })).toBe('Keeps off 6.3% of the damage\nNeeds 25 Strength');
  expect(protectionOf({ kind: 'leathertunic', material: 'thick' })).toBeCloseTo(0.049 * 1.1, 12);
  expect(protection(piecesOf('leather'))).toBeCloseTo(0.14, 12);
  expect(pieceOf('shield')).toBeNull();
});

test('the pieces of a kind weigh what the spec says together, and each can be made and sold', () => {
  const weights = Object.fromEntries((Object.keys(SUITS) as SuitKind[]).map((suit) => [suit, piecesOf(suit).reduce((sum, kind) => sum + kindOf({ kind }).weight, 0) / 100]));
  expect(weights).toEqual({ leather: 10, studded: 14, ringmail: 25, chainmail: 30, plate: 40 });
  for (const suit of Object.keys(SUITS) as SuitKind[]) {
    for (const kind of piecesOf(suit)) {
      expect(RECIPES, kind).toHaveProperty(kind);
      expect(offerFor({ kind }), kind).toBeGreaterThan(0);
    }
  }
});

test('blows land by the shares of the places', () => {
  const struck: Record<string, number> = {};
  for (let i = 0; i < 100; i++) { const place = placeStruck((i + 0.5) / 100); struck[place] = (struck[place] ?? 0) + 1; }
  expect(struck).toEqual(PLACES);
});
